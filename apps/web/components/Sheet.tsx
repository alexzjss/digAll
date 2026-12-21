"use client";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { Item } from "@digall/core";
import { shortDate, sourceLabel, youtubeId } from "@/lib/signals";
import { ExternalIcon, KIND, PinIcon, ShareIcon } from "./icons";

/** Aba de leitura que sobe de baixo: resumo completo e link para o original. Arraste para baixo ou Esc fecha. */
export default function Sheet({ item, onClose, onOpen, onSave, saved, saving, saveReady, saveLoadError, onShare }: {
  item: Item | null;
  onClose: () => void;
  onOpen: (item: Item) => void;
  onSave: (item: Item) => void;
  saved: boolean;
  saving: boolean;
  saveReady: boolean;
  saveLoadError: boolean;
  onShare?: (item: Item) => void;
}) {
  const [imageStage, setImageStage] = useState(0);

  useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [item, onClose]);

  useEffect(() => setImageStage(0), [item?.item_id]);

  const videoId = item?.kind === "video" ? youtubeId(item.url) : null;
  const images = [
    item?.image_url,
    ...(videoId ? [
      `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
      `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    ] : []),
  ].filter((source, index, all): source is string => !!source && all.indexOf(source) === index);
  const image = images[imageStage] ?? null;

  return (
    <AnimatePresence>
      {item && (
        <>
          <motion.div className="scrim" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
          <motion.section
            key={item.item_id}
            className={`sheet sheet-${item.kind}`}
            role="dialog"
            aria-modal="true"
            aria-label={item.title}
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", stiffness: 380, damping: 38 }}
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.6 }}
            onDragEnd={(_, info) => (info.offset.y > 120 || info.velocity.y > 600) && onClose()}
          >
            {image && (
              <div className="sheet-hero">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={image}
                  alt=""
                  referrerPolicy="no-referrer"
                  onError={() => setImageStage((stage) => Math.min(stage + 1, images.length))}
                />
              </div>
            )}
            <div className="sheet-band">
              <div className="grabber" aria-hidden="true" />
              <p className="meta">
                <strong>{KIND[item.kind].label}</strong>
                <span>{sourceLabel(item)}</span>
                {item.published_at && item.kind !== "book" && <><span aria-hidden="true">·</span><time>{shortDate(item.published_at)}</time></>}
              </p>
            </div>
            {item.pin?.note && <p className="sheet-pin">Fixado por <strong>@{item.pin.handle}</strong>: “{item.pin.note}”</p>}
            {item.kind === "book" ? (
              <>
                <blockquote className="sheet-quote">“{item.summary}”</blockquote>
                <p className="sheet-author"><strong>{item.author}</strong>{item.source !== "zenquotes" && <> · <em>{item.title}</em></>}</p>
              </>
            ) : (
              <>
                <h2>{item.title}</h2>
                {item.author && <p className="sheet-author">{item.author}</p>}
                {item.summary && <div className="sheet-body">{item.summary}</div>}
              </>
            )}
            <div className="sheet-actions">
              <button className="btn primary" onClick={() => onOpen(item)}>
                <ExternalIcon size={18} />
                Abrir original
              </button>
              <button
                className={`btn sheet-save ${saved ? "is-saved" : ""}`}
                onClick={() => onSave(item)}
                disabled={!saveReady || saveLoadError || saving}
                aria-pressed={saved}
              >
                <PinIcon size={18} filled={saved} />
                {saveLoadError ? "Indisponível" : !saveReady ? "Carregando…" : saving ? "Salvando…" : saved ? "Salvo" : "Salvar"}
              </button>
              {onShare && <button className="btn" onClick={() => onShare(item)} aria-label="Compartilhar"><ShareIcon size={18} /></button>}
              <button className="btn" onClick={onClose}>Fechar</button>
            </div>
          </motion.section>
        </>
      )}
    </AnimatePresence>
  );
}
