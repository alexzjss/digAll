"use client";
import { useState } from "react";
import { supabase, type FeedItem } from "@/lib/supabase";
import { ExternalIcon, KIND, ThumbDown, ThumbUp } from "./icons";
import Thumb from "./Thumb";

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

export default function ItemCard({ item, userId, lead = false, index = 0 }: { item: FeedItem; userId: string; lead?: boolean; index?: number }) {
  const [rating, setRating] = useState<FeedItem["rating"]>(item.rating);
  const { label, Icon } = KIND[item.kind];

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

  const date = item.published_at ? new Date(item.published_at).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" }) : null;
  const host = item.source.includes(":") ? item.source.split(":")[1] : item.source;

  return (
    <article className={`entry ${lead ? "entry-lead" : ""} ${rating === -1 ? "is-disliked" : ""}`} style={{ ["--i" as string]: index } as React.CSSProperties}>
      <a className="entry-media" href={item.url} target="_blank" rel="noopener noreferrer" onClick={open} tabIndex={-1} aria-hidden="true">
        <Thumb item={item} />
      </a>

      <div className="entry-body">
        <p className="entry-meta">
          <span className="kind"><Icon size={14} />{label}</span>
          <span className="dot" aria-hidden="true" />
          <span>{host}</span>
          {date && <><span className="dot" aria-hidden="true" /><time>{date}</time></>}
          {item.explore && <span className="badge" title="Fora do seu padrão: serve para o modelo explorar">Descoberta</span>}
        </p>

        <h2 className="entry-title">
          <a href={item.url} target="_blank" rel="noopener noreferrer" onClick={open}>
            {item.title}
            <ExternalIcon size={14} />
          </a>
        </h2>

        {item.summary && <p className="entry-summary">{item.summary}</p>}

        <div className="entry-actions" role="group" aria-label="Avaliar este item">
          <button className={`icon-btn like ${rating === 1 ? "on" : ""}`} onClick={() => rate(1)} aria-pressed={rating === 1}>
            <ThumbUp /><span>Gostei</span>
          </button>
          <button className={`icon-btn dislike ${rating === -1 ? "on" : ""}`} onClick={() => rate(-1)} aria-pressed={rating === -1}>
            <ThumbDown /><span>Não curti</span>
          </button>
        </div>
      </div>
    </article>
  );
}
