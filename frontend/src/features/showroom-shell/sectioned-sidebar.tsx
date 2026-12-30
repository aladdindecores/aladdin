"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ChevronDownIcon, HomeIcon } from "@/components/ui/icons";
import { cn } from "@/lib/ui/cn";
import type { SidebarMode } from "@/lib/ui/sidebar-mode";
import { useSearchWithRecordView } from "./record-view";
import { ShowroomSidebar } from "./sidebar";
import type { ShowroomNavGroup, ShowroomNavItem } from "./navigation";

type IconType = ShowroomNavItem["Icon"];

export type SectionedItem = { href: string; label: string; exact?: boolean };

/** One section of the shared sidebar. A section with one destination is a plain link; more than one expands on a timeline. */
export type SectionedSection = {
  id: string;
  Icon: IconType;
  title: string;
  items: readonly SectionedItem[];
};

/** An icon-rail entry that has no page yet. */
export type SectionedSoon = { id: string; Icon: IconType; title: string };

type Props = {
  initialMode: SidebarMode;
  /** The already-localized sections, in the order the account lists them. */
  sections: readonly SectionedSection[];
  /** The top "Home" link (also first in the rail unless `railOrder` says otherwise). */
  home?: { href: string; label: string };
  /** Icon-rail order by section id; "home" is the home link. Defaults to home then the sections. */
  railOrder?: readonly string[];
  /** Rail entries without a page, shown dimmed. */
  soon?: readonly SectionedSoon[];
  /** Section ids that only list in the open sidebar while they are the selected section (rail-only doors). */
  railOnly?: readonly string[];
  /** The search groups the header searches (kept in step with the sections by the caller). */
  groups: readonly ShowroomNavGroup[];
  footerCard?: ReactNode;
  pointsHref?: string;
  capabilities?: readonly string[];
  ariaShortcuts?: string;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  /** Picks the current item's href when plain path matching is not enough (e.g. `?view=` items). */
  locate?: (pathname: string, search: string) => string | null;
};

const pathOf = (href: string) => href.split(/[?#]/)[0] ?? href;

/**
 * The one sidebar every account uses: an icon rail, collapsible sections with a timeline, the brand,
 * a footer card and sign-out (all inside {@link ShowroomSidebar}). Each account only supplies its own sections.
 */
export function SectionedSidebar({
  initialMode,
  sections,
  home,
  railOrder,
  soon = [],
  railOnly = [],
  groups,
  footerCard,
  pointsHref,
  capabilities,
  ariaShortcuts = "Shortcuts",
  mobileOpen,
  onCloseMobile,
  locate,
}: Props) {
  const pathname = usePathname();
  const search = useSearchWithRecordView(pathname, useSearchParams()?.toString() ?? "");
  // A pick belongs to the page it was made on; elsewhere the page's own section is the open one.
  const [pick, setPick] = useState<{ at: string; id: string; open: boolean } | null>(null);

  const all = sections.flatMap((s) => s.items.map((item) => ({ section: s.id, item })));
  // The longest matching path owns the location (so /x/projects/1 highlights "Projects", not "Overview").
  let best: { section: string; item: SectionedItem } | null = null;
  for (const entry of all) {
    const path = pathOf(entry.item.href);
    const hit = pathname === path || (!entry.item.exact && path !== "/" && pathname.startsWith(`${path}/`));
    if (hit && (!best || path.length > pathOf(best.item.href).length)) best = entry;
  }
  const located = locate ? locate(pathname, search) : undefined;
  if (located !== undefined) best = all.find((e) => e.item.href === located) ?? null;
  const currentHref = best?.item.href ?? null;
  const own = best?.section ?? null;
  const selected = pick && pick.at === pathname ? pick.id : own;
  const open = pick && pick.at === pathname ? pick.open : true;
  const choose = (id: string) => setPick({ at: pathname, id, open: id === selected ? !open : true });
  const select = (id: string) => setPick({ at: pathname, id, open: true });
  // Sections keep their natural order; picking or hovering one only opens it, it never moves.
  const ordered = sections.filter((s) => !railOnly.includes(s.id) || selected === s.id);
  const atHome = home ? pathname === home.href : false;
  const order = railOrder ?? [...(home ? ["home"] : []), ...sections.map((s) => s.id)];

  const row = (active: boolean) =>
    cn(
      "flex min-h-10 w-full items-center gap-2 rounded-md border px-3 py-1.5 text-body font-semibold transition-colors",
      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
      active ? "border-[var(--warm-sand,currentColor)] bg-shell-active text-shell-active-fg" : "border-transparent text-shell-fg hover:bg-shell-2",
    );

  const rail = (className: string) => (
    <IconColumn
      order={order}
      sections={sections}
      soon={soon}
      home={home}
      atHome={atHome}
      selected={selected}
      onPick={select}
      label={ariaShortcuts}
      className={className}
    />
  );

  const list = (narrow: boolean, peek: () => void) =>
    narrow ? (
      <div onMouseEnter={peek}>
        <IconColumn
          order={order}
          sections={sections}
          soon={soon}
          home={home}
          atHome={atHome}
          selected={selected}
          onPick={(id) => { select(id); peek(); }}
          label={ariaShortcuts}
          className=""
        />
      </div>
    ) : (
      <ul className="flex flex-col gap-0.5">
        {home ? (
          <li>
            <Link href={home.href} aria-current={atHome ? "page" : undefined} className={row(atHome)}>
              <HomeIcon size={17} />
              {home.label}
            </Link>
          </li>
        ) : null}
        {ordered.map(({ id, Icon, items, title }) => {
          if (items.length === 1) {
            const only = items[0]!;
            const active = currentHref === only.href;
            return (
              <li key={id}>
                <Link href={only.href} aria-current={active ? "page" : undefined} className={row(active)}>
                  <Icon size={17} />
                  {title}
                </Link>
              </li>
            );
          }
          const expanded = id === selected && open;
          return (
            <li key={id}>
              <button type="button" onClick={() => choose(id)} aria-expanded={expanded} className={cn(row(false), expanded && "text-shell-fg")}>
                <Icon size={17} />
                <span className="flex-1 text-start">{title}</span>
                <ChevronDownIcon size={15} className={cn("transition-transform", expanded && "rotate-180")} />
              </button>
              {expanded ? <Timeline items={items} currentHref={currentHref} /> : null}
            </li>
          );
        })}
      </ul>
    );

  return (
    <ShowroomSidebar
      initialMode={initialMode}
      mobileOpen={mobileOpen}
      onCloseMobile={onCloseMobile}
      groups={groups}
      capabilities={capabilities}
      pointsHref={pointsHref}
      footerCard={footerCard}
      renderNav={list}
      rail={rail("max-h-full w-12 shrink-0 self-start overflow-y-auto rounded-pill border border-shell-line [scrollbar-width:none]")}
    />
  );
}

/** A section's destinations on a timeline: one line through the centre of a ring per destination. */
function Timeline({ items, currentHref }: { items: readonly SectionedItem[]; currentHref: string | null }) {
  return (
    <ul className="mb-1 ms-4">
      {items.map((item, index) => {
        const current = currentHref === item.href;
        return (
          <li key={item.href} className="group relative">
            {/* 2px line at 4..6px and a 10px ring at 0..10px share the same centre; the line stops at the end rings. */}
            <span
              aria-hidden="true"
              className={cn(
                "absolute start-1 w-0.5 bg-[var(--muted-terracotta,currentColor)] opacity-50",
                index === 0 ? "top-1/2" : "top-0",
                index === items.length - 1 ? "bottom-1/2" : "bottom-0",
              )}
            />
            <span
              aria-hidden="true"
              className={cn(
                "absolute start-0 top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-pill border-2 transition-colors",
                current
                  ? "border-[var(--warm-sand,currentColor)] bg-[var(--warm-sand,currentColor)] ring-2 ring-accent"
                  : "border-[var(--muted-terracotta,currentColor)] bg-shell group-hover:bg-[var(--muted-terracotta,currentColor)]",
              )}
            />
            <Link
              href={item.href}
              aria-current={current ? "page" : undefined}
              className={cn(
                "block whitespace-nowrap rounded-sm py-2 pe-2 ps-6 text-label transition-colors",
                current ? "font-semibold text-[var(--warm-sand,currentColor)]" : "font-normal text-shell-fg-muted hover:text-shell-fg",
              )}
            >
              {item.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The icon column: the whole collapsed sidebar, and the rail beside the list when open. Hovering (or
 * tapping) a section's icon opens that section; an entry without a page is shown as "Soon".
 */
function IconColumn({ order, sections, soon, home, atHome, selected, onPick, label, className }: {
  order: readonly string[];
  sections: readonly SectionedSection[];
  soon: readonly SectionedSoon[];
  home?: { href: string; label: string };
  atHome: boolean;
  selected: string | null;
  onPick: (id: string) => void;
  label: string;
  className: string;
}) {
  const box = "grid h-9 w-9 shrink-0 place-items-center rounded-pill focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus";
  const tone = (on: boolean) =>
    on ? "bg-[var(--warm-sand)] text-[var(--muted-terracotta)]" : "text-shell-fg-secondary hover:bg-shell-2 hover:text-shell-fg";

  return (
    <nav aria-label={label} className={cn("flex flex-col items-center gap-2 py-2", className)}>
      {order.map((id) => {
        if (id === "home") {
          if (!home) return null;
          return (
            <Link key={id} href={home.href} aria-label={home.label} title={home.label} className={cn(box, tone(!selected && atHome))}>
              <HomeIcon size={18} />
            </Link>
          );
        }
        const placeholder = soon.find((s) => s.id === id);
        if (placeholder) {
          const { Icon } = placeholder;
          return (
            <span key={id} title={placeholder.title} aria-label={placeholder.title} className={cn(box, "text-shell-fg-secondary opacity-40")}>
              <Icon size={18} />
            </span>
          );
        }
        const section = sections.find((s) => s.id === id);
        if (!section) return null;
        const { Icon, title } = section;
        // A section with a single page (e.g. Settings) is that page: clicking its icon opens it.
        if (section.items.length === 1) {
          return (
            <Link
              key={id}
              href={section.items[0]!.href}
              aria-label={title}
              title={title}
              onMouseEnter={() => onPick(id)}
              className={cn(box, tone(selected === id))}
            >
              <Icon size={18} />
            </Link>
          );
        }
        return (
          <button
            key={id}
            type="button"
            aria-label={title}
            aria-pressed={selected === id}
            onMouseEnter={() => onPick(id)}
            onClick={() => onPick(id)}
            className={cn(box, tone(selected === id))}
          >
            <Icon size={18} />
          </button>
        );
      })}
    </nav>
  );
}
