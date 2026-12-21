"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { requireUser, supabase } from "@/lib/supabase";

type Arm = { arm: string; mean: number; variance?: number; alpha: number; beta: number };
type ModelSnapshot = {
  version: string;
  trained_at: string;
  metrics: Record<string, number | null>;
  features: string[];
  top_features: { name: string; importance: number }[];
};
type AlgorithmSnapshot = {
  interests: { label: string | null; weight: number; horizon: "long" | "short"; slot: number }[];
  arms: { top: Arm[]; uncertain: Arm[] };
  exploration_rate: number;
  model: ModelSnapshot | null;
  counts: { ratings: number; impressions: number; likes_by_category: Record<string, number> };
  streak_days: number;
};

function armLabel(value: string) {
  const [kind, ...rest] = value.split(":");
  const label = rest.join(":") || value;
  const prefix = kind === "topic" ? "Tema" : kind === "area" ? "Área" : kind === "source" ? "Fonte" : kind;
  return `${prefix}: ${label}`;
}

function metric(value: number | null | undefined) {
  return value === null || value === undefined ? "—" : value.toFixed(3);
}

export default function AlgorithmPage() {
  const [snapshot, setSnapshot] = useState<AlgorithmSnapshot | null>(null);
  const [error, setError] = useState(false);
  const maxInterestWeight = Math.max(0.01, ...(snapshot?.interests.map((interest) => interest.weight) ?? []));

  useEffect(() => {
    let active = true;
    requireUser().then(async (uid) => {
      if (!uid) return;
      const { data, error: queryError } = await supabase.rpc("my_algorithm");
      if (!active) return;
      if (queryError || !data) setError(true);
      else setSnapshot(data as unknown as AlgorithmSnapshot);
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="page">
      <header className="page-top">
        <div>
          <p>Seu perfil</p>
          <h1>Algoritmo</h1>
        </div>
        <Link href="/perfil" className="btn small">Voltar</Link>
      </header>
      <p className="lede">Uma visão transparente do que orienta suas recomendações.</p>

      {error ? (
        <p className="hint" role="alert">Não foi possível carregar seus dados agora.</p>
      ) : !snapshot ? (
        <p className="hint">Carregando seu algoritmo…</p>
      ) : (
        <>
          <fieldset className="group">
            <legend>Como funciona</legend>
            <ol className="algo-stages">
              <li><strong>Recuperação</strong><span>O banco busca itens recentes e relevantes para seus temas, histórias e fontes.</span></li>
              <li><strong>Pontuação</strong><span>O LightGBM estima a chance de cada item gerar uma reação positiva.</span></li>
              <li><strong>Reordenação</strong><span>Thompson explora opções incertas; MMR equilibra relevância e diversidade.</span></li>
            </ol>
          </fieldset>

          <fieldset className="group">
            <legend>Seus interesses</legend>
            {snapshot.interests.length ? (
              <ul className="algo-list">
                {snapshot.interests.map((interest, index) => (
                  <li key={`${interest.horizon}-${interest.slot}-${index}`}>
                    <div className="algo-interest">
                      <div className="algo-interest-head">
                        <span>{interest.label || "Tema sem rótulo"} <small>{interest.horizon === "short" ? "curto prazo" : "longo prazo"}</small></span>
                        <strong>{interest.weight.toFixed(2)}</strong>
                      </div>
                      <div className="algo-bar" aria-label={`Peso ${interest.weight.toFixed(2)}`}>
                        <span style={{ width: `${Math.min(100, Math.max(0, (interest.weight / maxInterestWeight) * 100))}%` }} />
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            ) : <p className="hint">Suas avaliações vão formar seus interesses.</p>}
          </fieldset>

          <fieldset className="group">
            <legend>Exploração e confiança</legend>
            <p><strong>{Math.round(snapshot.exploration_rate * 100)}%</strong> de exploração nas últimas impressões.</p>
            <p className="hint">O perfil usa {snapshot.counts.ratings} avaliações e {snapshot.counts.impressions} impressões; sequência atual: {snapshot.streak_days} dias.</p>
            <h2 className="algo-subtitle">Temas mais fortes</h2>
            {snapshot.arms.top.length ? (
              <ul className="algo-list">
                {snapshot.arms.top.map((arm) => (
                  <li key={arm.arm}><span>{armLabel(arm.arm)}</span><strong>{Math.round(arm.mean * 100)}%</strong></li>
                ))}
              </ul>
            ) : <p className="hint">Ainda não há sinais suficientes.</p>}
            <h2 className="algo-subtitle">Mais incertos</h2>
            {snapshot.arms.uncertain.length ? (
              <ul className="algo-list">
                {snapshot.arms.uncertain.map((arm) => (
                  <li key={arm.arm}><span>{armLabel(arm.arm)}</span><strong>±{Math.sqrt(arm.variance ?? 0).toFixed(2)}</strong></li>
                ))}
              </ul>
            ) : <p className="hint">A incerteza aparece conforme você avalia itens.</p>}
          </fieldset>

          <fieldset className="group">
            <legend>Modelo ativo</legend>
            <p><strong>{snapshot.model?.version ?? "Baseline linear"}</strong></p>
            {snapshot.model ? (
              <>
                <p className="hint">
                  AUC: {metric(snapshot.model.metrics.auc_lgbm)} · log loss: {metric(snapshot.model.metrics.logloss_lgbm)} · NDCG@8: {metric(snapshot.model.metrics.ndcg_at_8_lgbm)}
                </p>
                <p className="hint">{snapshot.model.features.length} características · treinado em {new Date(snapshot.model.trained_at).toLocaleDateString("pt-BR")}</p>
                {snapshot.model.top_features.length > 0 && (
                  <ul className="algo-list">
                    {snapshot.model.top_features.slice(0, 5).map((feature) => (
                      <li key={feature.name}><span>{feature.name}</span><strong>{feature.importance.toFixed(1)}</strong></li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <p className="hint">O modelo personalizado será ativado quando superar a linha de base com dados suficientes.</p>
            )}
          </fieldset>
        </>
      )}
    </main>
  );
}
