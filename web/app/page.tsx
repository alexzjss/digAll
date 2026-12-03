"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase, type FeedItem } from "@/lib/supabase";
import ItemCard from "@/components/ItemCard";

export default function Home() {
  const [userId, setUserId] = useState<string | null>(null);
  const [needsProfile, setNeedsProfile] = useState(false);
  const [days, setDays] = useState<string[]>([]);
  const [day, setDay] = useState<string | null>(null);
  const [items, setItems] = useState<FeedItem[] | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      const uid = data.session?.user.id;
      if (!uid) return void (window.location.href = "/login");
      setUserId(uid);
      const { data: p } = await supabase.from("profiles").select("about").eq("id", uid).single();
      setNeedsProfile(!p?.about?.trim());
      const { data: d } = await supabase.from("feed").select("day").eq("user_id", uid).order("day", { ascending: false }).limit(200);
      const unique = [...new Set((d ?? []).map((r) => r.day as string))].slice(0, 7);
      setDays(unique);
      setDay(unique[0] ?? null);
      if (!unique.length) setItems([]);
    });
  }, []);

  useEffect(() => {
    if (!userId || !day) return;
    setItems(null);
    supabase.from("feed_view").select("*").eq("user_id", userId).eq("day", day).order("position")
      .then(({ data }) => setItems((data as FeedItem[]) ?? []));
  }, [userId, day]);

  const fmt = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" });

  return (
    <main>
      <header>
        <h1>digAll</h1>
        <nav className="muted"><Link href="/perfil">perfil</Link> · <a href="#" onClick={() => supabase.auth.signOut().then(() => (window.location.href = "/login"))}>sair</a></nav>
      </header>

      {needsProfile && (
        <div className="card">
          <strong>Comece pelo seu perfil.</strong>{" "}
          <span className="muted">Conte quem você é e o que quer aprender — é o ponto de partida do modelo.</span>{" "}
          <Link href="/perfil">Preencher →</Link>
        </div>
      )}

      {days.length > 1 && (
        <div className="days">
          {days.map((d) => <button key={d} className={d === day ? "on" : ""} onClick={() => setDay(d)}>{fmt(d)}</button>)}
        </div>
      )}

      {items === null && <p className="muted">Carregando…</p>}
      {items?.length === 0 && <p className="muted">Seu primeiro digest chega na próxima execução diária (≈ 6h). 👋</p>}
      {items && items.length > 0 && (
        <p className="muted">
          {items.length} itens · {items.filter((i) => i.rating !== null).length} avaliados — cada 👍/👎 treina o seu modelo.
        </p>
      )}
      {userId && items?.map((it) => <ItemCard key={it.item_id} item={it} userId={userId} />)}
    </main>
  );
}
