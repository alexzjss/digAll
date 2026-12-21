"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FeedItem, Item, Rating } from "@digall/core";
import type { Badge } from "@/lib/social";
import { BackIcon } from "./icons";
import Reel from "./Reel";
import CompletionConfetti from "./CompletionConfetti";

type Props = {
  userId: string;
  items: FeedItem[];
  ratings: Record<number, Rating>;
  active: number;
  initialIndex: number;
  completed: boolean;
  pauseAutoplay?: boolean;
  footer: React.ReactNode;
  badges?: Record<number, Badge>;
  onActive: (index: number) => void;
  onClose: () => void;
  onRate: (item: Item, value: Rating) => void;
  onRead: (item: Item) => void;
  onOpen: (item: Item) => void;
  onShare: (item: Item) => void;
};

export default function StoryViewer({
  userId,
  items,
  ratings,
  active,
  initialIndex,
  completed,
  pauseAutoplay = false,
  footer,
  badges,
  onActive,
  onClose,
  onRate,
  onRead,
  onOpen,
  onShare,
}: Props) {
  const root = useRef<HTMLElement>(null);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const [paused, setPaused] = useState(false);
  const [openPlayers, setOpenPlayers] = useState<Set<number>>(() => new Set());
  const [reducedMotion, setReducedMotion] = useState(false);
  const onPlayerOpenChange = useCallback((itemId: number, open: boolean) => {
    setOpenPlayers((current) => {
      if (current.has(itemId) === open) return current;
      const next = new Set(current);
      if (open) next.add(itemId);
      else next.delete(itemId);
      return next;
    });
  }, []);
  const playerOpen = items[active] ? openPlayers.has(items[active].item_id) : false;
  const isPaused = paused || pauseAutoplay || playerOpen;

  useEffect(() => root.current?.focus(), []);

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(preference.matches);
    update();
    preference.addEventListener("change", update);
    return () => preference.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (reducedMotion || isPaused || completed || items.length === 0 || active >= items.length) return;
    const timer = window.setTimeout(() => {
      const target = root.current?.querySelector<HTMLElement>(`[data-index="${active + 1}"]`);
      target?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 8000);
    return () => window.clearTimeout(timer);
  }, [active, isPaused, reducedMotion, completed, items.length]);

  function navigateTo(index: number) {
    if (index < 0) {
      onClose();
      return;
    }
    const target = root.current?.querySelector<HTMLElement>(`[data-index="${index}"]`);
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function onPointerDown(event: React.PointerEvent<HTMLElement>) {
    if ((event.target as HTMLElement).closest("button, a, iframe, .rail")) return;
    pointer.current = { x: event.clientX, y: event.clientY };
    setPaused(true);
  }

  function onPointerUp(event: React.PointerEvent<HTMLElement>) {
    const start = pointer.current;
    pointer.current = null;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (dy > 90 && Math.abs(dy) > Math.abs(dx)) {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    } else if (Math.abs(dx) < 8 && Math.abs(dy) < 8) {
      if (start.x > window.innerWidth * 0.72) {
        event.preventDefault();
        event.stopPropagation();
        navigateTo(active + 1);
      } else if (start.x < window.innerWidth * 0.28) {
        event.preventDefault();
        event.stopPropagation();
        navigateTo(active - 1);
      }
    }
    setPaused(false);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLElement>) {
    if (event.key === "Escape") onClose();
    else if (event.key === "ArrowRight") navigateTo(active + 1);
    else if (event.key === "ArrowLeft") navigateTo(active - 1);
    else return;
    event.preventDefault();
  }

  return (
    <section
      ref={root}
      className={`story-viewer ${isPaused || reducedMotion ? "is-paused" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label="Histórias de hoje"
      tabIndex={-1}
      onPointerDownCapture={onPointerDown}
      onPointerUpCapture={onPointerUp}
      onPointerCancel={() => {
        pointer.current = null;
        setPaused(false);
      }}
      onKeyDown={onKeyDown}
    >
      <header className="story-viewer-top">
        <ol className="story-progress" aria-label={`História ${Math.min(active + 1, items.length)} de ${items.length}`}>
          {items.map((item, index) => (
            <li key={item.item_id} className={`story-progress-segment cat-${item.kind}`} data-state={index < active ? "done" : index === active ? "now" : "next"} />
          ))}
        </ol>
        <button className="story-close" onClick={onClose} aria-label="Fechar histórias"><BackIcon size={22} /></button>
      </header>
      <Reel
        userId={userId}
        items={items}
        ratings={ratings}
        visible
        keyboard={false}
        initialIndex={initialIndex}
        onActive={onActive}
        footer={footer}
        onRate={onRate}
        onRead={onRead}
        onOpen={onOpen}
        onShare={onShare}
        onPlayerOpenChange={onPlayerOpenChange}
        badges={badges}
      />
      <CompletionConfetti active={completed} />
    </section>
  );
}
