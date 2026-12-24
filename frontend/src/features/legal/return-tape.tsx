"use client";

import { useId, useState } from "react";
import type { Locale } from "@/lib/i18n/locales";
import { legalCopy } from "./copy";
import { RETURN_WINDOWS } from "./refund-content";
import { deliveredLabel, localNumber, returnVerdict, TAPE_DAYS, type ReturnRight } from "./return-rules";
import styles from "./return-tape.module.css";

const at = (days: number) => `${(days / TAPE_DAYS) * 100}%`;
const TICKS = Array.from({ length: TAPE_DAYS + 1 }, (_, day) => day);

/** The return windows as a measuring tape: the reader slides to the day the order arrived and reads what is still open. */
export function ReturnTape({ locale }: { locale: Locale }) {
  const c = legalCopy(locale);
  const [days, setDays] = useState(5);
  const labelId = useId();
  const rights: { right: ReturnRight; title: string }[] = [
    { right: "changeOfMind", title: c.changeOfMind },
    { right: "defect", title: c.defect },
    { right: "damage", title: c.damage },
  ];
  return (
    <div className={styles.root}>
      <p className={styles.ask}><span id={labelId}>{c.tapeQuestion}</span><small>{c.tapeHint}</small></p>
      <div className={styles.tape}>
        <div className={styles.strip} aria-hidden="true">
          <i className={styles.zone} style={{ inlineSize: at(RETURN_WINDOWS.defect) }} />
          <i className={styles.zone} style={{ inlineSize: at(RETURN_WINDOWS.changeOfMind) }} />
          {TICKS.map((day) => <b key={day} data-five={day % 5 === 0} style={{ insetInlineStart: at(day) }} />)}
          {TICKS.filter((day) => day % 5 === 0 && day > 0 && day < TAPE_DAYS).map((day) => <em key={day} style={{ insetInlineStart: at(day) }}>{localNumber(day, locale)}</em>)}
        </div>
        <span className={styles.flag} style={{ insetInlineStart: at(RETURN_WINDOWS.damage) }}><strong>{c.damageMark[0]}</strong><span>{c.damageMark[1]}</span></span>
        <span className={styles.flag} style={{ insetInlineStart: at(RETURN_WINDOWS.changeOfMind) }}><strong>{c.changeMark[0]}</strong><span>{c.changeMark[1]}</span></span>
        <span className={styles.flag} data-back style={{ insetInlineEnd: at(TAPE_DAYS - RETURN_WINDOWS.defect) }}><strong>{c.defectMark[0]}</strong><span>{c.defectMark[1]}</span></span>
        <i className={styles.hook} aria-hidden="true" />
        <input type="range" min={0} max={TAPE_DAYS} step={1} value={days} aria-labelledby={labelId} aria-valuetext={deliveredLabel(days, locale)} onChange={(e) => setDays(Number(e.target.value))} />
      </div>
      <div className={styles.verdict} aria-live="polite">
        <p className={styles.day}>{deliveredLabel(days, locale)}{days > RETURN_WINDOWS.defect ? <small>{c.allEnded}</small> : null}</p>
        {rights.map(({ right, title }) => {
          const { open, label } = returnVerdict(right, days, locale);
          return (
            <div key={right} className={styles.right} data-open={open}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={open ? "M5 12.5l4.5 4.5L19 7.5" : "M7 12h10"} /></svg>
              <strong>{title}</strong>
              <span>{label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
