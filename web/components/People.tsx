"use client";
import { useCallback, useState } from "react";
import Link from "next/link";
import { follow, profileUrl, unfollow, type Person } from "@/lib/social";

/** Foto do Google, ou a inicial num disco de tinta quando não há foto (ou ela falha). */
export function Avatar({ src, name, size = 40 }: { src: string | null | undefined; name: string; size?: number }) {
  const [ok, setOk] = useState(true);
  const style = { width: size, height: size, fontSize: Math.round(size * 0.42) };
  if (src && ok) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img className="avatar" src={src} alt="" style={style} referrerPolicy="no-referrer" onError={() => setOk(false)} />;
  }
  return <span className="avatar" style={style} aria-hidden="true">{(name.trim()[0] || "?").toUpperCase()}</span>;
}

/** Uma pessoa numa lista: foto, nome, @ e afinidade; à direita, uma ação (seguir, desbloquear…). */
export function PersonRow({ p, action, sub }: { p: Person; action?: React.ReactNode; sub?: React.ReactNode }) {
  const name = p.display_name || p.handle;
  return (
    <li className="person">
      <Link href={profileUrl(p.handle)} className="person-main">
        <Avatar src={p.avatar_url} name={name} size={44} />
        <span className="person-text">
          <strong>{name}</strong>
          <small>
            @{p.handle}
            {typeof p.affinity === "number" && <> · <b className="affinity-inline">{p.affinity}% afinidade</b></>}
            {sub}
          </small>
        </span>
      </Link>
      {action}
    </li>
  );
}

/** Seguir / Seguindo, com atualização otimista. */
export function FollowButton({ myId, person, onChange }: { myId: string; person: Person; onChange?: (on: boolean) => void }) {
  const [on, setOn] = useState(!!person.i_follow);
  const [busy, setBusy] = useState(false);
  const toggle = useCallback(async () => {
    setBusy(true);
    const next = !on;
    setOn(next);
    try {
      if (next) await follow(myId, person.id);
      else await unfollow(myId, person.id);
      onChange?.(next);
    } catch {
      setOn(!next);
    } finally {
      setBusy(false);
    }
  }, [on, myId, person.id, onChange]);
  return (
    <button type="button" className={`btn small ${on ? "" : "primary"}`} onClick={toggle} disabled={busy} aria-pressed={on}>
      {on ? "Seguindo" : "Seguir"}
    </button>
  );
}
