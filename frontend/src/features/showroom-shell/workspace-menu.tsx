"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useI18n } from "@/lib/i18n/context";
import { BuildingIcon, ChevronDownIcon, CheckIcon, MapPinIcon, UserIcon } from "@/components/ui/icons";
import { menuItemClass, menuSectionLabelClass, menuSurfaceClass } from "@/components/ui/menu";
import { selectBranch } from "@/server/actions/context";

export type BranchChoice = { id: string; name: string; place: string | null };

/**
 * The business crumb of the Showroom frame. One login, one business: there is nothing to switch to, so it opens only
 * for the branch scope, or for an employee's way back to their own account.
 */
export function ShowroomWorkspaceMenu({ name, branches = [], activeBranchId = null, orgWide = false, accountHref }: {
  name: string;
  /** The business's branches: choosing one narrows the data scope (the server re-checks every read). */
  branches?: BranchChoice[]; activeBranchId?: string | null; orgWide?: boolean;
  /** An employee's own account. Absent for an owner. */
  accountHref?: string;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const chooseBranch = (value: string) => start(async () => { await selectBranch(value); setOpen(false); });
  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const close = (event: MouseEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") { setOpen(false); trigger.current?.focus(); } };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", key); };
  }, [open]);
  const crumb = "flex h-7 min-w-0 max-w-[min(16rem,62vw)] items-center gap-1.5 rounded-sm px-2 text-label font-medium text-fg tablet:max-w-40 desktop:max-w-64";
  if (branches.length <= 1 && !accountHref) {
    return <span data-testid="business-name" className={crumb} title={name}><BuildingIcon size={16} className="shrink-0 text-fg-muted" /><span dir="auto" className="truncate">{name}</span></span>;
  }
  return <div ref={root} className="relative min-w-0">
    <button ref={trigger} type="button" data-testid="business-menu-trigger" aria-haspopup="menu" aria-expanded={open} disabled={pending} onClick={() => setOpen(!open)} className={`${crumb} transition-colors hover:bg-surface-hover disabled:opacity-60`} title={name}>
      <BuildingIcon size={16} className="shrink-0 text-fg-muted" /><span dir="auto" className="truncate">{name}</span><ChevronDownIcon size={14} className="shrink-0" />
    </button>
    {open ? <div role="menu" data-testid="business-menu" aria-label={name} className={`${menuSurfaceClass} absolute start-0 top-full z-popover mt-1 w-64 max-w-[calc(100vw-2rem)] max-h-[60dvh] overflow-y-auto`} onKeyDown={(event) => {
      const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]')];
      const index = items.indexOf(document.activeElement as HTMLElement);
      if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); items[(index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus(); }
      if (event.key === "Tab") setOpen(false);
    }}>
      {branches.length > 1 ? <>
        <p className={`${menuSectionLabelClass} px-3 pb-1 pt-2.5`}>{t("nav.branch")}</p>
        <button type="button" role="menuitem" disabled={pending} className={menuItemClass(activeBranchId === null)} onClick={() => chooseBranch("all")}>
          <MapPinIcon size={16} className="shrink-0" /><span className="truncate">{orgWide ? t("nav.allBranches") : t("nav.allAssignedBranches")}</span>{activeBranchId === null ? <CheckIcon size={16} className="ms-auto shrink-0" /> : null}
        </button>
        {branches.map((b) => <button key={b.id} type="button" role="menuitem" disabled={pending} className={menuItemClass(b.id === activeBranchId)} onClick={() => chooseBranch(b.id)}>
          <MapPinIcon size={16} className="shrink-0" /><span className="flex min-w-0 flex-col"><span className="truncate">{b.name}</span>{b.place ? <span className="truncate text-label text-fg-muted">{b.place}</span> : null}</span>{b.id === activeBranchId ? <CheckIcon size={16} className="ms-auto shrink-0" /> : null}
        </button>)}
      </> : null}
      {accountHref ? <Link role="menuitem" data-testid="member-account-link" href={accountHref} onClick={() => setOpen(false)} className={menuItemClass(false)}><UserIcon size={16} className="shrink-0" />{t("workspace.backToAccount")}</Link> : null}
    </div> : null}
  </div>;
}
