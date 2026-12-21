// Push na hora para a parte social: "recebeu um dig" e "novo seguidor".
// O cliente só avisa que algo aconteceu; esta rota confere no banco (com a service role) que o evento existe,
// que foi quem chamou que o criou e que ainda não foi notificado, e só então envia.
// Sem as variáveis de ambiente (VAPID_PRIVATE_KEY, SUPABASE_SERVICE_ROLE_KEY), não faz nada: o resumo diário cobre.
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import webpush from "web-push";
import { baseUrl, supabaseAnon } from "@/lib/supabase";

export const runtime = "nodejs";

type Body = { kind: "share"; id: number } | { kind: "follow"; user: string };
type Payload = { title: string; body: string; url: string; tag: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function config() {
  const priv = process.env.VAPID_PRIVATE_KEY?.trim();
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!priv || !pub || !service) return null;
  return { priv, pub, service, subject: process.env.VAPID_SUBJECT?.trim() || "mailto:digall@example.com" };
}

export async function POST(req: Request) {
  const cfg = config();
  if (!cfg) return new NextResponse(null, { status: 204 });

  // quem está chamando (sessão em cookies, igual ao middleware)
  const store = await cookies();
  const auth = createServerClient(baseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL), supabaseAnon(), {
    cookies: { getAll: () => store.getAll(), setAll: () => {} },
  });
  const { data: who } = await auth.auth.getUser();
  const me = who.user?.id;
  if (!me) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });

  let body: Body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }

  const db = createClient(baseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL), cfg.service, { auth: { persistSession: false } });
  const { data: sender } = await db.from("profiles").select("handle, display_name").eq("id", me).single();
  if (!sender) return new NextResponse(null, { status: 204 });
  const name = sender.display_name?.split(" ")[0] || `@${sender.handle}`;

  let recipient: string;
  let payload: Payload;

  if (body.kind === "share" && Number.isSafeInteger(body.id)) {
    // marca como notificado na mesma operação que confere: dois cliques não geram dois avisos
    const { data: share } = await db
      .from("shares")
      .update({ notified_at: new Date().toISOString() })
      .eq("id", body.id)
      .eq("sender", me)
      .is("notified_at", null)
      .gt("created_at", new Date(Date.now() - 10 * 60_000).toISOString())
      .select("recipient, note, item_id")
      .maybeSingle();
    if (!share) return new NextResponse(null, { status: 204 });
    const { data: item } = await db.from("items").select("title").eq("id", share.item_id).single();
    recipient = share.recipient;
    payload = {
      title: `${name} te enviou um dig`,
      body: share.note ? `“${share.note.slice(0, 120)}” · ${item?.title?.slice(0, 80) ?? ""}` : item?.title?.slice(0, 140) ?? "",
      url: "/pessoas?aba=recebidos",
      tag: `share-${body.id}`,
    };
  } else if (body.kind === "follow" && typeof body.user === "string" && UUID.test(body.user)) {
    const { data: rel } = await db.from("follows").select("followee").eq("follower", me).eq("followee", body.user).maybeSingle();
    if (!rel) return new NextResponse(null, { status: 204 });
    // um aviso por par, para sempre: seguir/deixar de seguir em loop não vira spam
    const { data: fresh, error } = await db
      .from("follow_notices")
      .upsert({ follower: me, followee: body.user }, { onConflict: "follower,followee", ignoreDuplicates: true })
      .select("follower");
    if (error || !fresh?.length) return new NextResponse(null, { status: 204 });
    recipient = body.user;
    payload = { title: `@${sender.handle} começou a te seguir`, body: "Veja o perfil e o que vocês têm em comum.", url: `/u/${sender.handle}`, tag: `follow-${sender.handle}` };
  } else {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }

  // bloqueio em qualquer sentido: não avisa
  const { data: blocked } = await db
    .from("blocks")
    .select("blocker")
    .or(`and(blocker.eq.${me},blocked.eq.${recipient}),and(blocker.eq.${recipient},blocked.eq.${me})`)
    .limit(1);
  if (blocked?.length) return new NextResponse(null, { status: 204 });

  const { data: subs } = await db.from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("user_id", recipient);
  webpush.setVapidDetails(cfg.subject, cfg.pub, cfg.priv);
  const expired: number[] = [];
  await Promise.all(
    (subs ?? []).map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 12 * 3600 });
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) expired.push(s.id);
      }
    }),
  );
  if (expired.length) await db.from("push_subscriptions").delete().in("id", expired);
  return NextResponse.json({ sent: (subs?.length ?? 0) - expired.length });
}
