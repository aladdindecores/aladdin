"use client";

import { MagnifyingGlassIcon, XIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { Locale } from "../marketplace-types";
import styles from "./market-frame.module.css";

const RECENT_KEY = "aladdin.market.recent-search.v1";
const RECENT_MAX = 8;
/** the list drops down from the third letter (two letters match too much to be worth listing) */
const SUGGEST_FROM = 3;

type RecentSearch = { q: string; image: string | null };

function readRecent(): RecentSearch[] {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? "[]");
    if (!Array.isArray(value)) return [];
    return value
      .map((v): RecentSearch | null => {
        if (typeof v === "string") return { q: v, image: null };
        if (typeof v === "object" && v !== null && typeof (v as RecentSearch).q === "string") {
          const image = (v as RecentSearch).image;
          return { q: (v as RecentSearch).q, image: typeof image === "string" && image.startsWith("/") ? image : null };
        }
        return null;
      })
      .filter((v): v is RecentSearch => v !== null && v.q.length > 0 && v.q.length <= 100)
      .slice(0, RECENT_MAX);
  } catch {
    return [];
  }
}

function writeRecent(list: RecentSearch[]) {
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, RECENT_MAX)));
  } catch {
    /* storage unavailable (private mode): the list is a convenience */
  }
}

/** the matched words in bold, as Noon draws a suggestion */
function bolded(label: string, term: string): ReactNode {
  const at = label.toLowerCase().indexOf(term.toLowerCase());
  if (at < 0 || term === "") return label;
  return (
    <>
      {label.slice(0, at)}
      <b>{label.slice(at, at + term.length)}</b>
      {label.slice(at + term.length)}
    </>
  );
}

type Suggestion = { slug: string; name_ar: string; name_en: string; image: string | null; href: string };

/**
 * The header's search box with suggestions, the way Noon's drops down as you type: after a short pause it asks
 * `/market/suggest` for products that match and lists them with their picture; the first row is the search itself.
 * It stays a plain GET form (Enter, or the button, goes to the results), so it still works without JavaScript.
 */
export function SearchBox({ q, locale, placeholder, buttonLabel, clearLabel, recentLabel, clearRecentLabel }: { q: string; locale: Locale; placeholder: string; buttonLabel: string; clearLabel: string; recentLabel: string; clearRecentLabel: string }) {
  const [value, setValue] = useState(q);
  const [items, setItems] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  // searches this browser made before (kept here only), offered when the box is focused with fewer than two letters
  const [recent, setRecent] = useState<RecentSearch[]>([]);
  const remember = (words: string, image: string | null = null) => {
    const w = words.trim().slice(0, 100);
    if (w.length < 2) return;
    const next = [{ q: w, image }, ...readRecent().filter((r) => r.q.toLowerCase() !== w.toLowerCase())].slice(0, RECENT_MAX);
    writeRecent(next);
    setRecent(next);
  };
  const box = useRef<HTMLFormElement>(null);
  const listId = useId();
  const [seen, setSeen] = useState(q);
  if (seen !== q) {
    setSeen(q);
    setValue(q);
  }

  useEffect(() => {
    const term = value.trim();
    if (term.length < SUGGEST_FROM) return;
    const controller = new AbortController();
    const id = window.setTimeout(() => {
      fetch(`/market/suggest?q=${encodeURIComponent(term)}`, { signal: controller.signal })
        .then((r) => (r.ok ? r.json() : { items: [] }))
        .then((d: { items?: Suggestion[] }) => {
          setItems(d.items ?? []);
          setActive(-1); // the rows changed under the arrow keys
        })
        .catch(() => undefined);
    }, 220);
    return () => {
      window.clearTimeout(id);
      controller.abort();
    };
  }, [value]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const term = value.trim();
  const shown = term.length >= SUGGEST_FROM ? items : [];
  const name = (s: Suggestion) => (locale === "ar" ? s.name_ar : s.name_en) || s.name_ar || s.name_en;
  const suggestOpen = open && term.length >= SUGGEST_FROM;
  const recentOpen = open && term.length < SUGGEST_FROM && recent.length > 0;
  const rows = [{ key: "q", href: `/market/search?q=${encodeURIComponent(term)}`, label: term, image: null as string | null }, ...shown.map((s) => ({ key: s.slug, href: s.href, label: name(s), image: s.image }))];

  // choosing a row remembers what was looked for and goes there
  const pick = (row: { href: string; label: string; image: string | null }) => {
    remember(row.label, row.image);
    setOpen(false);
    window.location.assign(row.href);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") setOpen(false);
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!suggestOpen) return;
      e.preventDefault();
      setActive((a) => (e.key === "ArrowDown" ? (a + 1) % rows.length : (a - 1 + rows.length) % rows.length));
    } else if (e.key === "Enter" && suggestOpen) {
      const row = rows[active];
      if (!row) return; // nothing selected: the form submits the words typed
      e.preventDefault();
      pick(row);
    }
  };

  return (
    <form ref={box} className={styles.search} role="search" action="/market/search" onKeyDown={onKey} onSubmit={() => remember(value, items[0]?.image ?? null)}>
      <MagnifyingGlassIcon size={20} aria-hidden="true" />
      <input
        type="search"
        name="q"
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => {
          setRecent(readRecent());
          setOpen(true);
        }}
        onClick={() => {
          // a click on a box that already has focus (after Escape, say) opens the list again
          setRecent(readRecent());
          setOpen(true);
        }}
        maxLength={100}
        placeholder={placeholder}
        aria-label={placeholder}
        autoComplete="off"
        role="combobox"
        aria-expanded={suggestOpen}
        aria-controls={listId}
        aria-autocomplete="list"
        required
      />
      {value ? (
        <button type="button" className={styles.searchClear} aria-label={clearLabel} onClick={() => { setValue(""); setOpen(false); }}>
          <XIcon size={16} aria-hidden="true" />
        </button>
      ) : null}
      <button type="submit">{buttonLabel}</button>
      {recentOpen ? (
        <div className={styles.suggest}>
          <p className={styles.recentTitle}>{recentLabel}</p>
          <ul className={styles.recentChips}>
            {recent.map((r) => (
              <li key={r.q}>
                <Link href={`/market/search?q=${encodeURIComponent(r.q)}`} onClick={() => { remember(r.q, r.image); setOpen(false); }}>
                  {r.image ? <img src={r.image} alt="" width={36} height={36} loading="lazy" decoding="async" /> : null}
                  <span>{r.q}</span>
                </Link>
                <button type="button" aria-label={`${clearRecentLabel}: ${r.q}`} onClick={() => { const next = readRecent().filter((x) => x.q !== r.q); writeRecent(next); setRecent(next); }}>
                  <XIcon size={14} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {suggestOpen ? (
        <ul id={listId} className={styles.suggest} role="listbox">
          {rows.map((r, i) => (
            <li key={r.key} role="option" aria-selected={i === active}>
              <Link href={r.href} className={i === active ? styles.suggestActive : undefined} onClick={() => { remember(r.label, r.image); setOpen(false); }}>
                {r.image ? <img src={r.image} alt="" width={32} height={32} loading="lazy" decoding="async" /> : <span className={styles.suggestIcon}><MagnifyingGlassIcon size={18} aria-hidden="true" /></span>}
                <span>{bolded(r.label, term)}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </form>
  );
}
