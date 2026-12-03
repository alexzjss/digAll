"use client";
import { useState } from "react";
import Link from "next/link";
import type { Item } from "@/lib/supabase";
import { sourceLabel, youtubeId } from "@/lib/signals";
import { digUrl } from "@/lib/social";

/** Grade 3 colunas de digs (mesma dos Curtidos). Tocar abre o dig em tela cheia (/d/id). */
export default function DigGrid({ items, note }: { items: (Item & { note?: string | null })[]; note?: boolean }) {
  return (
    <ul className="grid">
      {items.map((it) => (
        <li key={it.item_id} className={`tile cat-${it.kind}`}>
          <Link className="tile-main" href={digUrl(it.item_id)} aria-label={`Abrir: ${it.title}`}>
            {tileImage(it) && <TileImage src={tileImage(it)!} />}
            <span className="tile-text">
              {note && it.note && <em className="tile-note">“{it.note}”</em>}
              <strong>{tileTitle(it)}</strong>
              <small>{it.kind === "book" ? it.author : sourceLabel(it)}</small>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function tileTitle(it: Item) {
  if (it.kind !== "book") return it.title;
  const t = it.summary ?? "";
  return `“${t.slice(0, 90)}${t.length > 90 ? "…" : ""}”`;
}

export function tileImage(it: Item): string | null {
  if (it.kind === "book") return null;
  if (it.image_url) return it.image_url;
  const id = it.kind === "video" ? youtubeId(it.url) : null;
  return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null;
}

export function TileImage({ src }: { src: string }) {
  const [ok, setOk] = useState(true);
  if (!ok) return null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setOk(false)} />;
}
