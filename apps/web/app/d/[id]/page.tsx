"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import type { Item, Rating } from "@digall/core";
import { requireUser, supabase } from "@/lib/supabase";
import { logEvent, openOriginal, saveRating } from "@/lib/signals";
import { badges as loadBadges, pin as pinItem, unpin as unpinItem, type Badge } from "@/lib/social";
import Reel from "@/components/Reel";
import Sheet from "@/components/Sheet";
import ShareSheet from "@/components/ShareSheet";
import { BackIcon, UndoIcon } from "@/components/icons";

const FIELDS = "id, url, source, kind, title, summary, author, published_at, image_url";

/** Um dig em tela cheia: destino dos links compartilhados, das grades de perfil e dos Recebidos. */
export default function DigPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [uid, setUid] = useState<string | null>(null);
  const [item, setItem] = useState<Item | null | undefined>(undefined);
  const [ratings, setRatings] = useState<Record<number, Rating>>({});
  const [social, setSocial] = useState<Record<number, Badge>>({});
  const [sheet, setSheet] = useState<Item | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveReady, setSaveReady] = useState(false);
  const [saveLoadError, setSaveLoadError] = useState(false);
  const [sharing, setSharing] = useState<Item | null>(null);
  const [toast, setToast] = useState<{ id: number; text: string; undo?: () => void } | null>(null);

  useEffect(() => {
    const itemId = Number(id);
    requireUser().then(async (u) => {
      if (!u) return;
      setUid(u);
      if (!Number.isSafeInteger(itemId)) return setItem(null);
      const [{ data }, { data: r }, { data: pin, error: pinError }] = await Promise.all([
        supabase.from("items").select(FIELDS).eq("id", itemId).maybeSingle(),
        supabase.from("ratings").select("rating").match({ user_id: u, item_id: itemId }).maybeSingle(),
        supabase.from("pins").select("item_id").match({ user_id: u, item_id: itemId }).maybeSingle(),
      ]);
      setSaved(Boolean(pin));
      setSaveReady(true);
      setSaveLoadError(Boolean(pinError));
      if (!data) return setItem(null);
      const { id: iid, ...rest } = data as { id: number } & Omit<Item, "item_id">;
      setItem({ ...rest, item_id: iid, rating: (r?.rating as Rating) ?? null });
      loadBadges([iid]).then(setSocial);
    });
  }, [id]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const rate = useCallback((it: Item, value: Rating) => {
    if (!uid) return;
    const prev = ratings[it.item_id] ?? it.rating ?? null;
    const apply = (v: Rating, back: Rating) => {
      setRatings((x) => ({ ...x, [it.item_id]: v }));
      saveRating(uid, it, v).then((ok) => !ok && setRatings((x) => ({ ...x, [it.item_id]: back })));
    };
    apply(value, prev);
    if (value !== null) {
      setToast({
        id: Date.now(),
        text: value === 1 ? "Curtido. Vai para os seus curtidos." : "Passou. Vai aparecer menos disso.",
        undo: () => { apply(prev, value); setToast(null); },
      });
    }
  }, [uid, ratings]);

  const read = useCallback((it: Item) => { if (uid) logEvent(uid, it.item_id, "expand"); setSheet(it); }, [uid]);
  const open = useCallback((it: Item) => uid && openOriginal(uid, it), [uid]);
  const toggleSave = useCallback(async (it: Item) => {
    if (!uid || saving) return;
    setSaving(true);
    try {
      if (saved) {
        await unpinItem(uid, it.item_id);
        setSaved(false);
        setToast({ id: Date.now(), text: "Removido dos seus itens salvos." });
      } else {
        await pinItem(uid, it.item_id, "");
        setSaved(true);
        setToast({ id: Date.now(), text: "Salvo no seu perfil; quem te segue pode ver." });
      }
    } catch (error) {
      setToast({ id: Date.now(), text: `Não foi possível salvar: ${(error as Error).message}` });
    } finally {
      setSaving(false);
    }
  }, [saved, saving, uid]);
  const share = useCallback((it: Item) => { setToast(null); setSharing(it); }, []);
  const closeShare = useCallback(() => setSharing(null), []);
  const shareDone = useCallback((text: string) => {
    setToast({ id: Date.now(), text });
    if (text.startsWith("Fixado no seu perfil")) setSaved(true);
    if (text.startsWith("Desafixado do seu perfil")) setSaved(false);
  }, []);

  function back() {
    if (window.history.length > 1) router.back();
    else router.push("/");
  }

  return (
    <main className="app dig-page" data-tab={item?.kind}>
      <header className="topbar dig-top">
        <button type="button" className="btn small" onClick={back}><BackIcon size={18} />Voltar</button>
      </header>
      {item === undefined || !uid ? (
        <div className="reel"><section className="slide"><div className="card card-loading" aria-busy="true"><span className="loader" aria-hidden="true"><i /><i /><i /></span></div></section></div>
      ) : item === null ? (
        <div className="reel"><section className="slide"><div className="card card-end"><div className="end-inner">
          <h2>Este dig não está mais aqui</h2>
          <p className="muted">Ele pode ter saído do acervo (itens antigos que ninguém guardou são apagados) ou o link está errado.</p>
          <Link href="/" className="btn primary">Ir para o feed</Link>
        </div></div></section></div>
      ) : (
        <Reel
          userId={uid}
          items={[item]}
          ratings={ratings}
          visible={!sheet && !sharing}
          keyboard={!sheet && !sharing}
          onRate={(it, v) => rate(it, v)}
          onRead={read}
          onOpen={open}
          onShare={share}
          badges={social}
        />
      )}

      <Sheet
        item={sheet}
        onClose={() => setSheet(null)}
        onOpen={open}
        onSave={toggleSave}
        saved={saved}
        saving={saving}
        saveReady={saveReady}
        saveLoadError={saveLoadError}
        onShare={(i) => { setSheet(null); share(i); }}
      />
      {uid && <ShareSheet userId={uid} item={sharing} onClose={closeShare} onDone={shareDone} />}

      <AnimatePresence>
        {toast && (
          <motion.div key={toast.id} className="toast" role="status" initial={{ y: 24, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 24, opacity: 0 }}>
            <span>{toast.text}</span>
            {toast.undo && <button onClick={toast.undo}><UndoIcon size={18} />Desfazer</button>}
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}
