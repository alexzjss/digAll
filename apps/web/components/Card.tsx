"use client";
import { useRef, useState } from "react";
import { AnimatePresence, motion, useMotionValue, useTransform, animate, type MotionValue, type PanInfo } from "framer-motion";
import type { Item, Rating } from "@digall/core";
import { isOld, shortDate, sourceLabel, spotifyTrackId, youtubeId } from "@/lib/signals";
import Link from "next/link";
import { badgeText, profileUrl, type Badge } from "@/lib/social";
import { Avatar } from "./People";
import { ExternalIcon, HeartIcon, KIND, PinIcon, PlayIcon, ReadIcon, ShareIcon, XIcon } from "./icons";

const SWIPE_PX = 110;
const SWIPE_VELOCITY = 650;
const DOUBLE_TAP_MS = 280;

type Props = {
  item: Item;
  rating: Rating;
  active: boolean;
  onRate: (value: Rating) => void;
  onRead: () => void;
  onOpen: () => void;
  onShare: () => void;
  /** Quem você segue e curtiu este dig (selo social). */
  badge?: Badge;
};

/**
 * Um item em tela cheia, como um cartaz de feira: a manchete em tinta preta sobre a cor da categoria
 * (ou sobre a foto, numa faixa de cartaz). Arrastar para a direita = gostei, para a esquerda = passo,
 * toque duplo = gostei. Os botões da lateral fazem o mesmo.
 */
export default function Card({ item, rating, active, onRate, onRead, onOpen, onShare, badge }: Props) {
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-300, 0, 300], [-6, 0, 6]);
  const like = useTransform(x, [24, SWIPE_PX], [0, 1], { clamp: true });
  const nope = useTransform(x, [-SWIPE_PX, -24], [1, 0], { clamp: true });
  const [imgFailed, setImgFailed] = useState(false);
  const [bursts, setBursts] = useState<{ id: number; x: number; y: number }[]>([]);
  const lastTap = useRef(0);
  const dragged = useRef(false);
  const readTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const root = useRef<HTMLElement>(null);

  const photo = (item.kind === "news" || item.kind === "paper") && !!item.image_url && !imgFailed;
  const surface = photo ? "photo" : "placard";

  function onDragEnd(_: unknown, info: PanInfo) {
    const dx = info.offset.x;
    const v = info.velocity.x;
    if (dx > SWIPE_PX || v > SWIPE_VELOCITY) onRate(1);
    else if (dx < -SWIPE_PX || v < -SWIPE_VELOCITY) onRate(-1);
    animate(x, 0, { type: "spring", stiffness: 420, damping: 34 });
  }

  // toque duplo curte (com o círculo de marcador no ponto tocado); toque simples no texto abre a leitura
  function onTap(e: MouseEvent | TouchEvent | PointerEvent, info: { point: { x: number; y: number } }) {
    const target = e.target as HTMLElement;
    if (dragged.current || target.closest("button, a, iframe")) return;
    const now = Date.now();
    if (now - lastTap.current < DOUBLE_TAP_MS) {
      lastTap.current = 0;
      if (readTimer.current) clearTimeout(readTimer.current);
      const box = root.current?.getBoundingClientRect();
      const id = now;
      setBursts((b) => [...b, { id, x: info.point.x - (box?.left ?? 0) - window.scrollX, y: info.point.y - (box?.top ?? 0) - window.scrollY }]);
      setTimeout(() => setBursts((b) => b.filter((p) => p.id !== id)), 900);
      if (rating !== 1) onRate(1);
      return;
    }
    lastTap.current = now;
    if (target.closest("[data-read]")) readTimer.current = setTimeout(onRead, DOUBLE_TAP_MS);
  }

  const social = <SocialTag item={item} badge={badge} />;
  const date = item.kind !== "book" && item.kind !== "music" ? shortDate(item.published_at) : "";
  const meta = (
    <>
      {item.reason && <p className="reason">{item.reason}</p>}
      <p className="meta">
        <span className="meta-source">{item.kind === "video" && item.author ? item.author : sourceLabel(item)}</span>
        {date && <><span aria-hidden="true">·</span><time className={isOld(item) ? "old" : ""}>{date}</time></>}
        {item.policy === "developing" && <span className="sticker">{item.story_n_sources ?? 1} fontes</span>}
        {item.explore && <span className="sticker" title="Fora do seu padrão: ajuda o modelo a descobrir novos gostos">descoberta</span>}
      </p>
    </>
  );

  return (
    <article
      ref={root}
      className={`card card-${item.kind}`}
      data-surface={surface}
      data-rating={rating ?? 0}
      aria-roledescription="item"
      aria-label={`${KIND[item.kind].label}: ${item.title}`}
    >
      <motion.div
        className="card-drag"
        style={{ x, rotate }}
        drag="x"
        dragDirectionLock
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={0.85}
        onPointerDown={() => (dragged.current = false)}
        onDragStart={() => (dragged.current = true)}
        onDragEnd={onDragEnd}
        onTap={onTap}
      >
        {item.kind === "video" ? (
          <VideoBody item={item} active={active} meta={meta} social={social} />
        ) : item.kind === "book" ? (
          <BookBody item={item} social={social} />
        ) : item.kind === "music" ? (
          <MusicBody item={item} active={active} />
        ) : photo ? (
          <div className="photo-body">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="photo" src={item.image_url!} alt="" referrerPolicy="no-referrer" decoding="async" onError={() => setImgFailed(true)} draggable={false} />
            <div className="caption" data-read>
              {social}
              <h2 className="tag-title">{item.title}</h2>
              {item.summary && <p className="summary">{item.summary}</p>}
              {meta}
            </div>
          </div>
        ) : (
          <div className="placard-body" data-read>
            {social}
            <h2 className={`title ${titleSize(item.title)}`}>{item.title}</h2>
            {item.summary && <p className="summary">{item.summary}</p>}
            {item.author && item.kind === "paper" && <p className="byline">{item.author}</p>}
            {meta}
          </div>
        )}

        <Stamp kind="like" progress={like} />
        <Stamp kind="nope" progress={nope} />
      </motion.div>

      <AnimatePresence>
        {bursts.map((b) => <Burst key={b.id} x={b.x} y={b.y} />)}
      </AnimatePresence>

      <div className="rail" role="group" aria-label="Ações">
        <button className={`rail-btn like ${rating === 1 ? "on" : ""}`} onClick={() => onRate(rating === 1 ? null : 1)} aria-pressed={rating === 1} title="Gostei (→)">
          <span className="rail-dot"><HeartIcon filled={rating === 1} /></span><span>Gostei</span>
        </button>
        <button className={`rail-btn nope ${rating === -1 ? "on" : ""}`} onClick={() => onRate(rating === -1 ? null : -1)} aria-pressed={rating === -1} title="Passo (←)">
          <span className="rail-dot"><XIcon /></span><span>Passo</span>
        </button>
        {item.kind !== "music" && (
          <button className="rail-btn" onClick={onRead} title="Ler (Enter)">
            <span className="rail-dot"><ReadIcon /></span><span>Ler</span>
          </button>
        )}
        <button className="rail-btn" onClick={onOpen} title={item.kind === "music" ? "Abrir no Spotify (O)" : "Abrir o original (O)"}>
          <span className="rail-dot"><ExternalIcon /></span><span>Abrir</span>
        </button>
        <button className="rail-btn" onClick={onShare} title="Compartilhar (S)">
          <span className="rail-dot"><ShareIcon /></span><span>Enviar</span>
        </button>
      </div>
    </article>
  );
}

/**
 * Etiqueta social no topo do cartaz: "Fixado por @ana" com a nota dela, ou "Ana e +2 que você segue curtiram".
 * O nome leva ao perfil da pessoa.
 */
function SocialTag({ item, badge }: { item: Item; badge?: Badge }) {
  if (item.pin) {
    const p = item.pin;
    return (
      <div className="social-tag pinned">
        <Link href={profileUrl(p.handle)} className="social-who">
          <Avatar src={p.avatar} name={p.name || p.handle} size={22} />
          <span><PinIcon size={13} filled /> Fixado por <b>@{p.handle}</b></span>
        </Link>
        {p.note && <p className="social-note">“{p.note}”</p>}
      </div>
    );
  }
  if (!badge?.people.length) return null;
  const first = badge.people[0];
  return (
    <div className="social-tag">
      <Link href={profileUrl(first.handle)} className="social-who">
        <span className="social-faces" aria-hidden="true">
          {badge.people.slice(0, 3).map((pp) => <Avatar key={pp.handle} src={pp.avatar} name={pp.name || pp.handle} size={22} />)}
        </span>
        <span><HeartIcon size={13} filled /> {badgeText(badge)}</span>
      </Link>
    </div>
  );
}

/** Manchetes longas, ou com palavras longas (comuns em papers), descem um degrau para caber sem cortar. */
function titleSize(t: string) {
  const longest = Math.max(...t.split(/\s+/).map((w) => w.length));
  if (t.length > 90 || longest > 14) return "title-long";
  if (t.length > 55 || longest > 11) return "title-mid";
  return "";
}

/** O carimbo do swipe: um círculo de caneta em volta de GOSTEI, ou um risco atravessando PASSO. */
function Stamp({ kind, progress }: { kind: "like" | "nope"; progress: MotionValue<number> }) {
  const scale = useTransform(progress, [0, 1], [0.86, 1]);
  return (
    <motion.div className={`stamp stamp-${kind}`} style={{ opacity: useTransform(progress, [0, 0.15], [0, 1]), scale }} aria-hidden="true">
      <span>{kind === "like" ? "Gostei" : "Passo"}</span>
      <svg viewBox="0 0 170 90" preserveAspectRatio="none">
        {kind === "like" ? (
          <motion.path d="M20 52C12 24 60 8 100 10C146 12 166 34 158 56C150 80 96 86 58 80C30 76 14 66 18 54" style={{ pathLength: progress }} />
        ) : (
          <motion.path d="M10 50C50 44 110 40 160 34" style={{ pathLength: progress }} />
        )}
      </svg>
    </motion.div>
  );
}

/** Toque duplo: o círculo de marcador se desenha em volta do ponto tocado e some. */
function Burst({ x, y }: { x: number; y: number }) {
  return (
    <motion.div className="burst" style={{ left: x, top: y }} initial={{ opacity: 1, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 1.15 }} transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }} aria-hidden="true">
      <svg viewBox="0 0 120 120">
        <motion.path d="M24 70C14 38 44 14 70 16C100 18 112 44 104 70C96 96 64 106 42 96C30 90 22 82 26 72" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }} />
      </svg>
      <HeartIcon size={34} filled />
    </motion.div>
  );
}

/** Vídeo: o quadro 16:9 dentro do cartaz rosa; tocar abre o player embutido (youtube-nocookie). Sai da tela = para. */
function VideoBody({ item, active, meta, social }: { item: Item; active: boolean; meta: React.ReactNode; social: React.ReactNode }) {
  const [playing, setPlaying] = useState(false);
  const id = youtubeId(item.url);
  const thumb = item.image_url || (id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null);
  const show = playing && active && id;
  return (
    <div className="video-body">
      {social}
      <div className="video-frame">
        {show ? (
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1&playsinline=1&rel=0&modestbranding=1`}
            title={item.title}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
          />
        ) : (
          <button className="video-poster" onClick={() => setPlaying(true)} aria-label={`Tocar: ${item.title}`}>
            {thumb && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={thumb} alt="" draggable={false} />
            )}
            <span className="play"><PlayIcon size={30} /></span>
          </button>
        )}
      </div>
      <div className="video-text" data-read>
        <h2 className="title">{item.title}</h2>
        {meta}
      </div>
    </div>
  );
}

/** Livro: o trecho é o cartaz. O corpo do texto acompanha o comprimento do trecho. */
function BookBody({ item, social }: { item: Item; social: React.ReactNode }) {
  const text = item.summary ?? item.title;
  const size = text.length < 120 ? "xl" : text.length < 260 ? "lg" : text.length < 420 ? "md" : "sm";
  const [coverOk, setCoverOk] = useState(true);
  const isQuote = item.source === "zenquotes";
  return (
    <div className="book-body" data-read>
      {social}
      <blockquote className={`quote quote-${size}`}>
        <p>“{text}”</p>
      </blockquote>
      {item.reason && <p className="reason">{item.reason}</p>}
      <footer className="book-meta">
        {item.image_url && coverOk && (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="cover" src={item.image_url} alt="" onError={() => setCoverOk(false)} draggable={false} />
        )}
        <p>
          <strong>{item.author}</strong>
          {isQuote ? <span>citação · ZenQuotes</span> : <em>{item.title}</em>}
          {item.explore && <span className="sticker">descoberta</span>}
        </p>
      </footer>
    </div>
  );
}

/**
 * Música: a capa do álbum no cartaz laranja. Tocar abre o player do Spotify (só então carrega o iframe, como no
 * vídeo): quem está logado no Spotify com Premium neste navegador ouve a faixa inteira; os demais, um trecho de 30 s.
 * Sai da tela = descarrega o player e a música para.
 */
function MusicBody({ item, active }: { item: Item; active: boolean }) {
  const [playing, setPlaying] = useState(false);
  const [coverOk, setCoverOk] = useState(true);
  const id = spotifyTrackId(item.url);
  const year = item.published_at ? new Date(item.published_at).getFullYear() : null;
  const album = (item.summary ?? "").split("Álbum:")[1]?.replace(/\s*\(\d{4}\)\s*$/, "").trim(); // o ano já vem de published_at
  const show = playing && active && id;
  return (
    <div className="music-body">
      {show ? (
        <iframe
          className="music-player"
          src={`https://open.spotify.com/embed/track/${id}?utm_source=generator&theme=0`}
          title={`Spotify: ${item.title}`}
          allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
          loading="lazy"
        />
      ) : (
        <button className="music-art" onClick={() => setPlaying(true)} disabled={!id} aria-label={`Ouvir: ${item.title}, ${item.author ?? ""}`}>
          {item.image_url && coverOk && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={item.image_url} alt="" draggable={false} referrerPolicy="no-referrer" onError={() => setCoverOk(false)} />
          )}
          {id && <span className="play"><PlayIcon size={30} /></span>}
        </button>
      )}
      <div className="music-text" data-read>
        <h2 className="title title-mid">{item.title}</h2>
        <p className="byline">{item.author}</p>
        <p className="meta">
          <span>{album ? `${album}` : "Single"}</span>
          {year && <><span aria-hidden="true">·</span><span>{year}</span></>}
          {item.explore && <span className="sticker" title="Fora do seu padrão: ajuda o modelo a descobrir novos gostos">descoberta</span>}
        </p>
        <p className="music-spotify">{show ? "Toque em ▶ no player. Logado no Spotify Premium, toca inteira." : "Toque na capa para ouvir no Spotify"}</p>
      </div>
    </div>
  );
}
