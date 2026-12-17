"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ChevronDownIcon } from "@/components/ui/icons";
import { COUNTRY_NAMES } from "@/lib/contact/country-names";
import { FloatingMenu } from "@/components/ui/floating-menu";
import { cn } from "@/lib/ui/cn";

type Option = { iso: string; label: string; search: string };

/** Lower-cases and drops Arabic diacritics / alef variants so a quick, loose typing still lands on the country. */
const fold = (text: string) =>
  text.toLowerCase().normalize("NFKD").replace(/[ً-ٟـ]/g, "").replace(/[إأآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه");

/**
 * A nationality chosen by typing: the box filters the countries as letters are typed, in the page's language and in English
 * either way (typing "egy" or "مص" both reach Egypt), and Arrow Up/Down + Enter pick, Escape closes. Holds an ISO 3166-1 alpha-2
 * code ("" = none), never a name.
 */
export function NationalityPicker({ id, value, onChange, locale, placeholder, className }: { id?: string; value: string; onChange: (iso: string) => void; locale: "ar" | "en"; placeholder: string; className?: string }) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const listId = `${inputId}-list`;
  const boxRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  const options = useMemo<Option[]>(
    () => Object.entries(COUNTRY_NAMES[locale]).map(([iso, label]) => ({ iso, label, search: fold(`${label} ${COUNTRY_NAMES.en[iso] ?? ""} ${COUNTRY_NAMES.ar[iso] ?? ""} ${iso}`) })).sort((a, b) => a.label.localeCompare(b.label, locale)),
    [locale],
  );
  const selected = options.find((o) => o.iso === value)?.label ?? "";
  const q = fold(query.trim());
  const visible = useMemo(() => (q ? options.filter((o) => o.search.includes(q)) : options), [options, q]);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => { if (!boxRef.current?.contains(event.target as Node)) { setOpen(false); setQuery(""); } };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);
  useEffect(() => { document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" }); }, [active, listId]);

  const choose = (iso: string) => { onChange(iso); setOpen(false); setQuery(""); };

  return (
    <div ref={boxRef} className="relative">
      <input
        id={inputId}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        value={open ? query : selected}
        placeholder={open && selected ? selected : placeholder}
        onFocus={() => { setOpen(true); setActive(0); }}
        onChange={(event) => { setQuery(event.target.value); setOpen(true); setActive(0); }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") { event.preventDefault(); setOpen(true); setActive((i) => Math.min(i + 1, visible.length - 1)); }
          else if (event.key === "ArrowUp") { event.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
          else if (event.key === "Enter" && open && visible[active]) { event.preventDefault(); choose(visible[active].iso); }
          else if (event.key === "Escape") { setOpen(false); setQuery(""); }
        }}
        className={cn("min-h-14 w-full rounded-lg border bg-surface px-md pe-10 text-body text-fg placeholder:text-fg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus", className)}
      />
      <ChevronDownIcon size={16} className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-fg-muted" />
      <FloatingMenu open={open} onClose={() => { setOpen(false); setQuery(""); }} anchorRef={boxRef} role="listbox" id={listId} matchAnchorWidth maxHeight={256} returnFocus={false} className="p-1">
          {visible.length === 0 ? <li className="px-3 py-2 text-body text-fg-muted">{locale === "ar" ? "لا توجد نتائج" : "No results"}</li> : null}
          {visible.map((o, i) => (
            <li key={o.iso} id={`${listId}-${i}`} role="option" aria-selected={o.iso === value}>
              <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => choose(o.iso)} onMouseEnter={() => setActive(i)} className={cn("flex w-full items-center rounded-md px-3 py-2 text-start text-body", i === active ? "bg-surface-2" : "", o.iso === value ? "font-semibold text-fg" : "text-fg")}>
                {o.label}
              </button>
            </li>
          ))}
        </FloatingMenu>
    </div>
  );
}
