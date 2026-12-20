import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const state = vi.hoisted(() => ({
  active: null as null | { organizationId: string; capabilities: string[] },
  org: {} as Record<string, unknown>,
  profile: { phone_e164: null, phone_verified_at: null } as Record<string, unknown>,
  email: "owner@b.test" as string | null,
  identity: { locked: false } as null | { locked: boolean },
  storedEmail: "shop@b.test" as string | null,
}));

vi.mock("@/lib/supabase/server", () => ({
  getServerSupabase: async () => ({
    from: (table: string) => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: table === "profiles" ? state.profile : state.org, error: null }) }) }),
    }),
  }),
}));
vi.mock("@/server/queries/request-workspace", () => ({ loadRequestWorkspaceContext: async () => ({ active: state.active }) }));
vi.mock("@/server/auth/session", () => ({ getCurrentUser: async () => ({ id: "u1", email: state.email }) }));
vi.mock("@/server/queries/organization-image", () => ({ loadOrganizationImageUrl: async () => "/logo" }));
vi.mock("@/server/queries/organization-governance", () => ({ loadIdentityState: async () => state.identity }));
vi.mock("@/server/queries/contacts", () => ({
  getOwnOrganizationContact: async () => ({
    phone_e164: "+201012345678", whatsapp_e164: "+201100000000", contact_email: state.storedEmail,
    show_phone: true, show_whatsapp: false, show_email: true,
  }),
}));

import { loadBusinessAccount } from "./business-account";

beforeEach(() => {
  state.active = { organizationId: "org-1", capabilities: ["org.manage"] };
  state.org = { name: "Nile Showroom", name_ar: null, name_en: "Nile Showroom", contact_phone: "+201012345678", contact_email: "shop@b.test" };
  state.profile = { phone_e164: null, phone_verified_at: null };
  state.email = "owner@b.test";
  state.identity = { locked: false };
  state.storedEmail = "shop@b.test";
});

describe("loadBusinessAccount", () => {
  it("is null without an active organization", async () => {
    state.active = null;
    expect(await loadBusinessAccount()).toBeNull();
  });

  it("is null for a member who does not manage the business", async () => {
    state.active = { organizationId: "org-1", capabilities: ["catalog.read"] };
    expect(await loadBusinessAccount()).toBeNull();
  });

  it("gives the owner the business record", async () => {
    expect(await loadBusinessAccount()).toEqual({
      orgId: "org-1", name: "Nile Showroom", nameAr: null, nameEn: "Nile Showroom", logoUrl: "/logo",
      contactPhone: "+201012345678", phoneVerified: false, email: "shop@b.test", nameLocked: false,
      contact: { whatsapp: "+201100000000", email: "shop@b.test", showPhone: true, showWhatsapp: false, showEmail: true },
    });
  });

  it("files an older name, with no translations, in the field of its language", async () => {
    state.org = { ...state.org, name: "معرض النيل", name_en: null };
    expect(await loadBusinessAccount()).toMatchObject({ nameAr: "معرض النيل", nameEn: null });
  });

  it("keeps the other language's name when only one column is filled", async () => {
    state.org = { ...state.org, name: "Nile Showroom", name_ar: "معرض النيل", name_en: null };
    expect(await loadBusinessAccount()).toMatchObject({ nameAr: "معرض النيل", nameEn: "Nile Showroom" });
  });

  it("shows the business contact e-mail, not the sign-in one", async () => {
    state.email = "me@login.test";
    expect((await loadBusinessAccount())!.email).toBe("shop@b.test");
  });

  it("calls the number confirmed only when it is the owner's verified number", async () => {
    state.profile = { phone_e164: "+201012345678", phone_verified_at: "2026-01-01T00:00:00Z" };
    expect((await loadBusinessAccount())!.phoneVerified).toBe(true);
    state.profile = { phone_e164: "+201199999999", phone_verified_at: "2026-01-01T00:00:00Z" };
    expect((await loadBusinessAccount())!.phoneVerified).toBe(false);
  });

  it("never shows the internal phone-login alias as an e-mail", async () => {
    state.email = "201012345678@craftsman-login.aladdin.invalid";
    state.org = { ...state.org, contact_email: null };
    expect((await loadBusinessAccount())!.email).not.toContain("craftsman-login");
    state.storedEmail = state.email;
    expect((await loadBusinessAccount())!.email).toBeNull();
  });

  it("shows no e-mail when the business stores none", async () => {
    state.org = { ...state.org, contact_email: null };
    state.storedEmail = null;
    expect((await loadBusinessAccount())!.email).toBeNull();
  });

  it("locks the name when the identity state cannot be read", async () => {
    state.identity = null;
    expect((await loadBusinessAccount())!.nameLocked).toBe(true);
  });
});
