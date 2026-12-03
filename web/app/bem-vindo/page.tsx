"use client";
import { useEffect, useMemo, useState } from "react";
import { requireUser, supabase } from "@/lib/supabase";
import KeywordPicker, { type Blocked } from "@/components/KeywordPicker";
import { Mark } from "@/components/icons";
import { LIMITS, ONBOARDED_KEY, loadCatalog, norm, suggest, type Catalog } from "@/lib/keywords";

const STEPS = [
  { key: "topics", title: "O que te interessa?", hint: "Escolha os temas que você quer acompanhar. Eles viram buscas diárias e o primeiro digest já sai com a sua cara.", max: LIMITS.topics },
  { key: "about", title: "Quem é você?", hint: "Sua área, o que estuda ou faz e o tipo de conteúdo que te prende.", max: LIMITS.about },
  { key: "avoid", title: "O que evitar?", hint: "Assuntos que você não quer ver. O digest empurra isso para baixo.", max: LIMITS.avoid },
] as const;
type Key = (typeof STEPS)[number]["key"];

/** Primeira experiência depois do login: três passos em tela cheia, cada um com o mesmo seletor do perfil. */
export default function BemVindo() {
  const [uid, setUid] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [tags, setTags] = useState<Record<Key, string[]>>({ topics: [], about: [], avoid: [] });
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [handle, setHandle] = useState<string | null>(null);

  useEffect(() => {
    loadCatalog().then(setCatalog).catch(() => {});
    requireUser().then(async (id) => {
      setUid(id);
      if (!id) return;
      const { data } = await supabase.from("profiles").select("handle, is_public").eq("id", id).single();
      if (data?.is_public) setHandle(data.handle);
    });
  }, []);

  const cur = STEPS[step];
  const wanted = useMemo(() => [...tags.topics, ...tags.about], [tags]);
  const blocked: Blocked = useMemo(
    () => new Map((cur.key === "avoid" ? wanted : tags.avoid).map((v) => [norm(v), cur.key === "avoid" ? "seus interesses" : "“Não quero ver”"])),
    [cur.key, wanted, tags.avoid],
  );
  const suggestions = catalog ? suggest(catalog, { chosen: cur.key === "avoid" ? [] : wanted, exclude: new Set(tags[cur.key].map(norm)) }) : [];
  const needMore = cur.key === "topics" && tags.topics.length < LIMITS.onboardingMin;
  const last = step === STEPS.length - 1;

  function skip() {
    localStorage.setItem(ONBOARDED_KEY, "1");
    window.location.href = "/";
  }

  async function next() {
    if (!last) return setStep(step + 1);
    if (!uid) return;
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.from("profiles").update({
      topics: tags.topics, about_tags: tags.about, avoid_tags: tags.avoid,
    }).eq("id", uid);
    if (err) {
      setBusy(false);
      return setError(`Erro: ${err.message}`);
    }
    localStorage.setItem(ONBOARDED_KEY, "1");
    window.location.href = "/";
  }

  return (
    <main className="onb">
      <header className="onb-top">
        <Mark size={40} />
        <ol className="onb-steps" aria-label={`Passo ${step + 1} de ${STEPS.length}`}>
          {STEPS.map((s, i) => <li key={s.key} data-state={i < step ? "done" : i === step ? "now" : "next"} />)}
        </ol>
        <button type="button" className="btn small" onClick={skip}>Pular</button>
      </header>

      <div className="onb-body">
        <h1>{cur.title}</h1>
        <KeywordPicker
          key={cur.key}
          title={cur.title}
          hint={cur.hint}
          headingLevel="h2"
          tone={cur.key === "avoid" ? "avoid" : "want"}
          value={tags[cur.key]}
          onChange={(v) => setTags((t) => ({ ...t, [cur.key]: v }))}
          max={cur.max}
          catalog={catalog}
          suggestions={suggestions}
          blocked={blocked}
        />
      </div>

      <footer className="onb-actions">
        {error && <p className="kw-note" role="alert">{error}</p>}
        {handle && (
          <p className="muted onb-social">
            Seu perfil <strong>@{handle}</strong> é público: quem te seguir vê o que você curte, fixa e abre, e seus temas (nunca o que evitar). Dá para mudar o @ ou deixar privado no Perfil.
          </p>
        )}
        {needMore && <p className="muted" role="status">Escolha pelo menos {LIMITS.onboardingMin} temas ({tags.topics.length}/{LIMITS.onboardingMin}) ou toque em Pular.</p>}
        <div>
          {step > 0 && <button type="button" className="btn" onClick={() => setStep(step - 1)}>Voltar</button>}
          <button type="button" className="btn primary" onClick={next} disabled={needMore || busy}>
            {busy ? "Salvando…" : last ? "Concluir" : "Continuar"}
          </button>
        </div>
      </footer>
    </main>
  );
}
