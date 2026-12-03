"use client";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { addValue, inArea, labelOf, norm, search, type Catalog, type Keyword } from "@/lib/keywords";

export type Blocked = Map<string, string>; // valor normalizado → onde a palavra já está (ex.: "Não quero ver")

type Props = {
  title: string;
  hint?: string;
  tone?: "want" | "avoid";
  value: string[];
  onChange: (next: string[]) => void;
  max: number;
  catalog: Catalog | null;
  suggestions?: Keyword[];
  blocked?: Blocked;
  placeholder?: string;
  headingLevel?: "legend" | "h2";
};

type Option = { key: string; label: string; sub?: string; value: string; disabled?: string; custom?: boolean };

/** Seletor de palavras-chave: busca com autocomplete, chips, sugestões e uma aba para navegar por áreas. */
export default function KeywordPicker({ title, hint, tone = "want", value, onChange, max, catalog, suggestions = [], blocked, placeholder, headingLevel = "legend" }: Props) {
  const uid = useId();
  const listId = `${uid}-list`;
  const inputRef = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const [browse, setBrowse] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const full = value.length >= max;
  const chosen = useMemo(() => new Set(value.map(norm)), [value]);

  const options = useMemo<Option[]>(() => {
    const query = q.trim();
    if (!query) return [];
    const found = catalog ? search(catalog, query, chosen) : [];
    const opts: Option[] = found.map((k) => ({
      key: k.slug, label: k.pt, sub: k.pt.toLowerCase() !== k.en.toLowerCase() ? k.en : undefined, value: k.en,
      disabled: blocked?.get(norm(k.en)),
    }));
    const exact = opts.some((o) => norm(o.label) === norm(query) || norm(o.value) === norm(query)) || chosen.has(norm(query));
    if (!exact && query.length >= 2) {
      opts.push({ key: "custom", label: `Criar “${query}”`, value: query, custom: true, disabled: blocked?.get(norm(query)) });
    }
    return opts;
  }, [q, catalog, chosen, blocked]);

  useEffect(() => setCursor(0), [q]);

  function add(v: string, why?: string) {
    if (why) return setNote(`“${labelOf(catalog, v)}” já está em ${why}. Tire de lá primeiro.`);
    if (full) return setNote(`Limite de ${max} atingido. Remova uma para adicionar outra.`);
    setNote(null);
    onChange(addValue(value, v, max));
    setQ("");
    inputRef.current?.focus();
  }
  const remove = (v: string) => {
    setNote(null);
    onChange(value.filter((x) => x !== v));
  };

  function onKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!options.length) return;
      e.preventDefault();
      setOpen(true);
      setCursor((c) => (c + (e.key === "ArrowDown" ? 1 : -1) + options.length) % options.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const o = options[cursor];
      if (open && o) add(o.value, o.disabled);
    } else if (e.key === "Escape") {
      setOpen(false);
    } else if (e.key === "Backspace" && !q && value.length) {
      remove(value[value.length - 1]);
    }
  }

  const Heading = headingLevel;
  const showList = open && q.trim().length > 0 && options.length > 0;
  const emptyHit = open && q.trim().length > 0 && options.length === 0;
  const sugg = suggestions.filter((k) => !chosen.has(norm(k.en)) && !blocked?.has(norm(k.en))).slice(0, 8);

  return (
    <fieldset className={`group kw kw-${tone}`}>
      <Heading className={headingLevel === "legend" ? undefined : "kw-title"}>{title}</Heading>
      {hint && <p className="hint">{hint}</p>}

      <ul className="kw-chips" aria-label={`${title}: selecionadas`}>
        {value.map((v) => (
          <li key={v}>
            <span className="kw-chip">
              {labelOf(catalog, v)}
              <button type="button" onClick={() => remove(v)} aria-label={`Remover ${labelOf(catalog, v)}`}>×</button>
            </span>
          </li>
        ))}
        {value.length === 0 && <li className="kw-empty muted">Nada selecionado ainda.</li>}
      </ul>

      <div className="kw-box">
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList ? `${uid}-o${cursor}` : undefined}
          aria-label={`Buscar palavra-chave para ${title}`}
          autoComplete="off"
          enterKeyHint="done"
          value={q}
          disabled={full}
          placeholder={full ? `Limite de ${max} atingido` : placeholder ?? "Buscar: aprendizado de máquina, estoicismo, F1…"}
          onChange={(e) => { setQ(e.target.value); setOpen(true); setNote(null); }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={onKey}
        />
        {showList && (
          <ul id={listId} role="listbox" className="kw-list" aria-label="Resultados">
            {options.map((o, i) => (
              <li
                key={o.key}
                id={`${uid}-o${i}`}
                role="option"
                aria-selected={i === cursor}
                aria-disabled={!!o.disabled}
                className={`kw-opt ${i === cursor ? "on" : ""} ${o.custom ? "custom" : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => add(o.value, o.disabled)}
                onMouseEnter={() => setCursor(i)}
              >
                <span>{o.label}{o.sub && <small>{o.sub}</small>}</span>
                {o.disabled && <small className="kw-why">já em {o.disabled}</small>}
              </li>
            ))}
          </ul>
        )}
        {emptyHit && !catalog && <p className="kw-note muted">Carregando o catálogo…</p>}
      </div>

      <div className="kw-meta">
        <span className="muted" aria-live="polite">{value.length}/{max}</span>
        <button type="button" className="btn small" onClick={() => setBrowse(true)} disabled={!catalog}>Explorar por áreas</button>
      </div>
      {note && <p className="kw-note" role="status">{note}</p>}

      {sugg.length > 0 && (
        <div className="kw-sugg">
          <span className="kw-sugg-title">Sugeridos para você</span>
          <ul>
            {sugg.map((k) => (
              <li key={k.slug}>
                <button type="button" className="kw-chip ghost" disabled={full} onClick={() => add(k.en)}>+ {k.pt}</button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <AreaSheet open={browse} onClose={() => setBrowse(false)} title={title} catalog={catalog} value={value} onChange={onChange} max={max} blocked={blocked} />
    </fieldset>
  );
}

/** Navegar por áreas num bottom sheet: grade de áreas → lista de palavras-chave da área. */
function AreaSheet({ open, onClose, title, catalog, value, onChange, max, blocked }: {
  open: boolean; onClose: () => void; title: string; catalog: Catalog | null; value: string[]; onChange: (v: string[]) => void; max: number; blocked?: Blocked;
}) {
  const [area, setArea] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && (area ? setArea(null) : onClose());
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, area, onClose]);
  useEffect(() => { if (!open) setArea(null); }, [open]);

  const chosen = new Set(value.map(norm));
  const list = catalog && area ? inArea(catalog, area) : [];
  const countIn = (a: string) => (catalog ? inArea(catalog, a).filter((k) => chosen.has(norm(k.en))).length : 0);

  function toggle(k: Keyword) {
    if (chosen.has(norm(k.en))) return onChange(value.filter((x) => norm(x) !== norm(k.en)));
    onChange(addValue(value, k.en, max));
  }

  return (
    <AnimatePresence>
      {open && catalog && (
        <>
          <motion.div className="scrim" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
          <motion.section
            className="sheet kwsheet" role="dialog" aria-modal="true" aria-label={`Explorar áreas: ${title}`}
            initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }}
            transition={{ type: "spring", stiffness: 380, damping: 38 }}
          >
            <div className="kwsheet-head">
              <div className="grabber" aria-hidden="true" />
              <div className="kwsheet-bar">
                {area && <button type="button" className="btn small" onClick={() => setArea(null)}>← Áreas</button>}
                <h2>{area ?? title}</h2>
                <span className="kwsheet-count">{value.length}/{max}</span>
              </div>
            </div>
            {!area ? (
              <ul className="kw-areas">
                {catalog.areas.map((a) => (
                  <li key={a}>
                    <button type="button" onClick={() => setArea(a)}>
                      <strong>{a}</strong>
                      <small>{inArea(catalog, a).length} temas{countIn(a) ? ` · ${countIn(a)} escolhidos` : ""}</small>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <ul className="kw-pick">
                {list.map((k) => {
                  const on = chosen.has(norm(k.en));
                  const why = blocked?.get(norm(k.en));
                  return (
                    <li key={k.slug}>
                      <button type="button" aria-pressed={on} disabled={!!why || (!on && value.length >= max)} onClick={() => toggle(k)}>
                        <span>{k.pt}{k.pt.toLowerCase() !== k.en.toLowerCase() && <small>{k.en}</small>}</span>
                        {why ? <small>já em {why}</small> : <span aria-hidden="true">{on ? "✓" : "+"}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="sheet-actions"><button type="button" className="btn primary" onClick={onClose}>Concluir</button></div>
          </motion.section>
        </>
      )}
    </AnimatePresence>
  );
}
