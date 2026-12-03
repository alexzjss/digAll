"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { handleProblem, myBlocks, profileUrl, shareLink, unblock, type Person } from "@/lib/social";
import { PersonRow } from "./People";
import { LinkIcon } from "./icons";

/** Seção "Perfil social" do Perfil: @usuário, público/privado, link e bloqueados. Salva na hora, separado do resto. */
export default function SocialSettings({ uid }: { uid: string }) {
  const [handle, setHandle] = useState("");
  const [saved, setSaved] = useState("");
  const [isPublic, setIsPublic] = useState<boolean | null>(null);
  const [blocked, setBlocked] = useState<Person[] | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase.from("profiles").select("handle, is_public").eq("id", uid).single().then(({ data }) => {
      if (!data) return;
      setHandle(data.handle);
      setSaved(data.handle);
      setIsPublic(data.is_public);
      if (window.location.hash === "#social") requestAnimationFrame(() => document.getElementById("social")?.scrollIntoView({ block: "start" }));
    });
    myBlocks().then(setBlocked).catch(() => setBlocked([]));
  }, [uid]);

  const clean = handle.trim().replace(/^@/, "").toLowerCase();
  const problem = clean === saved ? null : handleProblem(clean);

  async function saveHandle() {
    if (problem || clean === saved) return;
    setBusy(true);
    const { error } = await supabase.from("profiles").update({ handle: clean }).eq("id", uid);
    setBusy(false);
    if (error) return setStatus(error.code === "23505" ? `@${clean} já está em uso. Tente outro.` : `Erro: ${error.message}`);
    setSaved(clean);
    setHandle(clean);
    setStatus(`Pronto: agora você é @${clean}. O link antigo deixa de funcionar.`);
  }

  async function togglePublic() {
    if (isPublic === null) return;
    const next = !isPublic;
    setIsPublic(next);
    // responder aqui também conta como resposta ao aviso de "agora o digAll tem perfis"
    const { error } = await supabase.from("profiles").update({ is_public: next, social_consent_at: new Date().toISOString() }).eq("id", uid);
    if (error) {
      setIsPublic(!next);
      return setStatus(`Erro: ${error.message}`);
    }
    setStatus(next ? "Seu perfil agora é público." : "Seu perfil agora é privado.");
  }

  async function doUnblock(p: Person) {
    await unblock(uid, p.id).catch(() => {});
    setBlocked((b) => (b ?? []).filter((x) => x.id !== p.id));
  }

  async function copy() {
    const r = await shareLink(profileUrl(saved), "Meu perfil no digAll");
    if (r === "copied") setStatus("Link do perfil copiado.");
  }

  return (
    <fieldset className="group" id="social">
      <legend>Perfil social</legend>
      <p className="hint">
        Num perfil público, quem te encontra vê seus <strong>fixados, curtidos, digs que você abriu</strong> e seus temas. Nunca o “não quero ver”, o que você descartou ou só viu passar.
      </p>

      <label className="handle-field">
        <span>Seu @usuário</span>
        <span className="handle-input">
          <b aria-hidden="true">@</b>
          <input value={handle} onChange={(e) => setHandle(e.target.value.toLowerCase())} autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={25} aria-invalid={!!problem} aria-describedby="handle-help" />
          <button type="button" className="btn small primary" onClick={saveHandle} disabled={!!problem || clean === saved || busy}>Salvar</button>
        </span>
        <small id="handle-help" className={problem ? "kw-note" : "hint"}>{problem ?? "Letras sem acento, números, ponto e _ (3 a 24)."}</small>
      </label>

      <button type="button" className={`switch ${isPublic ? "on" : ""}`} role="switch" aria-checked={!!isPublic} onClick={togglePublic} disabled={isPublic === null}>
        <span>
          <strong>{isPublic ? "Perfil público" : "Perfil privado"}</strong>
          <small>{isPublic ? "Aparece na busca, nas sugestões e nos selos “curtido por quem você segue”." : "Ninguém te encontra nem vê o que você curte. Envios de quem você segue continuam chegando."}</small>
        </span>
        <i aria-hidden="true" />
      </button>

      {saved && (
        <div className="share-row">
          <Link href={profileUrl(saved)} className="btn small">Ver meu perfil</Link>
          <button type="button" className="btn small" onClick={copy}><LinkIcon size={16} />Copiar link</button>
        </div>
      )}
      {status && <p className="muted" role="status">{status}</p>}

      {blocked && blocked.length > 0 && (
        <>
          <h3 className="section-title">Bloqueados</h3>
          <ul className="people">
            {blocked.map((p) => (
              <PersonRow key={p.id} p={p} action={<button type="button" className="btn small" onClick={() => doUnblock(p)}>Desbloquear</button>} />
            ))}
          </ul>
        </>
      )}
    </fieldset>
  );
}
