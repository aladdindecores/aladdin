"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { CalendarIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon } from "@/components/ui/icons";
import { FloatingMenu } from "@/components/ui/floating-menu";
import { cn } from "@/lib/ui/cn";

const pad = (n: number) => String(n).padStart(2, "0");
// the month / year chips and their lists: centred text, the same fill and border as the birthday box itself
const chip = "flex min-h-9 min-w-0 items-center justify-center gap-1.5 rounded-lg border bg-surface px-2 text-body font-semibold text-fg hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus";
const item = "flex min-h-10 items-center justify-center rounded-lg border border-transparent bg-surface text-center text-body text-fg hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus";
const itemOn = "border-accent bg-accent-solid/15 font-bold";
const toIso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;

/**
 * A birthday picked from a small calendar, as on Noon: a `DD / MM / YYYY` box that opens a month grid with a month and a year
 * chooser (so a person born decades ago is a click away, not hundreds of "previous month" taps) and Clear / Today links.
 * It owns no data: it takes and gives an ISO `YYYY-MM-DD` (or "") and refuses days after `max`.
 */
export function BirthdayPicker({ id, value, onChange, max, today, locale, placeholder = "DD / MM / YYYY", className }: { id?: string; value: string; onChange: (value: string) => void; /** latest pickable day, `YYYY-MM-DD` */ max: string; /** today, `YYYY-MM-DD`, from the SERVER clock (never the device's) */ today: string; locale: "ar" | "en"; placeholder?: string; className?: string }) {
  const ar = locale === "ar";
  const autoId = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  const yearListRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // which chooser replaces the day grid: the month list, the year list, or none
  const [chooser, setChooser] = useState<"month" | "year" | null>(null);
  const start = value || max;
  const [year, setYear] = useState(Number(start.slice(0, 4)));
  const [month, setMonth] = useState(Number(start.slice(5, 7)) - 1);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => { if (!boxRef.current?.contains(event.target as Node)) setOpen(false); };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  // every year up to the current one stays in the list (days after `max` are simply not selectable), so the list is never cut short
  const currentYear = Number(today.slice(0, 4));
  const years = useMemo(() => Array.from({ length: currentYear - 1900 + 1 }, (_, i) => currentYear - i), [currentYear]);
  const monthNames = useMemo(() => Array.from({ length: 12 }, (_, m) => new Intl.DateTimeFormat(ar ? "ar-EG" : "en-GB", { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2000, m, 1)))), [ar]);
  const weekdays = useMemo(() => Array.from({ length: 7 }, (_, d) => new Intl.DateTimeFormat(ar ? "ar-EG" : "en-GB", { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2023, 0, 1 + d)))), [ar]);

  useEffect(() => {
    if (chooser === "year") yearListRef.current?.querySelector("[data-selected]")?.scrollIntoView({ block: "center" });
  }, [chooser]);

  const lead = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const cells: (number | null)[] = [...Array<null>(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];

  const shift = (delta: number) => {
    const next = new Date(Date.UTC(year, month + delta, 1));
    setYear(next.getUTCFullYear());
    setMonth(next.getUTCMonth());
  };
  const label = value ? value.split("-").reverse().join(" / ") : "";

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        id={id ?? autoId}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => { setOpen((v) => !v); setChooser(null); }}
        dir="ltr"
        className={cn("flex min-h-14 w-full items-center justify-between gap-sm rounded-lg border bg-surface px-md text-body focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus", value ? "text-fg" : "text-fg-muted", className)}
      >
        <span>{label || placeholder}</span>
        <CalendarIcon size={18} className="text-fg-muted" />
      </button>
        <FloatingMenu open={open} onClose={() => { setOpen(false); setChooser(null); }} anchorRef={boxRef} role="dialog" aria-label={ar ? "اختر تاريخ الميلاد" : "Choose your birthday"} returnFocus={false} className="w-[19.5rem] max-w-[calc(100vw-2rem)] p-md">
        <div dir="ltr">
          <div className="mb-sm flex items-center gap-1">
            <button type="button" aria-label={ar ? "الشهر السابق" : "Previous month"} onClick={() => shift(-1)} className="grid size-8 shrink-0 place-items-center rounded-md hover:bg-surface-2"><ChevronLeftIcon size={16} /></button>
            <button type="button" aria-expanded={chooser === "month"} onClick={() => setChooser(chooser === "month" ? null : "month")} className={cn(chip, "flex-[3]")}>
              <span className="truncate">{monthNames[month]}</span><ChevronDownIcon size={14} className={cn("shrink-0 text-fg-muted transition-transform", chooser === "month" && "rotate-180")} />
            </button>
            <button type="button" aria-expanded={chooser === "year"} onClick={() => setChooser(chooser === "year" ? null : "year")} className={cn(chip, "flex-[2]")}>
              <span>{year}</span><ChevronDownIcon size={14} className={cn("shrink-0 text-fg-muted transition-transform", chooser === "year" && "rotate-180")} />
            </button>
            <button type="button" aria-label={ar ? "الشهر التالي" : "Next month"} onClick={() => shift(1)} className="grid size-8 shrink-0 place-items-center rounded-md hover:bg-surface-2"><ChevronRightIcon size={16} /></button>
          </div>
          {chooser === "month" ? (
            <div className="grid h-60 grid-cols-3 content-start gap-1" role="listbox" aria-label={ar ? "الشهر" : "Month"}>
              {monthNames.map((name, m) => (
                <button key={name} type="button" role="option" aria-selected={m === month} onClick={() => { setMonth(m); setChooser(null); }} className={cn(item, "px-1", m === month && itemOn)}>{name}</button>
              ))}
            </div>
          ) : chooser === "year" ? (
            <div ref={yearListRef} className="flex h-60 flex-col gap-1 overflow-y-auto" role="listbox" aria-label={ar ? "السنة" : "Year"}>
              {years.map((y) => (
                <button key={y} type="button" role="option" aria-selected={y === year} data-selected={y === year ? "" : undefined} onClick={() => { setYear(y); setChooser(null); }} className={cn(item, "shrink-0", y === year && itemOn)}>{y}</button>
              ))}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-7 text-center text-label text-fg-muted">{weekdays.map((w) => <span key={w} className="py-1">{w}</span>)}</div>
              <div className="grid grid-cols-7 text-center">
                {cells.map((day, i) => {
                  if (day === null) return <span key={`b${i}`} />;
                  const iso = toIso(year, month, day);
                  const disabled = iso > max;
                  return (
                    <button
                      key={iso}
                      type="button"
                      disabled={disabled}
                      aria-pressed={iso === value}
                      onClick={() => { onChange(iso); setOpen(false); }}
                      className={cn("m-0.5 grid h-9 place-items-center rounded-md text-body", iso === value ? "bg-accent-solid font-bold text-on-accent" : "text-fg hover:bg-surface-2", disabled && "cursor-not-allowed text-fg-muted opacity-40 hover:bg-transparent")}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>
            </>
          )}
          <div className="mt-sm flex items-center justify-between text-label font-medium text-accent">
            <button type="button" onClick={() => { onChange(""); setOpen(false); }} className="hover:underline">{ar ? "مسح" : "Clear"}</button>
            <button type="button" onClick={() => { setYear(Number(max.slice(0, 4))); setMonth(Number(max.slice(5, 7)) - 1); }} className="hover:underline">{ar ? "اليوم" : "Today"}</button>
          </div>
        </div>
        </FloatingMenu>
    </div>
  );
}
