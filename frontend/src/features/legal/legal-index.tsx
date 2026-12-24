"use client";

import { useEffect, useRef, useState } from "react";
import type { Locale } from "@/lib/i18n/locales";
import { onPageScroll } from "@/lib/ui/page-scroll";
import { activeSection } from "./active-section";
import { legalCopy } from "./copy";
import { localNumber } from "./return-rules";
import styles from "./legal-index.module.css";

export type IndexSection = { id: string; title: string };

/**
 * The document's index. On wide screens it stays beside the text with a ruler that fills as the reader moves; on narrow ones it is
 * a bar under the header with the section's name, its place, and a drop-down list. Links are plain anchors, so it works without scripts.
 */
export function LegalIndex({ label, sections, locale }: { label: string; sections: readonly IndexSection[]; locale: Locale }) {
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const nav = useRef<HTMLElement>(null);
  const fill = useRef<HTMLElement>(null);
  const line = useRef<HTMLElement>(null);
  const list = useRef<HTMLOListElement>(null);

  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      const targets = sections.map((s) => document.getElementById(s.id)).filter((el) => el !== null);
      const links = list.current?.children;
      if (!links || targets.length !== sections.length || targets.length === 0) return;
      const pageEnd = document.querySelector("[data-landing-surface]")?.getBoundingClientRect().bottom ?? Infinity;
      const { index, progress, started } = activeSection(targets.map((el) => el.getBoundingClientRect()), window.innerHeight * 0.32, pageEnd <= window.innerHeight + 4);
      const middle = (i: number) => { const el = links[i] as HTMLElement; return el.offsetTop + el.offsetHeight / 2; };
      const from = middle(index);
      const last = links[index] as HTMLElement;
      const to = index + 1 < links.length ? middle(index + 1) : last.offsetTop + last.offsetHeight;
      if (fill.current) fill.current.style.height = `${started ? from + (to - from) * progress : 0}px`;
      if (line.current) line.current.style.transform = `scaleX(${started ? (index + progress) / sections.length : 0})`;
      setActive(index);
    };
    const schedule = () => { frame ||= requestAnimationFrame(read); };
    schedule();
    const stop = onPageScroll(schedule);
    window.addEventListener("resize", schedule);
    return () => { stop(); window.removeEventListener("resize", schedule); cancelAnimationFrame(frame); };
  }, [sections]);

  // a long index scrolls on its own: keep the current section in its view
  useEffect(() => {
    const box = nav.current;
    const link = list.current?.children[active] as HTMLElement | undefined;
    if (box && link && box.scrollHeight > box.clientHeight) box.scrollTop = link.offsetTop - box.clientHeight / 2;
  }, [active]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const onDown = (e: PointerEvent) => { if (!nav.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("pointerdown", onDown); };
  }, [open]);

  return (
    <nav ref={nav} className={styles.index} aria-label={label} data-open={open}>
      <button type="button" className={styles.bar} aria-expanded={open} aria-controls="legal-index-list" onClick={() => setOpen(!open)}>
        <span className={styles.name}>{sections[active]?.title}</span>
        <span className={styles.count}>{localNumber(active + 1, locale)} {legalCopy(locale).of} {localNumber(sections.length, locale)}</span>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      <i ref={line} className={styles.line} aria-hidden="true" />
      <p className={styles.title}>{label}</p>
      <div className={styles.rail} id="legal-index-list">
        <i className={styles.ruler} aria-hidden="true" />
        <i ref={fill} className={styles.fill} aria-hidden="true" />
        <ol ref={list}>
          {sections.map((s, i) => <li key={s.id}><a href={`#${s.id}`} aria-current={i === active ? "true" : undefined} onClick={() => setOpen(false)}>{s.title}</a></li>)}
        </ol>
      </div>
    </nav>
  );
}
