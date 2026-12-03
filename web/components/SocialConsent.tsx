"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { supabase } from "@/lib/supabase";
import { PeopleIcon } from "./icons";

const SKIP = ["/login", "/bem-vindo", "/privacidade", "/termos", "/auth"];
const KEY = "digall.social-consent";

/**
 * Aviso único para quem já usava o app antes dos perfis: essas contas ficam PRIVADAS até a pessoa escolher.
 * Contas novas já nascem públicas e respondidas (o /bem-vindo avisa).
 */
export default function SocialConsent() {
  const path = usePathname();
  const [ask, setAsk] = useState<{ uid: string; handle: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (SKIP.some((s) => path.startsWith(s))) return;
    let alive = true;
    supabase.auth.getSession().then(async ({ data }) => {
      const uid = data.session?.user.id;
      if (!uid || localStorage.getItem(KEY) === uid) return;
      const { data: p } = await supabase.from("profiles").select("handle, social_consent_at").eq("id", uid).single();
      if (!alive || !p) return;
      if (p.social_consent_at) localStorage.setItem(KEY, uid);
      else setAsk({ uid, handle: p.handle });
    });
    return () => {
      alive = false;
    };
  }, [path]);

  async function answer(isPublic: boolean) {
    if (!ask) return;
    setBusy(true);
    const { error } = await supabase.from("profiles").update({ is_public: isPublic, social_consent_at: new Date().toISOString() }).eq("id", ask.uid);
    setBusy(false);
    if (error) return;
    localStorage.setItem(KEY, ask.uid);
    setAsk(null);
  }

  return (
    <AnimatePresence>
      {ask && (
        <>
          <motion.div key="scrim" className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
          <motion.section
            key="consent"
            className="sheet consent"
            role="dialog"
            aria-modal="true"
            aria-labelledby="consent-title"
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", stiffness: 380, damping: 38 }}
          >
            <div className="sheet-band consent-band">
              <PeopleIcon size={28} />
              <h2 id="consent-title">Agora o digAll tem perfis</h2>
            </div>
            <div className="consent-body">
              <p>Dá para seguir pessoas, ver o que vocês têm em comum e mandar digs umas para as outras. Você ganhou o usuário <strong>@{ask.handle}</strong> (dá para trocar no Perfil).</p>
              <p><strong>Se ficar público</strong>, quem te encontrar vê seus fixados, curtidos, digs que você abriu e seus temas. Nunca o “não quero ver”, o que você descartou ou só viu passar.</p>
              <p><strong>Se ficar privado</strong>, ninguém te encontra nem vê nada disso. Você ainda pode seguir e enviar digs.</p>
              <p className="consent-fine">Você muda isso quando quiser no Perfil. Detalhes na <a href="/privacidade">Política de Privacidade</a>.</p>
            </div>
            <div className="sheet-actions">
              <button className="btn primary" onClick={() => answer(true)} disabled={busy}>Ficar público</button>
              <button className="btn" onClick={() => answer(false)} disabled={busy}>Manter privado</button>
            </div>
          </motion.section>
        </>
      )}
    </AnimatePresence>
  );
}
