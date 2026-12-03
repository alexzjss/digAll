"use client";
import { useState } from "react";
import { supabase, type FeedItem } from "@/lib/supabase";

const KIND_LABEL = { paper: "📄 paper", news: "📰 notícia", video: "▶️ vídeo", post: "💬 post" } as const;

// Sinal implícito "dwell": quanto tempo a pessoa ficou fora da aba depois de abrir o link.
let pending: { itemId: number; userId: string; t: number } | null = null;
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || !pending) return;
    const secs = Math.min((Date.now() - pending.t) / 1000, 1800);
    const { itemId, userId } = pending;
    pending = null;
    if (secs > 5) supabase.from("events").insert({ user_id: userId, item_id: itemId, kind: "dwell", value: secs }).then();
  });
}

export default function ItemCard({ item, userId }: { item: FeedItem; userId: string }) {
  const [rating, setRating] = useState<FeedItem["rating"]>(item.rating);

  async function rate(value: 1 | -1) {
    const next = rating === value ? null : value;
    setRating(next);
    const q = next === null
      ? supabase.from("ratings").delete().match({ user_id: userId, item_id: item.item_id })
      : supabase.from("ratings").upsert({ user_id: userId, item_id: item.item_id, rating: next, created_at: new Date().toISOString() });
    const { error } = await q;
    if (error) setRating(rating);
  }

  function open() {
    supabase.from("events").insert({ user_id: userId, item_id: item.item_id, kind: "click" }).then();
    pending = { itemId: item.item_id, userId, t: Date.now() };
  }

  const date = item.published_at ? new Date(item.published_at).toLocaleDateString("pt-BR") : null;

  return (
    <article className={`card ${rating === -1 ? "rated-1" : ""}`}>
      <div className="meta">
        <span className="tag">{KIND_LABEL[item.kind]}</span>
        {item.explore && <span className="tag explore" title="Item de descoberta: fora do seu padrão, para o modelo explorar">✨ descoberta</span>}
        <span>{item.source}</span>
        {date && <span>· {date}</span>}
      </div>
      <h2><a href={item.url} target="_blank" rel="noopener noreferrer" onClick={open}>{item.title}</a></h2>
      {item.summary && <p>{item.summary}</p>}
      <div className="actions">
        <button className={`like ${rating === 1 ? "on" : ""}`} onClick={() => rate(1)} aria-pressed={rating === 1} aria-label="Gostei">👍</button>
        <button className={`dislike ${rating === -1 ? "on" : ""}`} onClick={() => rate(-1)} aria-pressed={rating === -1} aria-label="Não gostei">👎</button>
      </div>
    </article>
  );
}
