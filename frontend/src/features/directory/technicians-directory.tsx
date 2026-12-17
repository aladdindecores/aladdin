"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { Button, Input } from "@/components/ui/controls";
import { Select } from "@/components/ui/controls";
import { Monogram } from "@/components/ui/data-table";
import { Badge } from "@/components/ui/primitives";
import { FilterIcon, MapPinIcon, MessageIcon, SearchIcon, StarIcon, WhatsAppIcon, XIcon } from "@/components/ui/icons";
import { GOVERNORATE_OPTIONS } from "@/lib/installer/location-data";
import { technicianWhatsappAction } from "@/server/actions/technician-contact";
import { cn } from "@/lib/ui/cn";

export type TechnicianRow = {
  id: string;
  name: string;
  headline: string | null;
  bio: string | null;
  trade: string | null;
  tradeLabel: string | null;
  years: number | null;
  available: boolean;
  areas: string[];
  areaLabels: string[];
  rating: { average: number; count: number } | null;
};

const PAGE_SIZES = [10, 20, 50];

/**
 * The Technicians list, as a searchable, filterable directory: name/specialty search, region, specialty, minimum rating,
 * minimum years of experience, "available now", a sort, applied-filter chips and pages. It filters the whole list in the
 * browser (the page hands over every listed professional), so changing a filter is instant. Rating and the review count are
 * the real reviews organizations wrote; a professional nobody reviewed shows none. "Contact now" opens WhatsApp only for a
 * professional who chose to show it to businesses.
 */
export function TechniciansDirectory({ rows, locale, basePath }: { rows: TechnicianRow[]; locale: "ar" | "en"; basePath: string }) {
  const ar = locale === "ar";
  const [q, setQ] = useState("");
  const [area, setArea] = useState("");
  const [trade, setTrade] = useState("");
  const [minRating, setMinRating] = useState("");
  const [minYears, setMinYears] = useState("");
  const [availableOnly, setAvailableOnly] = useState(false);
  const [sort, setSort] = useState("rating");
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);

  const areas = useMemo(() => {
    const seen = new Map<string, string>();
    // every governorate is offered (the list is never empty), plus any area a technician declared
    for (const g of GOVERNORATE_OPTIONS) seen.set(g.value, locale === "ar" ? g.ar : g.en);
    for (const r of rows) r.areas.forEach((key, i) => seen.set(key, r.areaLabels[i] ?? key));
    return [...seen].sort((a, b) => a[1].localeCompare(b[1], locale));
  }, [rows, locale]);
  const trades = useMemo(() => {
    const seen = new Map<string, string>();
    for (const r of rows) if (r.trade) seen.set(r.trade, r.tradeLabel ?? r.trade);
    return [...seen].sort((a, b) => a[1].localeCompare(b[1], locale));
  }, [rows, locale]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = rows.filter((r) =>
      (!term || `${r.name} ${r.headline ?? ""} ${r.tradeLabel ?? ""}`.toLowerCase().includes(term)) &&
      (!area || r.areas.includes(area)) &&
      (!trade || r.trade === trade) &&
      (!minRating || (r.rating?.average ?? 0) >= Number(minRating)) &&
      (!minYears || (r.years ?? 0) >= Number(minYears)) &&
      (!availableOnly || r.available),
    );
    const by: Record<string, (a: TechnicianRow, b: TechnicianRow) => number> = {
      rating: (a, b) => (b.rating?.average ?? 0) - (a.rating?.average ?? 0) || (b.rating?.count ?? 0) - (a.rating?.count ?? 0),
      years: (a, b) => (b.years ?? 0) - (a.years ?? 0),
      name: (a, b) => a.name.localeCompare(b.name, locale),
    };
    return [...list].sort(by[sort] ?? by.rating!);
  }, [rows, q, area, trade, minRating, minYears, availableOnly, sort, locale]);

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pages);
  const shown = filtered.slice((current - 1) * pageSize, current * pageSize);

  const chips: { key: string; label: string; clear: () => void }[] = [];
  if (availableOnly) chips.push({ key: "avail", label: ar ? "متاح الآن" : "Available now", clear: () => setAvailableOnly(false) });
  if (minRating) chips.push({ key: "rating", label: ar ? `التقييم: ${minRating} فأعلى` : `Rating: ${minRating}+`, clear: () => setMinRating("") });
  if (minYears) chips.push({ key: "years", label: ar ? `الخبرة: ${minYears}+ سنوات` : `Experience: ${minYears}+ years`, clear: () => setMinYears("") });
  if (area) chips.push({ key: "area", label: areas.find(([k]) => k === area)?.[1] ?? area, clear: () => setArea("") });
  if (trade) chips.push({ key: "trade", label: trades.find(([k]) => k === trade)?.[1] ?? trade, clear: () => setTrade("") });
  const reset = () => { setQ(""); setArea(""); setTrade(""); setMinRating(""); setMinYears(""); setAvailableOnly(false); setPage(1); };
  const on = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(1); };

  const stats = { total: rows.length, available: rows.filter((r) => r.available).length, top: rows.filter((r) => (r.rating?.average ?? 0) >= 4.5).length };

  return (
    <div className="flex flex-col gap-lg" data-testid="technicians-directory">
      <div className="grid gap-md tablet:grid-cols-3">
        {[
          { label: ar ? "إجمالي الصنايعية" : "Total technicians", value: stats.total, tone: "text-accent" },
          { label: ar ? "متاحون الآن" : "Available now", value: stats.available, tone: "text-success" },
          { label: ar ? "تقييم عالٍ (4.5 فأعلى)" : "Highly rated (4.5+)", value: stats.top, tone: "text-warning" },
        ].map((s) => (
          <div key={s.label} className="flex items-center justify-between gap-md rounded-xl border bg-surface p-md">
            <span className="text-body text-fg-secondary">{s.label}</span>
            <b className={cn("text-headline", s.tone)}>{s.value}</b>
          </div>
        ))}
      </div>

      <section className="rounded-xl border bg-surface p-md" aria-label={ar ? "التصفية والبحث المتقدم" : "Filters and advanced search"}>
        <h2 className="mb-md flex items-center gap-2 text-title font-semibold text-fg"><FilterIcon size={18} />{ar ? "التصفية والبحث المتقدم" : "Filters and advanced search"}</h2>
        <div className="grid gap-md tablet:grid-cols-2 desktop:grid-cols-5">
          <label className="flex flex-col gap-1 text-label font-medium text-fg-secondary desktop:col-span-1">
            {ar ? "البحث" : "Search"}
            <span className="relative">
              <SearchIcon size={16} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-fg-muted" />
              <Input value={q} onChange={(e) => on(setQ)(e.target.value)} placeholder={ar ? "ابحث بالاسم أو التخصص…" : "Search by name or specialty…"} className="ps-9" />
            </span>
          </label>
          <label className="flex flex-col gap-1 text-label font-medium text-fg-secondary">
            {ar ? "المنطقة" : "Region"}
            <Select value={area} onChange={(e) => on(setArea)(e.target.value)}>
              <option value="">{ar ? "جميع المناطق" : "All regions"}</option>
              {areas.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </Select>
          </label>
          <label className="flex flex-col gap-1 text-label font-medium text-fg-secondary">
            {ar ? "التخصص" : "Specialty"}
            <Select value={trade} onChange={(e) => on(setTrade)(e.target.value)}>
              <option value="">{ar ? "جميع التخصصات" : "All specialties"}</option>
              {trades.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </Select>
          </label>
          <label className="flex flex-col gap-1 text-label font-medium text-fg-secondary">
            {ar ? "التقييم" : "Rating"}
            <Select value={minRating} onChange={(e) => on(setMinRating)(e.target.value)}>
              <option value="">{ar ? "الكل" : "Any"}</option>
              <option value="4.5">{ar ? "4.5 فأعلى" : "4.5 & up"}</option>
              <option value="4">{ar ? "4 فأعلى" : "4 & up"}</option>
              <option value="3">{ar ? "3 فأعلى" : "3 & up"}</option>
            </Select>
          </label>
          <label className="flex flex-col gap-1 text-label font-medium text-fg-secondary">
            {ar ? "سنوات الخبرة" : "Years of experience"}
            <Select value={minYears} onChange={(e) => on(setMinYears)(e.target.value)}>
              <option value="">{ar ? "جميع السنوات" : "Any"}</option>
              <option value="3">{ar ? "3 سنوات فأكثر" : "3+ years"}</option>
              <option value="5">{ar ? "5 سنوات فأكثر" : "5+ years"}</option>
              <option value="10">{ar ? "10 سنوات فأكثر" : "10+ years"}</option>
            </Select>
          </label>
        </div>
        <div className="mt-md flex flex-wrap items-center gap-md">
          <label className="flex items-center gap-2 text-body font-medium text-fg">
            <input type="checkbox" checked={availableOnly} onChange={(e) => on(setAvailableOnly)(e.target.checked)} className="size-4 accent-[var(--accent-solid)]" />
            {ar ? "متاح الآن فقط" : "Available now only"}
          </label>
          <label className="flex items-center gap-2 text-label font-medium text-fg-secondary">
            {ar ? "ترتيب النتائج" : "Sort"}
            <Select value={sort} onChange={(e) => setSort(e.target.value)} size="compact">
              <option value="rating">{ar ? "الأعلى تقييماً" : "Top rated"}</option>
              <option value="years">{ar ? "الأكثر خبرة" : "Most experienced"}</option>
              <option value="name">{ar ? "الاسم" : "Name"}</option>
            </Select>
          </label>
          <Button variant="outline" size="sm" onClick={reset}>{ar ? "مسح الفلاتر" : "Clear filters"}</Button>
          {chips.length ? (
            <div className="flex flex-wrap items-center gap-xs" aria-label={ar ? "الفلاتر المطبقة" : "Applied filters"}>
              {chips.map((c) => (
                <button key={c.key} type="button" onClick={c.clear} className="inline-flex items-center gap-1 rounded-pill border bg-surface-2 px-3 py-1 text-label text-fg">
                  {c.label}<XIcon size={12} />
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </section>

      <section className="rounded-xl border bg-surface" aria-label={ar ? "نتائج البحث" : "Results"}>
        <div className="flex flex-wrap items-center justify-between gap-md border-b p-md">
          <h2 className="text-title font-semibold text-fg">{ar ? `نتائج البحث: ${filtered.length} صنايعي` : `Results: ${filtered.length} technicians`}</h2>
          <label className="flex items-center gap-2 text-label text-fg-secondary">
            {ar ? "عرض" : "Show"}
            <Select value={String(pageSize)} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }} size="compact">
              {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
            </Select>
            {ar ? "نتائج في الصفحة" : "per page"}
          </label>
        </div>
        {shown.length === 0 ? (
          <p className="p-lg text-center text-body text-fg-secondary">{ar ? "لا توجد نتائج مطابقة." : "No matching technicians."}</p>
        ) : (
          <ul className="divide-y">
            {shown.map((r) => <TechnicianItem key={r.id} row={r} ar={ar} basePath={basePath} />)}
          </ul>
        )}
        {pages > 1 ? (
          <nav className="flex items-center justify-center gap-xs border-t p-md" aria-label={ar ? "الصفحات" : "Pages"}>
            {Array.from({ length: pages }, (_, i) => i + 1).map((n) => (
              <button key={n} type="button" onClick={() => setPage(n)} aria-current={n === current ? "page" : undefined} className={cn("grid size-9 place-items-center rounded-md border text-body", n === current ? "border-accent bg-accent-solid font-bold text-on-accent" : "bg-surface text-fg hover:bg-surface-2")}>{n}</button>
            ))}
          </nav>
        ) : null}
      </section>
    </div>
  );
}

function TechnicianItem({ row: r, ar }: { row: TechnicianRow; ar: boolean; basePath: string }) {
  const [pending, start] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  const contact = () => {
    setNote(null);
    // open the window in the click itself (a popup blocker allows that), then point it at the link once it is known
    const win = window.open("", "_blank");
    start(async () => {
      const res = await technicianWhatsappAction(r.id, ar ? `مرحباً ${r.name}، تواصلت معك من أكاديمي.` : `Hello ${r.name}, I found you on Aladdin.`);
      if (res.ok && win) win.location.href = res.url;
      else {
        win?.close();
        setNote(res.ok ? null : res.reason === "unavailable" ? (ar ? "لم يُتح هذا الصنايعي رقم واتساب للتواصل." : "This technician has not shared a WhatsApp number.") : ar ? "تعذّر فتح واتساب." : "Could not open WhatsApp.");
      }
    });
  };
  return (
    <li className="grid items-center gap-md p-md desktop:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,2fr)_6rem_5rem_7rem_11rem]" data-testid="technician-row">
      <Link href={`/p/${r.id}`} className="flex min-w-0 items-center gap-3 hover:underline">
        <Monogram name={r.name} size={56} />
        <span className="flex min-w-0 flex-col gap-1">
          <b className="truncate text-body-lg text-fg">{r.name}</b>
          {r.headline ? <span className="truncate text-label text-fg-secondary">{r.headline}</span> : null}
          <Badge tone={r.available ? "success" : "info"}>{r.available ? (ar ? "متاح الآن" : "Available now") : ar ? "غير متاح حالياً" : "Not available now"}</Badge>
        </span>
      </Link>
      <div className="flex flex-col gap-1">
        <span className="text-label font-semibold text-fg-muted">{ar ? "التخصص" : "Specialty"}</span>
        <span className="text-body font-medium text-fg">{r.tradeLabel ?? "—"}</span>
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-label font-semibold text-fg-muted">{ar ? "نبذة مختصرة" : "Summary"}</span>
        <span className="line-clamp-3 text-label text-fg-secondary">{r.bio ?? "—"}</span>
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-label font-semibold text-fg-muted">{ar ? "الموقع" : "Location"}</span>
        <span className="inline-flex items-center gap-1 text-body text-fg"><MapPinIcon size={14} />{r.areaLabels[0] ?? "—"}</span>
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-label font-semibold text-fg-muted">{ar ? "سنوات الخبرة" : "Experience"}</span>
        <span className="text-body text-fg">{r.years != null ? (ar ? `${r.years} سنة` : `${r.years} yrs`) : "—"}</span>
      </div>
      <div className="flex flex-col items-start gap-1">
        {r.rating ? (
          <>
            <span className="inline-flex items-center gap-1 text-title font-bold text-fg"><StarIcon size={18} className="text-warning" />{r.rating.average.toFixed(1)}</span>
            <span className="text-label text-fg-secondary">{ar ? `(${r.rating.count} تقييم)` : `(${r.rating.count} reviews)`}</span>
          </>
        ) : <span className="text-label text-fg-muted">{ar ? "لا توجد تقييمات بعد" : "No reviews yet"}</span>}
      </div>
      <div className="flex flex-col gap-1">
        <Button size="sm" onClick={contact} disabled={pending} data-testid="technician-contact"><WhatsAppIcon size={16} />{ar ? "تواصل الآن" : "Contact now"}</Button>
        {/* "Request a quote" and "message": placed now, their destinations are still to be decided, so they do nothing yet */}
        <div className="flex items-center gap-xs">
          <Button variant="outline" size="sm" className="flex-1" data-testid="technician-quote">{ar ? "طلب عرض سعر" : "Request a quote"}</Button>
          <Button variant="outline" size="sm" aria-label={ar ? "مراسلة" : "Message"} data-testid="technician-message"><MessageIcon size={16} /></Button>
        </div>
        {note ? <span role="status" className="text-label text-fg-muted">{note}</span> : null}
      </div>
    </li>
  );
}
