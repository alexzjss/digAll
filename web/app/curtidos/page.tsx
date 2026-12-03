"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { CATEGORIES, requireUser, supabase, type Item, type ItemKind } from "@/lib/supabase";
import { openOriginal, saveRating, sourceLabel, youtubeId } from "@/lib/signals";
import { HeartIcon, KIND } from "@/components/icons";

type Liked = Item & { liked_at: string };

/** Biblioteca de tudo que você curtiu, filtrável por categoria. Tocar no ♥ desfaz a curtida. */
export default function Curtidos() {
  const [userId, setUserId] = useState<string | null>(null);
  const [items, setItems] = useState<Liked[] | null>(null);
  const [filter, setFilter] = useState<ItemKind | "all">("all");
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
    // música: mantém a playlist "digAll" do Spotify em sincronia (sem conexão, a rota só responde 401 e nada acontece)
    else if (item.kind === "music") {
      fetch("/api/spotify/like", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: item.url, like: isRemoved }) }).catch(() => {});
    }
  }

  const shown = (items ?? []).filter((i) => filter === "all" || i.kind === filter);
  const kinds: ItemKind[] = [...CATEGORIES, "music"];
  const counts = Object.fromEntries(kinds.map((c) => [c, (items ?? []).filter((i) => i.kind === c).length]));

  return (
    <main className="page">
      <header className="page-top">
        <h1>Curtidos</h1>
        <p className="muted">{items ? `${items.length} guardado${items.length === 1 ? "" : "s"}` : "\u00a0"}</p>
      </header>

      <div className="filters" role="group" aria-label="Filtrar por categoria">
        <button aria-pressed={filter === "all"} onClick={() => setFilter("all")}>Tudo <small>{items?.length ?? 0}</small></button>
        {kinds.filter((c) => c !== "music" || counts.music > 0).map((c) => (
          <button key={c} aria-pressed={filter === c} className={`cat-${c}`} onClick={() => setFilter(c)}>
            {KIND[c].tab} <small>{counts[c]}</small>
          </button>
        ))}
      </div>

      {items === null && <div className="center"><span className="loader" aria-label="Carregando"><i /><i /><i /></span></div>}
      {items?.length === 0 && (
        <div className="empty">
          <h2>Nada curtido ainda</h2>
          <p className="muted">No feed, arraste um item para a direita ou toque duas vezes nele para guardar aqui.</p>
          <Link href="/" className="btn primary">Ir para o feed</Link>
        </div>
      )}
      {items && items.length > 0 && shown.length === 0 && <p className="muted empty-filter">Nenhum {KIND[filter as ItemKind].label.toLowerCase()} curtido ainda.</p>}

      <ul className="grid">
        {shown.map((it) => {
          const off = removed.has(it.item_id);
          return (
            <li key={it.item_id} className={`tile cat-${it.kind} ${off ? "is-off" : ""}`}>
              <button className="tile-main" onClick={() => userId && openOriginal(userId, it)} aria-label={`Abrir: ${it.title}`}>
                {tileImage(it) && <TileImage src={tileImage(it)!} />}
                <span className="tile-text">
                  <strong>{it.kind === "book" ? `“${(it.summary ?? "").slice(0, 90)}${(it.summary ?? "").length > 90 ? "…" : ""}”` : it.title}</strong>
                  <small>{it.kind === "book" || it.kind === "music" ? it.author : sourceLabel(it)}</small>
                </span>
              </button>
              <button className={`tile-heart ${off ? "" : "on"}`} onClick={() => toggle(it)} aria-pressed={!off} aria-label={off ? "Curtir de novo" : "Remover dos curtidos"}>
                <HeartIcon size={20} filled={!off} />
              </button>
            </li>
          );
        })}
      </ul>
    </main>
  );
}

function tileImage(it: Item): string | null {
  if (it.kind === "book") return null;
  if (it.image_url) return it.image_url;
  const id = it.kind === "video" ? youtubeId(it.url) : null;
  return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null;
}

function TileImage({ src }: { src: string }) {
  const [ok, setOk] = useState(true);
  if (!ok) return null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setOk(false)} />;
}
