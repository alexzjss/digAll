import type { SupabaseClient } from "@supabase/supabase-js";

export type Keyword = { slug: string; en: string; pt: string; area: string; aliases: string[]; auto: boolean };
export const ONBOARDED_KEY = "digall.onboarded";
export const ACTIVE_TOPIC_KEY = "digall.active-topic";
export const TRENDING_AREA = "Em alta";

/** Limites do seletor (as buscas diárias no arXiv são limitadas, por isso o teto nos temas-semente). */
export const LIMITS = { topics: 20, about: 30, avoid: 30, notes: 30, onboardingMin: 3 };

export const norm = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9+#/ ]+/g, " ").replace(/\s+/g, " ").trim();

export type Catalog = {
  all: Keyword[];
  areas: string[];
  byValue: Map<string, Keyword>;
  haystack: Map<string, string[]>;
};

const cachedCatalogs = new WeakMap<SupabaseClient, Promise<Catalog>>();

export async function loadCatalog(client: SupabaseClient): Promise<Catalog> {
  const cached = cachedCatalogs.get(client);
  if (cached) return cached;

  const loading = (async () => {
    const { data, error } = await client.from("keywords").select("slug, label_en, label_pt, area, aliases, source").order("area").order("label_pt");
    if (error) throw error;
    const all: Keyword[] = (data ?? []).map((r) => ({
      slug: r.slug, en: r.label_en, pt: r.label_pt, area: r.area, aliases: r.aliases ?? [], auto: r.source === "auto",
    }));
    const byValue = new Map(all.map((k) => [norm(k.en), k]));
    const haystack = new Map(all.map((k) => [k.slug, [k.en, k.pt, ...k.aliases].map(norm)]));
    const areas = [...new Set(all.filter((k) => !k.auto).map((k) => k.area))];
    if (all.some((k) => k.auto)) areas.unshift(TRENDING_AREA);
    return { all, areas, byValue, haystack };
  })();

  cachedCatalogs.set(client, loading);
  try {
    return await loading;
  } catch (error) {
    cachedCatalogs.delete(client);
    throw error;
  }
}

/** O valor que vai para o banco: rótulo em inglês (serve de busca no arXiv e de texto para o embedding). */
export const valueOf = (k: Keyword) => k.en;
/** Como o chip aparece para a pessoa. */
export function labelOf(cat: Catalog | null, value: string) {
  const k = cat?.byValue.get(norm(value));
  return k ? k.pt : value;
}

export function keywordFilterTerms(cat: Catalog | null, value: string): string[] {
  const keyword =
    cat?.byValue.get(norm(value)) ?? cat?.all.find((candidate) => norm(candidate.pt) === norm(value));
  return [value, ...(keyword ? [keyword.en, keyword.pt, ...keyword.aliases] : [])]
    .map(norm)
    .filter((term) => term.length >= 3);
}

export function matchesKeyword(cat: Catalog | null, value: string | null, text: string): boolean {
  if (!value) return true;
  const normalized = ` ${norm(text)} `;
  return keywordFilterTerms(cat, value).some((term) => normalized.includes(` ${term}`));
}
export function inArea(cat: Catalog, area: string) {
  return cat.all.filter((k) => (area === TRENDING_AREA ? k.auto : !k.auto && k.area === area));
}

/** Busca: começa com > palavra começa com > contém. Todas as palavras digitadas precisam casar. */
export function search(cat: Catalog, query: string, exclude: Set<string>, limit = 8): Keyword[] {
  const words = norm(query).split(" ").filter(Boolean);
  if (!words.length) return [];
  const scored: [number, Keyword][] = [];
  for (const k of cat.all) {
    if (exclude.has(norm(k.en))) continue;
    const terms = cat.haystack.get(k.slug) ?? [];
    let best = Infinity;
    for (const t of terms) {
      if (!words.every((w) => t.includes(w))) continue;
      const q = words.join(" ");
      const score = t === q ? 0 : t.startsWith(q) ? 1 : t.split(" ").some((p) => p.startsWith(words[0])) ? 2 : 3;
      best = Math.min(best, score);
    }
    if (best < Infinity) scored.push([best * 2 + (k.auto ? 1 : 0), k]);
  }
  return scored.sort((a, b) => a[0] - b[0] || a[1].pt.length - b[1].pt.length).slice(0, limit).map(([, k]) => k);
}

/** Palavras-chave do catálogo que aparecem num texto (curtidos ou o texto antigo do perfil). */
function matchesIn(cat: Catalog, text: string): Keyword[] {
  const t = ` ${norm(text)} `;
  return cat.all.filter((k) => (cat.haystack.get(k.slug) ?? []).some((term) => term.length >= 3 && t.includes(` ${term} `)));
}

/** Itens curtidos, usados para sugerir palavras-chave. */
export async function likedTexts(client: SupabaseClient, userId: string, limit = 120): Promise<string[]> {
  const { data } = await client.from("liked_view").select("title, summary").eq("user_id", userId).order("liked_at", { ascending: false }).limit(limit);
  return (data ?? []).map((r) => `${r.title}. ${r.summary ?? ""}`);
}

/**
 * Sugestões, da mais forte para a mais fraca:
 *  1. termos do texto antigo do perfil (migração dos campos de texto livre);
 *  2. termos mais frequentes nos itens que a pessoa curtiu;
 *  3. vizinhos de área dos temas já escolhidos.
 */
export function suggest(cat: Catalog, opts: { chosen: string[]; legacy?: string; liked?: string[]; exclude: Set<string>; limit?: number }): Keyword[] {
  const { chosen, legacy = "", liked = [], exclude, limit = 10 } = opts;
  const out = new Map<string, Keyword>();
  const add = (k: Keyword) => !exclude.has(norm(k.en)) && !out.has(k.slug) && out.set(k.slug, k);

  matchesIn(cat, legacy).forEach(add);

  const freq = new Map<string, number>();
  for (const text of liked) for (const k of matchesIn(cat, text)) freq.set(k.slug, (freq.get(k.slug) ?? 0) + 1);
  [...freq.entries()].sort((a, b) => b[1] - a[1]).forEach(([slug]) => add(cat.all.find((k) => k.slug === slug)!));

  const areas = new Map<string, number>();
  for (const v of chosen) {
    const k = cat.byValue.get(norm(v));
    if (k && !k.auto) areas.set(k.area, (areas.get(k.area) ?? 0) + 1);
  }
  for (const [area] of [...areas.entries()].sort((a, b) => b[1] - a[1])) inArea(cat, area).forEach(add);

  return [...out.values()].slice(0, limit);
}

/** Junta valores sem repetir (ignora acento/caixa) e respeita o teto. */
export function addValue(list: string[], value: string, max: number): string[] {
  const v = value.trim().replace(/\s+/g, " ");
  if (!v || list.length >= max || list.some((x) => norm(x) === norm(v))) return list;
  return [...list, v];
}
