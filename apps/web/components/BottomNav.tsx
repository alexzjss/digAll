"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { unread, UNREAD_EVENT } from "@/lib/social";
import { ExploreIcon, Mark, PeopleIcon, SavedIcon, TodayIcon, UserIcon } from "./icons";

const LINKS = [
  { href: "/", label: "Início", Icon: TodayIcon },
  { href: "/explorar", label: "Explorar", Icon: ExploreIcon },
  { href: "/curtidos", label: "Curtidos", Icon: SavedIcon },
  { href: "/pessoas", label: "Pessoas", Icon: PeopleIcon },
  { href: "/perfil", label: "Perfil", Icon: UserIcon },
];

const HIDDEN = ["/login", "/bem-vindo"];

/** Navegação principal: barra inferior no celular, coluna à esquerda no desktop. Some no login. */
export default function BottomNav() {
  const path = usePathname();
  const hidden = HIDDEN.some((h) => path.startsWith(h));
  const news = useUnread(!hidden, path);
  if (hidden) return null;
  return (
    <nav className="nav" aria-label="Principal">
      <Link href="/" className="nav-brand" aria-label="digAll, início">
        <Mark size={34} /><span>digAll</span>
      </Link>
      {LINKS.map(({ href, label, Icon }) => {
        const on = href === "/" ? path === "/" : path.startsWith(href) || (href === "/pessoas" && path.startsWith("/u/"));
        const dot = href === "/pessoas" && news > 0;
        return (
          <Link key={href} href={href} className="nav-link" aria-current={on ? "page" : undefined}>
            <span className="nav-icon">
              <Icon size={24} filled={on && href === "/curtidos"} />
              {dot && <i className="nav-dot" aria-hidden="true" />}
            </span>
            <span>{label}{dot && <span className="sr-only"> ({news} novidade{news === 1 ? "" : "s"})</span>}</span>
          </Link>
        );
      })}
    </nav>
  );
}

/** Envios não vistos + seguidores novos. Atualiza ao trocar de página, ao voltar para o app e quando a aba Pessoas marca como visto. */
function useUnread(enabled: boolean, path: string) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const load = () => unread().then((u) => alive && setN(u.shares + u.followers)).catch(() => {});
    load();
    const onVisible = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(UNREAD_EVENT, load);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(UNREAD_EVENT, load);
    };
  }, [enabled, path]);
  return n;
}
