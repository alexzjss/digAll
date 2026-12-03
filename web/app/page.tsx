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
  const rated = items?.filter((i) => i.rating !== null).length ?? 0;

  return (
    <main>
      <header className="topbar">
        <Link href="/" className="wordmark">dig<b>All</b></Link>
        <nav className="nav" aria-label="Principal">
          <Link href="/perfil">Perfil</Link>
          <button onClick={() => supabase.auth.signOut().then(() => (window.location.href = "/login"))}>Sair</button>
        </nav>
      </header>

      {needsProfile && (
        <div className="callout">
          <p><strong>Comece pelo seu perfil.</strong> Conte quem você é e o que quer aprender: é o ponto de partida do modelo.</p>
          <Link href="/perfil" className="btn" style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }}>Preencher perfil</Link>
        </div>
      )}

      {days.length > 1 && (
        <div className="days" role="group" aria-label="Dia do digest">
          {days.map((d) => <button key={d} aria-pressed={d === day} onClick={() => setDay(d)}>{fmt(d)}</button>)}
        </div>
      )}

      {items && items.length > 0 && (
        <p className="status"><strong>{items.length} itens</strong> · {rated} avaliados. Cada avaliação treina o seu modelo.</p>
      )}

      {items === null && (
        <div aria-busy="true" aria-label="Carregando o digest" style={{ marginTop: 24 }}>
          {[0, 1, 2].map((k) => (
            <div className="skeleton" key={k}><div><i className="l1" /><i className="l2" /><i className="l3" /></div><i className="img" /></div>
          ))}
        </div>
      )}

      {items?.length === 0 && (
        <div className="empty">
          <h2>O primeiro digest chega na próxima execução diária</h2>
          <p>Ela roda todo dia por volta das 6h. Enquanto isso, ajuste o seu perfil.</p>
        </div>
      )}

      {userId && items && items.length > 0 && (
        <section className="feed" aria-label="Digest de hoje" style={{ marginTop: days.length > 1 ? 0 : 24 }}>
          {items.map((it, i) => (
            <ItemCard key={it.item_id} item={it} userId={userId} lead={i === 0} index={i} />
          ))}
        </section>
      )}
    </main>
  );
}
