"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Mark, SavedIcon, TodayIcon, UserIcon } from "./icons";

const LINKS = [
  { href: "/", label: "Início", Icon: TodayIcon },
  { href: "/curtidos", label: "Curtidos", Icon: SavedIcon },
  { href: "/perfil", label: "Perfil", Icon: UserIcon },
];

/** Navegação principal: barra inferior no celular, coluna à esquerda no desktop. Some no login. */
export default function BottomNav() {
  const path = usePathname();
  if (path.startsWith("/login") || path.startsWith("/bem-vindo")) return null;
  return (
    <nav className="nav" aria-label="Principal">
      <Link href="/" className="nav-brand" aria-label="digAll, início">
        <Mark size={34} /><span>digAll</span>
      </Link>
      {LINKS.map(({ href, label, Icon }) => {
        const on = href === "/" ? path === "/" : path.startsWith(href);
        return (
          <Link key={href} href={href} className="nav-link" aria-current={on ? "page" : undefined}>
            <Icon size={24} filled={on && href === "/curtidos"} />
            <span>{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
