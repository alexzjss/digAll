"use client";
import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { Item } from "@/lib/supabase";
import { digUrl, myNetwork, myPin, pin, sendTo, shareLink, unpin, type Person } from "@/lib/social";
import { norm } from "@/lib/keywords";
import { Avatar } from "./People";
import { KIND, LinkIcon, PinIcon, SendIcon } from "./icons";

type Props = {
  userId: string;
  item: Item | null;
  onClose: () => void;
  /** Mensagem curta para o toast da página ("Fixado no seu perfil", "Enviado para 2 pessoas"…). */
  onDone: (text: string) => void;
};

/**
 * Folha de compartilhar um dig. Três saídas:
 * fixar no seu perfil (com nota), enviar direto para quem você segue e mandar o link para fora do app.
 */
export default function ShareSheet(props: Props) {
  return <AnimatePresence>{props.item && <ShareBody key={props.item.item_id} {...props} item={props.item} />}</AnimatePresence>;
}

function ShareBody({ userId, item, onClose, onDone }: Props & { item: Item }) {
  const [note, setNote] = useState("");
  const [pinned, setPinned] = useState<boolean | null>(null);
  const [people, setPeople] = useState<Person[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<"pin" | "send" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    myPin(userId, item.item_id).then((p) => {
      setPinned(!!p);
      if (p?.note) setNote(p.note);
    });
    myNetwork("following").then(setPeople).catch(() => setPeople([]));
  }, [item.item_id, userId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const shown = useMemo(() => {
    const n = norm(q);
    return (people ?? []).filter((p) => !n || norm(`${p.display_name ?? ""} ${p.handle}`).includes(n));
  }, [people, q]);

  const title = item.kind === "book" ? `“${(item.summary ?? item.title).slice(0, 80)}…”` : item.title;

  async function togglePin() {
    setBusy("pin");
    setError(null);
    try {
      if (pinned) {
        await unpin(userId, item.item_id);
        setPinned(false);
        onDone("Desafixado do seu perfil.");
      } else {
        await pin(userId, item.item_id, note);
        setPinned(true);
        onDone("Fixado no seu perfil. Quem te segue vai ver.");
        onClose();
      }
    } catch (e) {
      setError(`Não deu para fixar: ${(e as Error).message}`);
    } finally {
      setBusy(null);
    }
  }

  async function updateNote() {
    setBusy("pin");
    try {
      await pin(userId, item.item_id, note);
      onDone("Nota atualizada.");
      onClose();
    } catch (e) {
      setError(`Não deu para salvar a nota: ${(e as Error).message}`);
    } finally {
      setBusy(null);
    }
  }

  async function send() {
    if (!picked.size) return;
    setBusy("send");
    setError(null);
    try {
      const n = await sendTo(userId, [...picked], item.item_id, note);
      const total = picked.size;
      onDone(n === total ? `Enviado para ${total} pessoa${total === 1 ? "" : "s"}.` : n === 0 ? "Você já tinha enviado este dig." : `Enviado para ${n}; o resto já tinha recebido.`);
      onClose();
    } catch (e) {
      const msg = (e as Error).message;
      setError(msg.includes("limite") ? "Você chegou ao limite de envios de hoje." : `Não deu para enviar: ${msg}`);
    } finally {
      setBusy(null);
    }
  }

  async function external() {
    const r = await shareLink(digUrl(item.item_id), item.title);
    if (r === "copied") onDone("Link copiado.");
    else if (r === "failed") setError("Não deu para copiar o link.");
  }

  function togglePerson(id: string) {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
  }

  return (
    <>
      <motion.div className="scrim" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
      <motion.section
        className={`sheet share sheet-${item.kind}`}
        role="dialog"
        aria-modal="true"
        aria-label="Compartilhar"
        initial={{ y: "100%" }}
        animate={{ y: 0 }}
        exit={{ y: "100%" }}
        transition={{ type: "spring", stiffness: 380, damping: 38 }}
      >
        <div className="sheet-band">
          <div className="grabber" aria-hidden="true" />
          <p className="meta"><strong>Compartilhar</strong><span>{KIND[item.kind].label}</span></p>
          <p className="share-title">{title}</p>
        </div>

        <div className="share-body">
          <label className="share-note">
            <span>Nota <small>(opcional) {note.length}/280</small></span>
            <textarea value={note} maxLength={280} rows={2} placeholder="Por que vale a pena?" onChange={(e) => setNote(e.target.value)} />
          </label>

          <section className="share-block">
            <h3><PinIcon size={18} filled={!!pinned} /> Fixar no seu perfil</h3>
            <p className="share-hint">Aparece no seu perfil e, para quem te segue, no meio do feed.</p>
            <div className="share-row">
              <button type="button" className={`btn small ${pinned ? "" : "primary"}`} onClick={togglePin} disabled={pinned === null || busy !== null}>
                {busy === "pin" ? "Aguarde…" : pinned ? "Desafixar" : "Fixar"}
              </button>
              {pinned && <button type="button" className="btn small" onClick={updateNote} disabled={busy !== null}>Salvar nota</button>}
            </div>
          </section>

          <section className="share-block">
            <h3><SendIcon size={18} /> Enviar para</h3>
            {people === null ? (
              <p className="share-hint">Carregando…</p>
            ) : people.length === 0 ? (
              <p className="share-hint">Você ainda não segue ninguém. Encontre pessoas na aba Pessoas.</p>
            ) : (
              <>
                {people.length > 6 && <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar entre quem você segue" aria-label="Buscar entre quem você segue" />}
                <ul className="share-people">
                  {shown.map((p) => {
                    const on = picked.has(p.id);
                    const name = p.display_name || p.handle;
                    return (
                      <li key={p.id}>
                        <button type="button" aria-pressed={on} onClick={() => togglePerson(p.id)}>
                          <Avatar src={p.avatar_url} name={name} size={36} />
                          <span className="share-who"><strong>{name}</strong><small>@{p.handle}</small></span>
                          <i aria-hidden="true">{on ? "✓" : ""}</i>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </section>
          {error && <p className="share-error" role="alert">{error}</p>}
        </div>

        <div className="sheet-actions">
          <button type="button" className="btn primary" onClick={send} disabled={!picked.size || busy !== null}>
            <SendIcon size={18} />{busy === "send" ? "Enviando…" : picked.size ? `Enviar para ${picked.size}` : "Enviar"}
          </button>
          <button type="button" className="btn" onClick={external} aria-label="Compartilhar link"><LinkIcon size={18} />Link</button>
        </div>
      </motion.section>
    </>
  );
}
