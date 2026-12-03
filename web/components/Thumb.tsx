"use client";
import { useState } from "react";
import { KIND } from "./icons";
import type { FeedItem } from "@/lib/supabase";

/** Miniatura com proporção fixa (sem salto de layout). Sem imagem, ou se ela falhar, mostra o bloco do tipo. */
export default function Thumb({ item, className = "" }: { item: Pick<FeedItem, "image_url" | "kind" | "source">; className?: string }) {
  const [failed, setFailed] = useState(false);
  const { Icon } = KIND[item.kind];
  const showImage = item.image_url && !failed;

  return (
    <div className={`thumb thumb-${item.kind} ${className}`}>
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={item.image_url!}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      ) : (
        <div className="thumb-fallback"><Icon size={28} /></div>
      )}
    </div>
  );
}
