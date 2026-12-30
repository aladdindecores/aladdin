import { personalEntry } from "@/lib/workspace/model";
import { resolveBilingualText } from "@/lib/i18n/bilingual";
import { loadBusinessAccount } from "@/server/queries/business-account";
import { SHOWROOM_PENDING_MARKER } from "./navigation";
import { PendingApprovalBanner } from "./pending-banner";
import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { LOCALE_COOKIE, resolveLocale, directionFor } from "@/lib/i18n/config";
import { I18nProvider } from "@/lib/i18n/provider";
import { createTranslator } from "@/lib/i18n/translate";
import { SIDEBAR_MODE_COOKIE, resolveSidebarMode } from "@/lib/ui/sidebar-mode";
import { THEME_COOKIE, resolveTheme, resolveThemePreference } from "@/lib/theme/config";
import { loadAccountIdentity } from "@/server/queries/identity";
import { listNotifications, countUnread } from "@/server/queries/notifications";
import { toNotificationViews } from "@/features/notifications/view-model";
import { moduleBase } from "@/lib/workspace/module-base";
import { ChatMenu, NotificationsMenu } from "@/components/layout/header-panels";
import { countUnreadConversations, listConversations, resolveConversationDisplayContext } from "@/server/queries/chat";
import { toConversationViews } from "@/features/chat/view-model";
import { requireShowroomContext } from "@/features/showroom-shell/context";
import { ShowroomShell } from "@/features/showroom-shell/shell";
import { loadBusinessAddresses } from "@/server/queries/business-addresses";
import { placeLabel } from "@/features/marketplace/addresses/address-model";
import { ShowroomWorkspaceMenu } from "@/features/showroom-shell/workspace-menu";
import { loadMarketplaceSellerStatus } from "@/server/queries/marketplace-seller";
import { MARKETPLACE_REQUEST_ENTITLEMENT, MARKETPLACE_SELL_ENTITLEMENT } from "@/lib/nav/modules";
import { isMarketplacePreviewEnabled } from "@/lib/env";
import { accountBase } from "@/lib/workspace/account-base";

/**
 * The ONE Showroom frame. The suite routes and the finished commerce modules that still live under /b2b
 * (Direct RFQs, quotations, orders, projects, reports, team...) are rendered inside it, so a Showroom user
 * only ever sees one shell, one navigation and one visual language.
 */
export async function ShowroomFrame({ children }: { children: ReactNode }) {
  const { supabase, workspace, org } = await requireShowroomContext();
  const [store, identity, rows, unread, branch, conversationRows, chatUnread, sellerStatus, branchAddresses, mainBranch, ownBase] = await Promise.all([
    cookies(), loadAccountIdentity(),
    listNotifications(supabase, { orgId: org.organizationId }),
    countUnread(supabase, { orgId: org.organizationId }),
    org.activeBranchId
      ? supabase.from("branches").select("address_ar, address_en").eq("organization_id", org.organizationId).eq("id", org.activeBranchId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    // Transaction-linked chat: RFQ, quotation and order pages ask THIS panel to show their conversation.
    listConversations(supabase),
    countUnreadConversations(supabase),
    // Marketplace selling is an ADMIN-GRANTED entitlement of the organization (not a membership capability): the Marketplace
    // group is drawn only for an approved seller. The database re-checks on every seller page and write.
    loadMarketplaceSellerStatus(supabase, org.organizationId),
    // The structured address of every branch: it is what the header and the workspace menu show for a branch.
    loadBusinessAddresses(org.organizationId),
    // The main branch (the oldest active one, the rule the database uses for the selling address): what "All branches" shows as the location.
    supabase.from("branches").select("id").eq("organization_id", org.organizationId).is("deleted_at", null).eq("is_active", true).order("created_at", { ascending: true }).order("id", { ascending: true }).limit(1).maybeSingle(),
    accountBase(),
  ]);
  const baseCapabilities = org.isApproved === true ? org.capabilities : [...org.capabilities, SHOWROOM_PENDING_MARKER];
  // An owner of an approved-as-business showroom that is not an approved seller gets the one "Marketplace approval" item (same rule as the workspace shell);
  // the database re-checks owner authority and eligibility when the request is sent.
  const canAskForApproval = isMarketplacePreviewEnabled() && org.orgType === "showroom_dealer" && org.isApproved === true && org.capabilities.includes("org.manage") && sellerStatus !== "approved";
  const navCapabilities = sellerStatus === "approved" ? [...baseCapabilities, MARKETPLACE_SELL_ENTITLEMENT] : canAskForApproval ? [...baseCapabilities, MARKETPLACE_REQUEST_ENTITLEMENT] : baseCapabilities;
  const chatContexts = conversationRows.length ? await resolveConversationDisplayContext(supabase, conversationRows) : new Map();
  if (branch.error) throw branch.error;
  const locale = resolveLocale(store.get(LOCALE_COOKIE)?.value);
  // The business account is shown by its business name; an employee by their own.
  const business = await loadBusinessAccount().catch(() => null);
  const displayName = business
    ? resolveBilingualText(locale, business.name, business.nameAr, business.nameEn)
    : (locale === "ar" ? identity?.displayNameAr : identity?.displayNameEn) || identity?.displayName || (locale === "ar" ? "حسابي" : "My account");
  const places = new Map(branchAddresses.map((a) => [a.branchId, placeLabel(a, locale)]));
  const legacyLocation = (locale === "ar" ? branch.data?.address_ar : branch.data?.address_en) || branch.data?.address_ar || branch.data?.address_en || null;
  const shownBranchId = org.activeBranchId ?? mainBranch.data?.id ?? null;
  const location = (shownBranchId ? places.get(shownBranchId) : null) || legacyLocation;
  const branchChoices = org.branches.map((b) => ({ id: b.id, name: b.name, place: places.get(b.id) ?? null }));
  return <I18nProvider locale={locale} dir={directionFor(locale)}>
    <ShowroomShell key={org.organizationId} theme={resolveTheme(resolveThemePreference(store.get(THEME_COOKIE)?.value))} sidebarMode={resolveSidebarMode(store.get(SIDEBAR_MODE_COOKIE)?.value)} displayName={displayName} location={location} capabilities={navCapabilities} accountBase={ownBase}
      banner={org.isApproved === true ? undefined : <PendingApprovalBanner title={createTranslator(locale)("showroomPending.title")} body={createTranslator(locale)("showroomPending.body")} linkLabel={createTranslator(locale)("showroomPending.link")} />}
      workspaceSwitch={<ShowroomWorkspaceMenu name={business ? displayName : org.organizationName} accountHref={personalEntry(workspace.entries) ? "/home" : undefined} branches={branchChoices} activeBranchId={org.activeBranchId} orgWide={org.canManageSales || org.capabilities.includes("branch.manage")} />}
      chat={<ChatMenu
        items={toConversationViews(conversationRows, chatContexts, createTranslator(locale), locale, org.organizationId)}
        unreadCount={chatUnread}
        activeOrgId={org.organizationId}
        activeOrgName={org.organizationName}
        currentUserId={identity?.userId ?? null}
      />}
      notifications={<NotificationsMenu items={toNotificationViews(rows, createTranslator(locale), locale, await moduleBase())} unreadCount={unread} orgId={org.organizationId} />}>
      {children}
    </ShowroomShell>
  </I18nProvider>;
}
