"use client";

import { useState } from "react";
import Link from "next/link";
import { useI18n } from "@/lib/i18n/context";
import { Card, ProgressMeter } from "@/components/ui/primitives";
import type { ProfileCompletion, ProfileCompletionItem } from "@/server/queries/profile-identity";

/**
 * Where each missing item is completed. Every target must be reachable by
 * every caller `my_profile_completion()` can return that item for:
 *
 *   * identity items → `/home/profile`, where a personal account edits its name,
 *     photo and phone;
 *   * professional items → `/home/profile/edit` — only returned for a
 *     professional persona, which always has a Personal workspace;
 *   * organization_setup → `/business/new` (any caller with app access);
 *   * organization_activities → `/b2b/settings` — only returned to a caller
 *     holding org.manage, the capability that page's editor requires.
 *
 * `locality` is kept in the type for the RPC's stable vocabulary but is never
 * returned today (no locality write path exists yet).
 */
export const ITEM_HREF: Record<ProfileCompletionItem, string> = {
  avatar: "/home/profile#identity",
  phone: "/home/profile#phone",
  display_name: "/home/profile#display-name",
  locality: "/home/profile",
  headline: "/home/profile/edit",
  years_experience: "/home/profile#basic",
  activities: "/home/profile#basic",
  bio: "/home/profile/edit",
  // The three organization items open the business settings of the caller's own module; see `itemHref`.
  organization_address: "{module}/settings",
  organization_links: "{module}/settings",
  organization_activities: "{module}/settings",
  organization_setup: "/business/new",
  availability: "/home/profile#availability",
  location: "/home/profile#basic",
  portfolio: "/home/profile#portfolio",
  // Returned only for an Engineer, whose steps are completed on one page.
  governorate: "/home/profile/complete",
  city: "/home/profile/complete",
  specialization: "/home/profile/complete",
  services: "/home/profile/complete",
  work_status: "/home/profile/complete",
  readiness: "/home/profile/complete",
  // A business account's items, completed under its own type URL.
  business_name: "{module}/profile",
  business_logo: "{module}/profile",
  business_phone: "{module}/profile",
  business_address: "{module}/addresses",
};

/**
 * "أكمل حسابك / Complete your profile" — the persistent, NON-GATING checklist
 * driven by `my_profile_completion()` (the authoritative calculation; nothing
 * here re-derives a percentage). Renders nothing at 100%, never blocks the page
 * it sits on, and collapses to a single line on demand.
 */
/** Where a checklist item sends the caller; `settingsRoot` is their module root (`moduleBase()`). */
export const itemHref = (item: ProfileCompletionItem, moduleRoot: string) => ITEM_HREF[item].replace(/^\{module\}/, moduleRoot);

export function CompleteProfileCard({ completion, moduleRoot, aboutVisibility = false }: { completion: ProfileCompletion; moduleRoot: string; /** A tradesperson's card: says the profile is what makes showrooms find them. */ aboutVisibility?: boolean }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(true);

  if (completion.percent >= 100 || completion.missing.length === 0) return null;

  return (
    <Card className="flex flex-col gap-sm">
      <div data-testid="complete-profile-card" className="flex flex-col gap-sm">
        <div className="flex flex-wrap items-start justify-between gap-sm">
          <div className="min-w-0">
            <h2 className="text-title text-fg">{t("completeProfile.title")}</h2>
            <p className="text-label text-fg-secondary">{t(aboutVisibility ? "completeProfile.subtitleVisibility" : "completeProfile.subtitle")}</p>
          </div>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className="shrink-0 rounded-sm px-2 py-1 text-label font-medium text-fg-secondary hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          >
            {open ? t("completeProfile.collapse") : t("completeProfile.expand")}
          </button>
        </div>
        <ProgressMeter value={completion.percent} label={t("completeProfile.title")} />
        <p className="text-label text-fg-muted" data-testid="complete-profile-percent">
          {t("completeProfile.percent", { percent: completion.percent })}
        </p>
        {open ? (
          <ul className="flex flex-col gap-1.5" data-testid="complete-profile-missing">
            {completion.missing.map((item) => (
              <li key={item}>
                <Link
                  href={itemHref(item, moduleRoot)}
                  className="inline-flex items-center gap-2 text-body font-medium text-accent hover:underline"
                  data-item={item}
                >
                  {t(`completeProfile.missing.${item}`)}
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </Card>
  );
}
