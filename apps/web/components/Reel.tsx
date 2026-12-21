"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Item, Rating } from "@digall/core";
import type { Badge } from "@/lib/social";
import { logEvent } from "@/lib/signals";
import Card from "./Card";

type Props = {
  userId: string;
  items: Item[];
  ratings: Record<number, Rating>;
  savedItems?: Set<number>;
  savingItems?: Set<number>;
  savedItemsReady?: boolean;
  savedItemsError?: boolean;
  visible: boolean; // aba ativa e sem aba de leitura aberta (teclado e contagem de tempo)
  keyboard: boolean;
  initialIndex?: number;
  onActive?: (index: number) => void; // índice do card na tela (barra de progresso do digest)
  footer?: React.ReactNode; // último "card" (fim do digest, carregando, acabou…)
  onRate: (item: Item, value: Rating) => void;
  onRead: (item: Item) => void;
  onOpen: (item: Item) => void;
  onSave?: (item: Item) => void;
  onShare: (item: Item) => void;
  onReveal?: () => void;
  badges?: Record<number, Badge>;
  onNearEnd?: () => void;
};

/**
 * Feed vertical em tela cheia, um card por vez (rolagem com encaixe).
 * Registra quanto tempo cada card ficou na tela (`view`), sinal fraco para o modelo.
 * Teclado: ↑/↓ ou K/J navegam, → ou L = gostei, ← ou H = passo, Enter = ler, O = abrir, S = compartilhar.
 */
export default function Reel({ userId, items, ratings, savedItems, savingItems, savedItemsReady, savedItemsError, visible, keyboard, initialIndex = 0, onActive, footer, onRate, onRead, onOpen, onSave, onShare, onReveal, badges, onNearEnd }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const seen = useRef<{ id: number; t: number } | null>(null);

  useEffect(() => {
    if (initialIndex <= 0 || initialIndex >= items.length) return;
    const target = ref.current?.querySelector<HTMLElement>(`[data-index="${initialIndex}"]`);
    target?.scrollIntoView({ behavior: "auto", block: "start" });
    setActive(initialIndex);
  }, [initialIndex, items.length]);

  // --- qual card está na tela ---
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.index));
      },
      { root, threshold: 0.6 },
    );
    root.querySelectorAll<HTMLElement>("[data-index]").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [items.length, footer]);

  // --- tempo de tela do card ativo (fecha a conta ao trocar de card, de aba ou sair do app) ---
  const flush = useCallback(() => {
    const s = seen.current;
    seen.current = null;
    if (!s) return;
    const secs = (Date.now() - s.t) / 1000;
    if (secs >= 0.3) logEvent(userId, s.id, "view", Math.min(Math.round(secs * 10) / 10, 600));
  }, [userId]);

  const activeId = items[active]?.item_id;
  useEffect(() => {
    flush();
    if (visible && activeId !== undefined) seen.current = { id: activeId, t: Date.now() };
  }, [activeId, visible, flush]);

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") flush();
      else if (visible && activeId !== undefined) seen.current = { id: activeId, t: Date.now() };
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [flush, visible, activeId]);

  useEffect(() => () => flush(), [flush]);

  useEffect(() => {
    onActive?.(active);
  }, [active, onActive]);

  // --- carrega mais quando faltam poucos cards ---
  useEffect(() => {
    if (onNearEnd && active >= items.length - 3) onNearEnd();
  }, [active, items.length, onNearEnd]);

  const go = useCallback((i: number) => {
    const el = ref.current?.querySelector<HTMLElement>(`[data-index="${i}"]`);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const rate = useCallback(
    (item: Item, value: Rating, index: number) => {
      onRate(item, value);
      if (value !== null) setTimeout(() => go(index + 1), 380); // avaliou → próximo
    },
    [onRate, go],
  );

  useEffect(() => {
    if (!keyboard) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.metaKey || e.ctrlKey || e.altKey) return;
      const item = items[active];
      const k = e.key.toLowerCase();
      if (k === "arrowdown" || k === "j") go(active + 1);
      else if (k === "arrowup" || k === "k") go(Math.max(0, active - 1));
      else if (!item) return;
      else if (k === "arrowright" || k === "l") rate(item, 1, active);
      else if (k === "arrowleft" || k === "h") rate(item, -1, active);
      else if (k === "enter") onRead(item);
      else if (k === "o") onOpen(item);
      else if (k === "s") onShare(item);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [keyboard, items, active, go, rate, onRead, onOpen, onShare]);

  return (
    <div className="reel" ref={ref}>
      {items.map((it, i) => (
        <section className="slide" data-index={i} key={it.item_id}>
          {Math.abs(i - active) <= 2 ? (
            <Card
              item={it}
              rating={ratings[it.item_id] ?? it.rating ?? null}
              saved={savedItems?.has(it.item_id) ?? false}
              saving={savingItems?.has(it.item_id) ?? false}
              saveReady={savedItemsReady ?? true}
              saveLoadError={savedItemsError ?? false}
              active={i === active && visible}
              onRate={(v) => rate(it, v, i)}
              onRead={() => onRead(it)}
              onOpen={() => onOpen(it)}
              onSave={onSave ? () => onSave(it) : undefined}
              onShare={() => onShare(it)}
              onReveal={onReveal}
              badge={badges?.[it.item_id]}
            />
          ) : (
            <div className="card card-placeholder" aria-hidden="true" />
          )}
        </section>
      ))}
      {footer && (
        // a chave muda a cada carga: o card de fim/carregando é recriado no final e o encaixe da
        // rolagem cai no primeiro item novo, em vez de "seguir" o card de carregamento
        <section className="slide" data-index={items.length} key={`footer-${items.length}`}>
          {footer}
        </section>
      )}
    </div>
  );
}
