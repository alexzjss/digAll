"use client";
import { useState } from "react";
import { motion, useMotionValue, useTransform, animate, type PanInfo } from "framer-motion";
import type { Item, Rating } from "@/lib/supabase";
import { isOld, shortDate, sourceLabel, youtubeId } from "@/lib/signals";
import { ExternalIcon, HeartIcon, KIND, PlayIcon, ReadIcon, XIcon } from "./icons";

const SWIPE_PX = 110;
const SWIPE_VELOCITY = 650;

type Props = {
  item: Item;
  rating: Rating;
  active: boolean;
  badge?: string; // ex.: "Hoje · 1/4"
  onRate: (value: Rating) => void;
  onRead: () => void;
  onOpen: () => void;
};

/** Um card em tela cheia. Arrastar para a direita = gostei, para a esquerda = não curti (os botões fazem o mesmo). */
export default function Card({ item, rating, active, badge, onRate, onRead, onOpen }: Props) {
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-300, 0, 300], [-7, 0, 7]);
  const likeOpacity = useTransform(x, [20, SWIPE_PX], [0, 1]);
  const nopeOpacity = useTransform(x, [-SWIPE_PX, -20], [1, 0]);

  function onDragEnd(_: unknown, info: PanInfo) {
    const dx = info.offset.x;
    const v = info.velocity.x;
    if (dx > SWIPE_PX || v > SWIPE_VELOCITY) onRate(1);
    else if (dx < -SWIPE_PX || v < -SWIPE_VELOCITY) onRate(-1);
    animate(x, 0, { type: "spring", stiffness: 420, damping: 34 });
  }

  const { label, Icon } = KIND[item.kind];
  const date = shortDate(item.published_at);

  return (
    <article className={`card card-${item.kind}`} data-rating={rating ?? 0} aria-roledescription="card" aria-label={`${label}: ${item.title}`}>
      <motion.div
        className="card-drag"
        style={{ x, rotate }}
        drag="x"
        dragDirectionLock
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={0.85}
        onDragEnd={onDragEnd}
      >
        <Body item={item} active={active} onRead={onRead} />

        <div className="card-info">
          <p className="meta">
            <span className="chip"><Icon size={14} />{label}</span>
            <span>{sourceLabel(item)}</span>
            {date && item.kind !== "book" && <><span className="sep" aria-hidden="true">·</span><time className={isOld(item) ? "old" : ""}>{date}</time></>}
            {badge && <span className="chip chip-ghost">{badge}</span>}
            {item.explore && <span className="chip chip-explore" title="Fora do seu padrão: ajuda o modelo a descobrir novos gostos">Descoberta</span>}
          </p>
          {item.kind !== "book" && (
            <h2 className="title" onClick={onRead}>{item.title}</h2>
          )}
          {item.kind !== "book" && item.summary && item.kind !== "video" && (
            <p className="summary" onClick={onRead}>{item.summary}</p>
          )}
          {item.kind === "video" && item.author && <p className="byline">{item.author}</p>}
        </div>

        <motion.div className="stamp stamp-like" style={{ opacity: likeOpacity }} aria-hidden="true"><HeartIcon size={40} filled /></motion.div>
        <motion.div className="stamp stamp-nope" style={{ opacity: nopeOpacity }} aria-hidden="true"><XIcon size={40} /></motion.div>
      </motion.div>

      <div className="rail" role="group" aria-label="Ações">
        <button className={`rail-btn like ${rating === 1 ? "on" : ""}`} onClick={() => onRate(rating === 1 ? null : 1)} aria-pressed={rating === 1} title="Gostei (→)">
          <HeartIcon filled={rating === 1} /><span>Gostei</span>
        </button>
        <button className={`rail-btn nope ${rating === -1 ? "on" : ""}`} onClick={() => onRate(rating === -1 ? null : -1)} aria-pressed={rating === -1} title="Não curti (←)">
          <XIcon /><span>Não curti</span>
        </button>
        <button className="rail-btn" onClick={onRead} title="Ler mais (Enter)">
          <ReadIcon /><span>Ler</span>
        </button>
        <button className="rail-btn" onClick={onOpen} title="Abrir original (O)">
          <ExternalIcon /><span>Abrir</span>
        </button>
      </div>
    </article>
  );
}

function Body({ item, active, onRead }: { item: Item; active: boolean; onRead: () => void }) {
  if (item.kind === "video") return <VideoBody item={item} active={active} />;
  if (item.kind === "book") return <BookBody item={item} onRead={onRead} />;
  return <Backdrop item={item} />;
}

/** Notícias e papers: imagem sangrando com gradiente; sem imagem, um fundo tipográfico da categoria. */
function Backdrop({ item }: { item: Item }) {
  const [failed, setFailed] = useState(false);
  const { Icon } = KIND[item.kind];
  return (
    <div className="backdrop" aria-hidden="true">
      {item.image_url && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={item.image_url} alt="" referrerPolicy="no-referrer" decoding="async" onError={() => setFailed(true)} draggable={false} />
      ) : (
        <div className="backdrop-fallback"><Icon size={160} /></div>
      )}
    </div>
  );
}

/** Vídeo: thumbnail grande; tocar abre o player embutido (youtube-nocookie). Sai da tela = para. */
function VideoBody({ item, active }: { item: Item; active: boolean }) {
  const [playing, setPlaying] = useState(false);
  const id = youtubeId(item.url);
  const thumb = item.image_url || (id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null);
  const show = playing && active && id;
  return (
    <div className="video">
      {thumb && (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="video-blur" src={thumb} alt="" aria-hidden="true" draggable={false} />
      )}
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
    </div>
  );
}

/** Livro: a frase é a estrela. O tamanho da fonte acompanha o comprimento do trecho. */
function BookBody({ item, onRead }: { item: Item; onRead: () => void }) {
  const text = item.summary ?? item.title;
  const size = text.length < 120 ? "xl" : text.length < 260 ? "lg" : text.length < 420 ? "md" : "sm";
  const [coverOk, setCoverOk] = useState(true);
  const isQuote = item.source === "zenquotes";
  return (
    <div className="book">
      <blockquote className={`quote quote-${size}`} onClick={onRead}>
        <p>{text}</p>
      </blockquote>
      <footer className="book-meta">
        {item.image_url && coverOk && (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="cover" src={item.image_url} alt="" onError={() => setCoverOk(false)} draggable={false} />
        )}
        <div>
          <strong>{item.author}</strong>
          {!isQuote && <span>{item.title}</span>}
          {isQuote && <span>Citação · via ZenQuotes</span>}
        </div>
      </footer>
    </div>
  );
}
