"use client";
import { useState } from "react";
import { KIND } from "./icons";
import type { Item } from "@/lib/supabase";

/** Miniatura com proporção fixa. Sem imagem, ou se ela falhar, mostra o ícone da categoria. */
export default function Thumb({ item }: { item: Pick<Item, "image_url" | "kind"> }) {
  const [failed, setFailed] = useState(false);
  const { Icon } = KIND[item.kind];
  return (
    <div className={`thumb thumb-${item.kind}`}>
      {item.image_url && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={item.image_url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      ) : (
        <Icon size={26} />
      )}
    </div>
  );
}
