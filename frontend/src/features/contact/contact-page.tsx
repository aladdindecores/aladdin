"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { Locale } from "@/lib/i18n/locales";
import { contactCopy } from "./copy";
import { SUPPORT_EMAIL, SUPPORT_PHONE, SUPPORT_PHONE_E164, supportStatus, whatsappHref, type SupportStatus } from "./details";
import styles from "./contact-page.module.css";

/** Where a topic has its own page, the hint links to it. */
const TOPIC_LINKS: Record<string, { href: string; label: "recovery" | "deletion" }> = {
  access: { href: "/auth/support", label: "recovery" },
  privacy: { href: "/legal/data-deletion", label: "deletion" },
};

function CopyButton({ value, name, copy, copied, failed }: { value: string; name: string; copy: string; copied: string; failed: string }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  useEffect(() => {
    if (state === "idle") return;
    const id = window.setTimeout(() => setState("idle"), 2000);
    return () => window.clearTimeout(id);
  }, [state]);
  return (
    <button
      type="button"
      className={styles.copy}
      data-state={state}
      aria-label={state === "idle" ? name : undefined}
      onClick={() => {
        void Promise.resolve().then(() => navigator.clipboard.writeText(value)).then(() => setState("done"), () => setState("failed"));
      }}
    >
      <span aria-live="polite">{state === "done" ? copied : state === "failed" ? failed : copy}</span>
    </button>
  );
}

/** The body of /contact: pick a topic to start a WhatsApp message, or use the phone and email directly. */
export function ContactPage({ locale }: { locale: Locale }) {
  const c = contactCopy(locale);
  const [topicId, setTopicId] = useState(c.topics[0]!.id);
  const topic = c.topics.find((t) => t.id === topicId) ?? c.topics[0]!;
  // Read after mount: the server's clock would render a state the visitor's page may contradict.
  const [status, setStatus] = useState<SupportStatus | null>(null);
  useEffect(() => {
    const read = () => setStatus(supportStatus(new Date()));
    read();
    const id = window.setInterval(read, 60_000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <main className={styles.root}>
      <div className={styles.heroWrap}>
        <div className={styles.hero}>
          <div className={styles.heroCopy}>
            <h1>{c.heading}</h1>
            <p className={styles.lead}>{c.lead}</p>
            <p className={styles.status} data-open={status === "open"}>{status ? <><i aria-hidden="true" />{c.status[status]}</> : null}</p>
          </div>
          <div className={styles.photo}><Image src="/landing-brand/aud-showrooms.jpg" alt="" fill priority sizes="(max-width: 860px) 100vw, 45vw" quality={65} /></div>
        </div>
      </div>

      <div className={styles.body}>
        <section>
          <h2 id="contact-topics">{c.topicsTitle}</h2>
          <div className={styles.topics} role="radiogroup" aria-labelledby="contact-topics">
            {c.topics.map((t) => {
              const link = TOPIC_LINKS[t.id];
              const on = t.id === topicId;
              return (
                <div key={t.id} className={styles.topic}>
                  <label>
                    <input type="radio" name="topic" value={t.id} checked={on} onChange={() => setTopicId(t.id)} aria-describedby={on ? `hint-${t.id}` : undefined} />
                    <strong>{t.title}</strong>
                  </label>
                  <div className={styles.hint} data-open={on} inert={!on}>
                    <p id={`hint-${t.id}`}>{t.hint} {link ? <Link href={link.href}>{c[link.label]}</Link> : null}</p>
                  </div>
                </div>
              );
            })}
          </div>
          <a className={styles.send} href={whatsappHref(topic.message)} target="_blank" rel="noopener noreferrer">{c.send}</a>
        </section>

        <aside>
          <h2>{c.directTitle}</h2>
          <ul className={styles.ways}>
            <li>
              <span>{c.phone}</span>
              <a href={`tel:${SUPPORT_PHONE_E164}`}><bdi dir="ltr">{SUPPORT_PHONE}</bdi></a>
              <CopyButton value={SUPPORT_PHONE} name={c.copyPhone} copy={c.copy} copied={c.copied} failed={c.copyFailed} />
            </li>
            <li>
              <span>{c.email}</span>
              <a href={`mailto:${SUPPORT_EMAIL}`}><bdi dir="ltr">{SUPPORT_EMAIL}</bdi></a>
              <CopyButton value={SUPPORT_EMAIL} name={c.copyEmail} copy={c.copy} copied={c.copied} failed={c.copyFailed} />
            </li>
          </ul>
          <h2 className={styles.companyTitle}>{c.companyTitle}</h2>
          <dl className={styles.company}>
            {c.company.map(([term, value]) => <div key={term}><dt>{term}</dt><dd>{value}</dd></div>)}
          </dl>
        </aside>
      </div>
    </main>
  );
}
