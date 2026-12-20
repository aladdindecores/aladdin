"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { Locale } from "@/lib/i18n/locales";
import { text, type Feature, type Plan, type PlansDocument } from "@/lib/plans/schema";
import { plansCopy } from "./copy";
import { PlanIcon } from "./plan-icon";
import styles from "./plans-page.module.css";

function Cell({ feature, plan, locale }: { feature: Feature; plan: Plan; locale: Locale }) {
  const c = plansCopy(locale);
  const value = feature.values[plan.key];
  if (!value?.included) return <span role="img" aria-label={c.no} className={styles.no}>—</span>;
  if (feature.type === "limit") return <span>{value.limit === null ? c.unlimited : c.upTo(value.limit)}</span>;
  return <span role="img" aria-label={c.yes} className={styles.yes}>✓</span>;
}

/** Two plans side by side with their ticks, drawn for this page. */
function CompareMark() {
  return (
    <svg className={styles.mark} viewBox="0 0 96 80" width="96" height="80" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="6" y="14" width="36" height="60" rx="8" />
      <rect x="54" y="4" width="36" height="70" rx="8" />
      <path d="m16 34 5 5 11-11M16 56h16M64 26l5 5 11-11M64 46l5 5 11-11M64 64h16" />
    </svg>
  );
}

/** The comparison table: a header row with the feature search and each plan's button. */
export function PlanTable({ title, plans, groups, locale, joinHref }: { title: string; plans: Plan[]; groups: PlansDocument["groups"]; locale: Locale; joinHref: string }) {
  const c = plansCopy(locale);
  const [query, setQuery] = useState("");
  const heading = useId();
  const section = useRef<HTMLElement>(null);
  // The header row sticks under the site header, whose height changes with the width and the account buttons. The
  // Admin preview has no site header, so the row sticks to the top there.
  useEffect(() => {
    const bars = [...document.querySelectorAll<HTMLElement>("[data-site-bar]")];
    const place = () => section.current?.style.setProperty("--plans-sticky-top", `${Math.max(0, ...bars.map((bar) => bar.offsetHeight))}px`);
    place();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(place);
    bars.forEach((bar) => observer.observe(bar));
    return () => observer.disconnect();
  }, []);
  const needle = query.trim().toLocaleLowerCase();
  // both languages are searched, whichever one is on screen
  const shown = groups
    .map((group) => ({ ...group, features: group.features.filter((f) => `${f.title.ar} ${f.title.en}`.toLocaleLowerCase().includes(needle)) }))
    .filter((group) => group.features.length > 0);
  // nothing to compare: no heading and no search, rather than a "not found" for a search nobody made
  if (!groups.some((group) => group.features.length > 0)) return null;

  return (
    <section ref={section} className={styles.tableSection} aria-labelledby={heading}>
      <div className={styles.tableHead}>
        <CompareMark />
        <h2 id={heading}>{title}</h2>
      </div>
      {/* up to four plans fit a phone, so the header row can stick; more of them scroll sideways there */}
      <div className={styles.scroll} data-wide={plans.length > 4}>
        <table className={styles.table}>
          <thead>
            <tr>
              {/* a td, not a th: the search is not the heading of the feature column */}
              <td>
                <input type="search" className={styles.search} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={c.search} aria-label={c.search} />
              </td>
              {plans.map((plan) => (
                <th key={plan.key} scope="col" abbr={plan.name}>
                  <span className={styles.planName}>{plan.name}</span>
                  {plan.status === "available" ? (
                    <a className={styles.headAction} href={joinHref}>{c.start}</a>
                  ) : (
                    <button type="button" className={styles.headSoon} disabled>{c.soon}</button>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          {shown.length === 0 ? (
            <tbody>
              <tr>
                <td className={styles.empty} colSpan={plans.length + 1}>{c.noMatch}</td>
              </tr>
            </tbody>
          ) : (
            shown.map((group) => (
              <tbody key={group.key}>
                <tr className={styles.groupRow}>
                  <th scope="rowgroup" colSpan={plans.length + 1}>
                    <span><PlanIcon name={group.icon} size={20} />{text(group.title, locale)}</span>
                  </th>
                </tr>
                {group.features.map((feature) => (
                  <tr key={feature.key}>
                    <th scope="row">{text(feature.title, locale)}</th>
                    {plans.map((plan) => <td key={plan.key}><Cell feature={feature} plan={plan} locale={locale} /></td>)}
                  </tr>
                ))}
              </tbody>
            ))
          )}
        </table>
      </div>
    </section>
  );
}
