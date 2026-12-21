"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CATEGORIES, type Kind } from "@digall/core";
import { requireUser, supabase } from "@/lib/supabase";
import { KIND } from "@/components/icons";

type TrendingTopic = { slug: string; label_pt: string; area: string; trending_at: string | null };
type DevelopingStory = { id: number; title: string; n_sources: number; last_seen: string; rep_item_id: number | null; topic?: string | null };

export default function Explorar() {
  const [topics, setTopics] = useState<TrendingTopic[]>([]);
  const [stories, setStories] = useState<DevelopingStory[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    requireUser().then(async (uid) => {
      if (!uid) {
        setLoading(false);
        return;
      }
      const since = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
      const [topicsResult, storiesResult] = await Promise.all([
        supabase.from("keywords").select("slug, label_pt, area, trending_at").eq("source", "auto").order("trending_at", { ascending: false }).limit(30),
        supabase.from("stories").select("id, title, n_sources, last_seen, rep_item_id").gte("last_seen", since).gte("n_sources", 2).order("last_seen", { ascending: false }).limit(12),
      ]);
      const result = (storiesResult.data as DevelopingStory[] | null) ?? [];
      const representativeIds = result.map((story) => story.rep_item_id).filter((id): id is number => id !== null);
      const { data: representatives } = representativeIds.length
        ? await supabase.from("items").select("id, topic").in("id", representativeIds)
        : { data: [] };
      const topicsByItem = new Map((representatives ?? []).map((item) => [item.id, item.topic]));
      setTopics((topicsResult.data as TrendingTopic[] | null) ?? []);
      setStories(result.map((story) => ({ ...story, topic: story.rep_item_id ? topicsByItem.get(story.rep_item_id) ?? null : null })));
      setLoading(false);
    }).catch(() => setLoading(false));
  }, []);

  function openTopic(topic: TrendingTopic) {
    localStorage.setItem("digall.tab", "for-you");
    localStorage.setItem("digall.explore-topic", topic.label_pt);
  }

  function openCategory(kind: Kind) {
    localStorage.setItem("digall.tab", kind);
  }

  return (
    <main className="page explore-page">
      <header className="page-top">
        <div>
          <p className="eyebrow">Encontre seu próximo assunto</p>
          <h1>Explorar</h1>
        </div>
        <Link href="/algoritmo" className="btn small">Seu algoritmo</Link>
      </header>
      <p className="lede">Uma porta para outros temas, fontes e formatos — sem mexer no que você já ensinou ao seu feed.</p>

      <section className="group explore-topics">
        <h2>Em alta nas fontes</h2>
        <p className="hint">Temas extraídos dos itens recentes do digAll. A lista só aparece quando há dados reais.</p>
        {loading ? (
          <p className="hint">Buscando temas…</p>
        ) : topics.length ? (
          <div className="explore-topic-grid">
            {topics.map((topic) => (
              <Link
                key={topic.slug}
                href="/"
                className="explore-topic"
                onClick={() => openTopic(topic)}
                aria-label={`Explorar ${topic.label_pt}`}
              >
                <span>{topic.area}</span>
                <strong>{topic.label_pt}</strong>
                <small>Ver no feed →</small>
              </Link>
            ))}
          </div>
        ) : (
          <p className="explore-empty">Ainda não há temas recentes para mostrar. Quando as fontes trouxerem novidades, elas aparecem aqui.</p>
        )}
      </section>

      <section className="group explore-stories">
        <h2>Histórias em andamento</h2>
        <p className="hint">Cobertura de várias fontes nas últimas 48 horas.</p>
        {loading ? (
          <p className="hint">Buscando histórias…</p>
        ) : stories.length ? (
          <div className="explore-story-list">
            {stories.map((story) => (
              <Link
                key={story.id}
                href="/"
                className="explore-story"
                onClick={() => openTopic({ slug: String(story.id), label_pt: story.topic || story.title, area: "Histórias", trending_at: story.last_seen })}
              >
                <span className="explore-story-sources"><i className="live-dot" aria-hidden="true" />{story.n_sources} fontes</span>
                <strong>{story.title}</strong>
                <small>Ver no feed →</small>
              </Link>
            ))}
          </div>
        ) : (
          <p className="explore-empty">Nenhuma história com várias fontes nas últimas 48 horas.</p>
        )}
      </section>

      <section className="group explore-categories">
        <h2>Por formato</h2>
        <div className="explore-category-grid">
          {CATEGORIES.map((kind) => {
            const { Icon, tab } = KIND[kind];
            return (
              <Link key={kind} href="/" className={`explore-category cat-${kind}`} onClick={() => openCategory(kind)}>
                <Icon size={26} />
                <span><strong>{tab}</strong><small>Abrir feed</small></span>
                <b aria-hidden="true">↗</b>
              </Link>
            );
          })}
        </div>
      </section>
    </main>
  );
}
