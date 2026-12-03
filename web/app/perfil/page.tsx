"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";

type Profile = { about: string; avoid: string; notes: string; topics: string[]; items_per_day: number };

export default function Perfil() {
  const [uid, setUid] = useState<string | null>(null);
  const [p, setP] = useState<Profile>({ about: "", avoid: "", notes: "", topics: [], items_per_day: 15 });
  const [topics, setTopics] = useState("");
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      const id = data.session?.user.id;
      if (!id) return void (window.location.href = "/login");
      setUid(id);
      const { data: row } = await supabase.from("profiles").select("about, avoid, notes, topics, items_per_day").eq("id", id).single();
      if (row) {
        setP({ ...row, about: row.about ?? "", avoid: row.avoid ?? "", notes: row.notes ?? "", topics: row.topics ?? [] });
        setTopics((row.topics ?? []).join(", "));
      }
    });
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!uid) return;
    setStatus("Salvando…");
    const { error } = await supabase.from("profiles").update({
      about: p.about,
      avoid: p.avoid,
      notes: p.notes,
      items_per_day: Math.min(40, Math.max(5, p.items_per_day)),
      topics: topics.split(",").map((t) => t.trim()).filter(Boolean),
    }).eq("id", uid);
    setStatus(error ? `Erro: ${error.message}` : "Salvo! O modelo usa o novo perfil a partir do próximo digest.");
  }

  const field = (k: keyof Profile) => ({
    value: p[k] as string,
    onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => setP({ ...p, [k]: e.target.value }),
  });

  return (
    <main>
      <header className="topbar"><Link href="/" className="wordmark">dig<b>All</b></Link><nav className="nav"><Link href="/">Voltar ao feed</Link></nav></header>
      <h1>Seu perfil</h1>
      <p className="lede">Isso vira um vetor de essência que guia as recomendações desde o primeiro dia. O seu feedback refina tudo depois.</p>
      <form onSubmit={save}>
        <label htmlFor="about" style={{ marginTop: 0 }}>Quem é você e o que quer aprender?
          <small>Área, trabalho, projetos, curiosidades, valores, o tipo de conteúdo que te prende. Quanto mais concreto, melhor.</small>
        </label>
        <textarea id="about" {...field("about")} placeholder="Ex.: Sou engenheiro de software, curioso por ML aplicado a recomendação, neurociência e economia comportamental. Gosto de papers com intuição clara e vídeos que explicam matemática visualmente…" />

        <label>O que você NÃO quer ver?<small>Vira um vetor negativo que empurra esses assuntos para baixo.</small></label>
        <textarea {...field("avoid")} placeholder="Ex.: fofoca de celebridades, cripto especulativo, futebol…" />

        <label>Temas-semente para pesquisar todo dia<small>Separados por vírgula. Viram buscas diárias no arXiv, ao lado das palavras-chave tiradas do que você curtir.</small></label>
        <input value={topics} onChange={(e) => setTopics(e.target.value)} placeholder="recommender systems, contextual bandits, neurociência" />

        <label>Notas, CV, textos seus (opcional)<small>Cole trechos do seu CV, Obsidian/Notion, posts que escreveu. Fica só no seu perfil (RLS).</small></label>
        <textarea {...field("notes")} style={{ minHeight: 200 }} />

        <label>Itens por dia</label>
        <input type="number" min={5} max={40} value={p.items_per_day} onChange={(e) => setP({ ...p, items_per_day: Number(e.target.value) })} />

        <div className="form-actions"><button className="primary" type="submit">Salvar perfil</button>{status && <span className="muted" role="status">{status}</span>}</div>
      </form>
    </main>
  );
}
