"use client";
import { useEffect, useMemo, useState } from "react";
import { CATEGORIES, requireUser, spotifyStatus, supabase, type Kind } from "@/lib/supabase";
import { disablePush, enablePush, pushStatus, type PushStatus } from "@/lib/push";
import { KIND } from "@/components/icons";
import KeywordPicker, { type Blocked } from "@/components/KeywordPicker";
import { LIMITS, loadCatalog, likedTexts, norm, suggest, addValue, type Catalog } from "@/lib/keywords";

type Tags = { topics: string[]; about: string[]; avoid: string[]; notes: string[] };
type Legacy = { about: string; avoid: string; notes: string };
const FIELDS = ["topics", "about", "avoid", "notes"] as const;

const PUSH_TEXT: Record<PushStatus, string> = {
  unsupported: "Este navegador não suporta notificações.",
  unconfigured: "Notificações ainda não configuradas no servidor (falta a chave VAPID).",
  "ios-install": "No iPhone, adicione o digAll à tela inicial (Compartilhar → Adicionar à Tela de Início) e abra por lá para ativar.",
  denied: "As notificações estão bloqueadas nas configurações do navegador.",
  off: "Receba um aviso quando o digest do dia estiver pronto (por volta das 6h).",
  on: "Ativadas neste aparelho. Você recebe um aviso quando o digest do dia ficar pronto.",
};

const SPOTIFY_RESULT: Record<string, string> = {
  ok: "Spotify conectado.",
  denied: "Você não autorizou o acesso no Spotify. Tudo bem: as músicas continuam, só sem usar o seu gosto.",
  unconfigured: "A conexão com o Spotify ainda não foi configurada no servidor (faltam SPOTIFY_CLIENT_ID e SPOTIFY_CLIENT_SECRET).",
  invalid: "A conexão expirou ou veio de outra aba. Tente conectar de novo.",
  error: "Não deu para concluir a conexão com o Spotify. Tente de novo.",
};

export default function Perfil() {
  const [uid, setUid] = useState<string | null>(null);
  const [account, setAccount] = useState<{ name: string; email: string; avatar: string | null } | null>(null);
  const [categories, setCategories] = useState<Kind[]>(CATEGORIES);
  const [tags, setTags] = useState<Tags>({ topics: [], about: [], avoid: [], notes: [] });
  const [legacy, setLegacy] = useState<Legacy>({ about: "", avoid: "", notes: "" });
  const [migrated, setMigrated] = useState(false);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [catalogError, setCatalogError] = useState(false);
  const [liked, setLiked] = useState<string[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [push, setPush] = useState<PushStatus | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [musicPerDay, setMusicPerDay] = useState(2);
  const [spotify, setSpotify] = useState<{ connected: boolean; name: string | null } | null>(null);
  const [spotifyMsg, setSpotifyMsg] = useState<string | null>(null);

  useEffect(() => {
    loadCatalog().then(setCatalog).catch(() => setCatalogError(true));
    spotifyStatus().then(setSpotify).catch(() => setSpotify({ connected: false, name: null }));
    const back = new URLSearchParams(window.location.search).get("spotify");
    if (back) {
      setSpotifyMsg(SPOTIFY_RESULT[back] ?? null);
      window.history.replaceState(null, "", "/perfil");
    }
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
      likedTexts(id).then(setLiked).catch(() => {});
      const { data: row } = await supabase
        .from("profiles")
        .select("about, avoid, notes, topics, categories, about_tags, avoid_tags, notes_tags, music_per_day")
        .eq("id", id)
        .single();
      if (row) {
        setCategories(CATEGORIES.filter((c) => (row.categories ?? CATEGORIES).includes(c)));
        setMusicPerDay(row.music_per_day ?? 2);
        setTags({ topics: row.topics ?? [], about: row.about_tags ?? [], avoid: row.avoid_tags ?? [], notes: row.notes_tags ?? [] });
        setLegacy({ about: row.about ?? "", avoid: row.avoid ?? "", notes: row.notes ?? "" });
      }
      setLoaded(true);
    });
    pushStatus().then(setPush).catch(() => setPush("unsupported"));
  }, []);

  // Migração: texto livre antigo vira chips pré-selecionados, para a pessoa conferir e salvar.
  useEffect(() => {
    if (!catalog || !loaded || migrated) return;
    setMigrated(true);
    setTags((t) => {
      const next = { ...t };
      let changed = false;
      for (const f of ["about", "avoid", "notes"] as const) {
        if (t[f].length || !legacy[f].trim()) continue;
        const found = suggest(catalog, { chosen: [], legacy: legacy[f], exclude: new Set(), limit: LIMITS[f] });
        for (const k of found) next[f] = addValue(next[f], k.en, LIMITS[f]);
        changed ||= found.length > 0;
      }
      return changed ? next : t;
    });
  }, [catalog, loaded, migrated, legacy]);

  const set = (f: (typeof FIELDS)[number]) => (v: string[]) => setTags((t) => ({ ...t, [f]: v }));
  const wanted = useMemo(() => [...tags.topics, ...tags.about, ...tags.notes], [tags]);
  const blockedWanted: Blocked = useMemo(() => new Map(tags.avoid.map((v) => [norm(v), "“Não quero ver”"])), [tags.avoid]);
  const blockedAvoid: Blocked = useMemo(() => new Map(wanted.map((v) => [norm(v), "seus interesses"])), [wanted]);
  const sugg = (f: (typeof FIELDS)[number]) =>
    catalog
      ? suggest(catalog, { chosen: f === "avoid" ? tags.avoid : wanted, legacy: f === "topics" ? "" : legacy[f], liked: f === "avoid" ? [] : liked, exclude: new Set(tags[f].map(norm)) })
      : [];
  const hasLegacy = !!(legacy.about.trim() || legacy.avoid.trim() || legacy.notes.trim());

  function toggleCategory(c: Kind) {
    const has = categories.includes(c);
    if (has && categories.length === 1) return; // pelo menos uma categoria
    setCategories(has ? categories.filter((x) => x !== c) : CATEGORIES.filter((x) => x === c || categories.includes(x)));
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!uid) return;
    setStatus("Salvando…");
    // o texto livre antigo foi convertido em palavras-chave: limpa os campos antigos junto
    const { error } = await supabase.from("profiles").update({
      categories,
      music_per_day: musicPerDay,
      topics: tags.topics,
      about_tags: tags.about,
      avoid_tags: tags.avoid,
      notes_tags: tags.notes,
      about: "", avoid: "", notes: "",
    }).eq("id", uid);
    if (!error) setLegacy({ about: "", avoid: "", notes: "" });
    setStatus(error ? `Erro: ${error.message}` : "Salvo! O modelo usa o novo perfil a partir do próximo digest.");
  }

  async function disconnectSpotify() {
    const r = await fetch("/api/spotify/disconnect", { method: "POST" });
    if (r.ok) {
      setSpotify({ connected: false, name: null });
      setSpotifyMsg("Spotify desconectado. Para revogar o acesso também no Spotify, use spotify.com/account/apps.");
    } else setSpotifyMsg("Não deu para desconectar agora. Tente de novo.");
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
              const on = categories.includes(c);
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
          <legend>Música</legend>
          <p className="hint">Quantas músicas entram no seu digest por dia. Elas vêm depois dos itens das categorias e não têm aba própria. Gostei e passo ensinam o seu gosto musical.</p>
          <div className="filters" role="group" aria-label="Músicas por dia">
            {[0, 1, 2, 3].map((n) => (
              <button type="button" key={n} aria-pressed={musicPerDay === n} aria-label={n === 0 ? "Sem músicas" : `${n} por dia`} className="cat-music" onClick={() => setMusicPerDay(n)}>
                {n === 0 ? "Desligado" : n}
              </button>
            ))}
          </div>
          <p className="hint">
            {spotify?.connected
              ? `Conectado ao Spotify${spotify.name ? ` como ${spotify.name}` : ""}. As sugestões partem dos seus artistas mais ouvidos e cada gostei numa música vai para a playlist privada “digAll” na sua conta.`
              : "Conecte o Spotify para as sugestões partirem dos seus artistas mais ouvidos e para guardar o que você curtir numa playlist “digAll”. Sem conectar, as músicas funcionam do mesmo jeito e aprendem só com os seus gostei e passo."}
          </p>
          {spotify && (spotify.connected ? (
            <button type="button" className="btn" onClick={disconnectSpotify}>Desconectar o Spotify</button>
          ) : (
            <a className="btn primary" href="/api/spotify/login">Conectar o Spotify</a>
          ))}
          <p className="hint">Para ouvir a música inteira, esteja logado no Spotify Premium neste navegador. Sem isso, o player toca um trecho de 30 s.</p>
          {spotifyMsg && <p className="muted" role="status">{spotifyMsg}</p>}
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

        {catalogError && <p className="hint">Não foi possível carregar o catálogo de palavras-chave. Você ainda pode criar as suas digitando.</p>}
        {hasLegacy && (
          <details className="legacy">
            <summary>Convertemos o texto que você tinha escrito</summary>
            <p className="hint">Os termos reconhecidos já vieram selecionados abaixo. Confira, ajuste e salve: ao salvar, o texto antigo é substituído.</p>
            {(["about", "avoid", "notes"] as const).filter((f) => legacy[f].trim()).map((f) => (
              <blockquote key={f}><strong>{{ about: "Sobre você", avoid: "Não quero ver", notes: "Notas" }[f]}:</strong> {legacy[f]}</blockquote>
            ))}
          </details>
        )}

        <KeywordPicker
          title="Quem é você e o que quer aprender"
          hint="Área, trabalho, projetos, curiosidades e o tipo de conteúdo que te prende. Isso guia as recomendações desde o primeiro dia."
          value={tags.about} onChange={set("about")} max={LIMITS.about} catalog={catalog}
          suggestions={sugg("about")} blocked={blockedWanted}
        />
        <KeywordPicker
          title="Temas-semente para pesquisar todo dia"
          hint="Viram buscas diárias no arXiv, ao lado das palavras-chave tiradas do que você curtir."
          value={tags.topics} onChange={set("topics")} max={LIMITS.topics} catalog={catalog}
          suggestions={sugg("topics")} blocked={blockedWanted}
        />
        <KeywordPicker
          title="O que NÃO quer ver"
          hint="Vira um vetor negativo que empurra esses assuntos para baixo."
          tone="avoid" value={tags.avoid} onChange={set("avoid")} max={LIMITS.avoid} catalog={catalog}
          suggestions={sugg("avoid")} blocked={blockedAvoid} placeholder="Buscar: fofoca de celebridades, futebol, cripto…"
        />
        <KeywordPicker
          title="Bagagem: no que você atua ou estuda"
          hint="Áreas da sua formação, trabalho ou hobbies. Ajuda o modelo a calibrar a profundidade do que mostra."
          value={tags.notes} onChange={set("notes")} max={LIMITS.notes} catalog={catalog}
          suggestions={sugg("notes")} blocked={blockedWanted}
        />

        <div className="form-actions">
          <button className="btn primary" type="submit">Salvar perfil</button>
          {status && <span className="muted" role="status">{status}</span>}
        </div>
      </form>
    </main>
  );
}
