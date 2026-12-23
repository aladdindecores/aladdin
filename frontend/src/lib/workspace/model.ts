import { ownModuleOf, type OwnModulePrefix } from "@/lib/workspace/showroom-routes";

/**
 * The WORK CONTEXT model — "where am I working", never "who am I".
 *
 * A workspace is DERIVED, not stored (there is deliberately no `workspaces`
 * table): Personal = User + Profile, Business = Organization + active Membership.
 * Switching context changes the data scope of the surfaces you see; it never
 * touches `users.primary_account_type`, never adds or removes a membership, and
 * never grants authority — every request still re-checks authentication, active
 * membership, capability, branch scope and RLS.
 *
 * Pure module: no server imports, so the resolution rules are unit-testable.
 */

/** Cookie sentinel for the Personal context (org ids are uuids, so no collision). */
export const PERSONAL_CONTEXT = "personal";

/**
 * The context cookies. They record a PREFERENCE and confer no authority, which is
 * why they can live in a pure module: a forged or stale value can only ever
 * resolve to something the caller already has.
 */
export const ORG_COOKIE = "aladdin-org";
export const BRANCH_COOKIE = "aladdin-branch";

export type Relationship = "owner" | "manager" | "member";

export type WorkspaceEntry =
  | { kind: "personal"; name: string; persona: string | null }
  | {
      kind: "business";
      organizationId: string;
      name: string;
      orgType: string | null;
      relationship: Relationship;
      /**
       * `false` while the organization is still an APPLICATION awaiting Admin approval. Such an organization is a LIMITED internal
       * workspace (profile, settings, draft products): the database - not this flag - withholds every commercial authority. Absent
       * is treated as NOT approved (fail closed).
       */
      isApproved?: boolean;
    };

export type WorkContext = { kind: "personal" } | { kind: "business"; organizationId: string };

export function personalEntry(entries: WorkspaceEntry[]) {
  return entries.find((e): e is Extract<WorkspaceEntry, { kind: "personal" }> => e.kind === "personal");
}

/**
 * Where the caller's own account pages live. A person (an employee included) keeps `/home`; a business-only account's pages
 * are its module's (`/showroom`, `/supplier`, ...). This is the only place that rule is written.
 */
export function accountBaseFor<Base extends string>(entries: WorkspaceEntry[], module: Base): Base | "/home" {
  return personalEntry(entries) ? "/home" : module;
}

export function businessEntries(entries: WorkspaceEntry[]) {
  return entries.filter(
    (e): e is Extract<WorkspaceEntry, { kind: "business" }> => e.kind === "business",
  );
}

/**
 * One login, one business (owner decision 2026-12-19). A business account IS the business: its owner gets no Personal
 * workspace, so landing, account pages and shells treat it as business-only. A member stays a person who works in one
 * business. The database refuses a second business; for an older row that has two, the approved one is kept.
 */
export function oneAccountEntries(entries: WorkspaceEntry[]): WorkspaceEntry[] {
  const business = approvedFirst(businessEntries(entries))[0];
  if (!business) return entries;
  if (businessEntries(entries).some((b) => b.relationship === "owner")) {
    return [approvedFirst(businessEntries(entries).filter((b) => b.relationship === "owner"))[0]!];
  }
  const personal = personalEntry(entries);
  return personal ? [personal, business] : [business];
}

/**
 * The caller's SELECTED work context, honoring the cookie only when it names a
 * context they genuinely have. A stale cookie (membership since suspended or
 * revoked, or a Personal context that no longer exists) resolves safely rather
 * than failing: Personal when usable, otherwise a valid active organization,
 * otherwise null (the caller has no usable workspace at all).
 */
export function resolveWorkContext(
  entries: WorkspaceEntry[],
  cookieValue: string | undefined,
): WorkContext | null {
  const personal = personalEntry(entries);
  const businesses = businessEntries(entries);

  if (cookieValue === PERSONAL_CONTEXT && personal) return { kind: "personal" };
  const named = cookieValue ? businesses.find((b) => b.organizationId === cookieValue) : undefined;
  if (named) return { kind: "business", organizationId: named.organizationId };

  if (personal) return { kind: "personal" };
  const first = approvedFirst(businesses)[0];
  if (first) return { kind: "business", organizationId: first.organizationId };
  return null;
}

/**
 * Deterministic landing. Platform authority wins outright (it is granted by
 * admin_role_assignments via admin_my_access(), never by an account type). Otherwise the caller lands in
 * the work context they selected; a business-only identity therefore reaches /b2b
 * and never a fake, empty Personal home, and a personal identity never lands in
 * the Sales cockpit.
 *
 * `/home` is also the account-safe fallback for a caller with no usable workspace
 * (for example after their only membership was revoked) — that page renders a
 * clear state rather than bouncing, so there is no redirect loop.
 */
export function landingFor(
  context: WorkContext | null,
  isPlatformStaff: boolean,
  orgType: string | null = null,
): "/admin" | "/showroom/home" | OwnModulePrefix | "/home" {
  if (isPlatformStaff) return "/admin";
  return context?.kind === "business" ? businessHomeFor(orgType) : "/home";
}

/** Where a business workspace opens: each business account has its own module (ADR-0045); an organization of no known type opens the account-safe /home. */
export function businessHomeFor(orgType: string | null | undefined): "/showroom/home" | OwnModulePrefix | "/home" {
  const own = ownModuleOf(orgType);
  if (own) return own;
  return orgType === "showroom_dealer" ? "/showroom/home" : "/home";
}

/** The one page of a business account that shows its approval status and Verified badge. */
export function verificationHrefFor(orgType: string | null | undefined): string {
  const home = businessHomeFor(orgType);
  if (home === "/showroom/home") return "/showroom/verification";
  return home === "/home" ? home : `${home}/verification`;
}

/**
 * The organization a B2B route should render for. B2B surfaces are business by
 * definition, so a Personal selection does not bounce the caller out of a link
 * they followed — it simply falls through to a valid organization. Returns null
 * when the caller has no active membership at all.
 */
export function resolveActiveBusinessId(
  entries: WorkspaceEntry[],
  cookieValue: string | undefined,
): string | null {
  const businesses = businessEntries(entries);
  const named = cookieValue ? businesses.find((b) => b.organizationId === cookieValue) : undefined;
  return named?.organizationId ?? approvedFirst(businesses)[0]?.organizationId ?? null;
}

/** Approved organizations come before pending applications, so an approved business stays the default workspace. */
export function approvedFirst<T extends { isApproved?: boolean }>(businesses: T[]): T[] {
  return [...businesses].sort((a, b) => Number(b.isApproved === true) - Number(a.isApproved === true));
}
