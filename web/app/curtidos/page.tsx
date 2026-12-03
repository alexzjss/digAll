"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { CATEGORIES, requireUser, supabase, type Item, type Kind } from "@/lib/supabase";
import { openOriginal, saveRating, shortDate, sourceLabel } from "@/lib/signals";
import Thumb from "@/components/Thumb";
import { HeartIcon, KIND } from "@/components/icons";

type Liked = Item & { liked_at: string };

/** Biblioteca de tudo que você curtiu, filtrável por categoria. Tocar no ♥ desfaz a curtida. */
export default function Curtidos() {
  const [userId, setUserId] = useState<string | null>(null);
  const [items, setItems] = useState<Liked[] | null>(null);
  const [filter, setFilter] = useState<Kind | "all">("all");
  const [removed, setRemoved] = useState<Set<number>>(new Set());

  useEffect(() => {
    requireUser().then(async (uid) => {
      if (!uid) return;
      setUserId(uid);
      const { data } = await supabase.from("liked_view").select("*").eq("user_id", uid).order("liked_at", { ascending: false }).limit(500);
      setItems((data as Liked[]) ?? []);
    });
  }, []);

  async function toggle(item: Liked) {
    if (!userId) return;
    const isRemoved = removed.has(item.item_id);
    const next = new Set(removed);
    if (isRemoved) next.delete(item.item_id);
    else next.add(item.item_id);
    setRemoved(next);
    const ok = await saveRating(userId, item, isRemoved ? 1 : null);
    if (!ok) setRemoved(removed);
  }

  const shown = (items ?? []).filter((i) => filter === "all" || i.kind === filter);
  const counts = Object.fromEntries(CATEGORIES.map((c) => [c, (items ?? []).filter((i) => i.kind === c).length]));

  return (
    <main className="page">
      <header className="page-top">
        <Link href="/" className="back">← Feed</Link>
        <h1>Curtidos</h1>
      </header>

      <div className="filters" role="group" aria-label="Filtrar por categoria">
        <button aria-pressed={filter === "all"} onClick={() => setFilter("all")}>Tudo <small>{items?.length ?? 0}</small></button>
        {CATEGORIES.map((c) => (
          <button key={c} aria-pressed={filter === c} className={`f-${c}`} onClick={() => setFilter(c)}>
            {KIND[c].tab} <small>{counts[c]}</small>
          </button>
        ))}
      </div>

      {items === null && <div className="center"><span className="spinner" /></div>}
      {items?.length === 0 && (
        <div className="empty">
          <h2>Nada curtido ainda</h2>
          <p className="muted">No feed, arraste um card para a direita (ou toque em ♥) para guardá-lo aqui.</p>
          <Link href="/" className="btn primary">Ir para o feed</Link>
        </div>
      )}

      <ul className="liked-list">
        {shown.map((it) => {
          const off = removed.has(it.item_id);
          return (
            <li key={it.item_id} className={`liked liked-${it.kind} ${off ? "is-off" : ""}`}>
              <button className="liked-main" onClick={() => userId && openOriginal(userId, it)}>
                <Thumb item={it} />
                <span className="liked-text">
                  <span className="liked-meta">{KIND[it.kind].label} · {sourceLabel(it)}{it.published_at && it.kind !== "book" ? ` · ${shortDate(it.published_at)}` : ""}</span>
                  <strong>{it.kind === "book" ? `“${(it.summary ?? "").slice(0, 140)}${(it.summary ?? "").length > 140 ? "…" : ""}”` : it.title}</strong>
                  {it.kind === "book" && <span className="liked-meta">{it.author}{it.source !== "zenquotes" ? ` · ${it.title}` : ""}</span>}
                </span>
              </button>
              <button className={`heart ${off ? "" : "on"}`} onClick={() => toggle(it)} aria-pressed={!off} aria-label={off ? "Curtir de novo" : "Remover dos curtidos"}>
                <HeartIcon filled={!off} />
              </button>
            </li>
          );
        })}
      </ul>
    </main>
  );
}
