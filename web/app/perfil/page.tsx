"use client";
import { useEffect, useState } from "react";
import { CATEGORIES, requireUser, supabase, type Kind } from "@/lib/supabase";
import { disablePush, enablePush, pushStatus, type PushStatus } from "@/lib/push";
import { KIND } from "@/components/icons";

type Profile = { about: string; avoid: string; notes: string; topics: string[]; categories: Kind[] };

const PUSH_TEXT: Record<PushStatus, string> = {
  unsupported: "Este navegador não suporta notificações.",
  unconfigured: "Notificações ainda não configuradas no servidor (falta a chave VAPID).",
  "ios-install": "No iPhone, adicione o digAll à tela inicial (Compartilhar → Adicionar à Tela de Início) e abra por lá para ativar.",
  denied: "As notificações estão bloqueadas nas configurações do navegador.",
  off: "Receba um aviso quando o digest do dia estiver pronto (por volta das 6h).",
  on: "Ativadas neste aparelho. Você recebe um aviso quando o digest do dia ficar pronto.",
};

export default function Perfil() {
  const [uid, setUid] = useState<string | null>(null);
  const [account, setAccount] = useState<{ name: string; email: string; avatar: string | null } | null>(null);
  const [p, setP] = useState<Profile>({ about: "", avoid: "", notes: "", topics: [], categories: CATEGORIES });
  const [topics, setTopics] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [push, setPush] = useState<PushStatus | null>(null);
  const [pushBusy, setPushBusy] = useState(false);

  useEffect(() => {
    requireUser().then(async (id) => {
      if (!id) return;
      setUid(id);
      supabase.auth.getUser().then(({ data }) => {
        const u = data.user;
        if (!u) return;
        const m = u.user_metadata ?? {};
        const email = u.email ?? "";
        setAccount({ name: m.full_name || m.name || email.split("@")[0], email, avatar: m.avatar_url || m.picture || null });
      });
      const { data: row } = await supabase.from("profiles").select("about, avoid, notes, topics, categories").eq("id", id).single();
      if (row) {
        setP({
          about: row.about ?? "", avoid: row.avoid ?? "", notes: row.notes ?? "", topics: row.topics ?? [],
          categories: CATEGORIES.filter((c) => (row.categories ?? CATEGORIES).includes(c)),
        });
        setTopics((row.topics ?? []).join(", "));
      }
    });
    pushStatus().then(setPush).catch(() => setPush("unsupported"));
  }, []);

  function toggleCategory(c: Kind) {
    const has = p.categories.includes(c);
    if (has && p.categories.length === 1) return; // pelo menos uma categoria
    setP({ ...p, categories: has ? p.categories.filter((x) => x !== c) : CATEGORIES.filter((x) => x === c || p.categories.includes(x)) });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!uid) return;
    setStatus("Salvando…");
    const { error } = await supabase.from("profiles").update({
      about: p.about,
      avoid: p.avoid,
      notes: p.notes,
      categories: p.categories,
      topics: topics.split(",").map((t) => t.trim()).filter(Boolean),
    }).eq("id", uid);
    setStatus(error ? `Erro: ${error.message}` : "Salvo! O modelo usa o novo perfil a partir do próximo digest.");
  }

  async function togglePush() {
    if (!uid || !push) return;
    setPushBusy(true);
    try {
      setPush(push === "on" ? await disablePush() : await enablePush(uid));
    } catch (err) {
      setStatus(`Erro ao ativar notificações: ${(err as Error).message}`);
    } finally {
      setPushBusy(false);
    }
  }

  const field = (k: "about" | "avoid" | "notes") => ({
    value: p[k],
    onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => setP({ ...p, [k]: e.target.value }),
  });

  return (
    <main className="page">
      <header className="page-top">
        <h1>Seu perfil</h1>
        <button className="btn small" onClick={() => supabase.auth.signOut().then(() => (window.location.href = "/login"))}>Sair</button>
      </header>
      {account && (
        <div className="account">
          {account.avatar
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={account.avatar} alt="" referrerPolicy="no-referrer" />
            : <div className="avatar" aria-hidden="true">{account.name.slice(0, 1).toUpperCase()}</div>}
          <div><strong>{account.name}</strong><span>{account.email}</span></div>
        </div>
      )}
      <p className="lede">O que você escreve aqui guia as recomendações desde o primeiro dia. Depois, cada gostei e passo refina o resto.</p>

      <form onSubmit={save}>
        <fieldset className="group">
          <legend>Categorias</legend>
          <p className="hint">Desligue o que não quer ver: a categoria some das abas e do digest diário.</p>
          <div className="toggles">
            {CATEGORIES.map((c) => {
              const on = p.categories.includes(c);
              const { Icon, tab } = KIND[c];
              return (
                <button type="button" key={c} className={`toggle cat-${c} ${on ? "on" : ""}`} aria-pressed={on} onClick={() => toggleCategory(c)}>
                  <span>{tab}</span><Icon size={22} />
                </button>
              );
            })}
          </div>
        </fieldset>

        <fieldset className="group">
          <legend>Notificação diária</legend>
          <p className="hint">{push ? PUSH_TEXT[push] : "Verificando…"}</p>
          {(push === "off" || push === "on") && (
            <button type="button" className={`btn ${push === "on" ? "" : "primary"}`} onClick={togglePush} disabled={pushBusy}>
              {pushBusy ? "Aguarde…" : push === "on" ? "Desativar neste aparelho" : "Ativar notificações"}
            </button>
          )}
        </fieldset>

        <label htmlFor="about">Quem é você e o que quer aprender?
          <small>Área, trabalho, projetos, curiosidades, valores, o tipo de conteúdo que te prende. Quanto mais concreto, melhor.</small>
        </label>
        <textarea id="about" {...field("about")} placeholder="Ex.: Sou engenheira de software, curiosa por ML aplicado a recomendação, neurociência e filosofia estoica. Gosto de papers com intuição clara e vídeos que explicam matemática visualmente…" />

        <label htmlFor="avoid">O que você NÃO quer ver?<small>Vira um vetor negativo que empurra esses assuntos para baixo.</small></label>
        <textarea id="avoid" {...field("avoid")} placeholder="Ex.: fofoca de celebridades, cripto especulativo, futebol…" />

        <label htmlFor="topics">Temas-semente para pesquisar todo dia<small>Separados por vírgula. Viram buscas diárias no arXiv, ao lado das palavras-chave tiradas do que você curtir.</small></label>
        <input id="topics" value={topics} onChange={(e) => setTopics(e.target.value)} placeholder="recommender systems, contextual bandits, neurociência" />

        <label htmlFor="notes">Notas, CV, textos seus (opcional)<small>Cole trechos do seu CV, Obsidian/Notion, posts que escreveu. Fica só no seu perfil (RLS).</small></label>
        <textarea id="notes" {...field("notes")} style={{ minHeight: 200 }} />

        <div className="form-actions">
          <button className="btn primary" type="submit">Salvar perfil</button>
          {status && <span className="muted" role="status">{status}</span>}
        </div>
      </form>
    </main>
  );
}
