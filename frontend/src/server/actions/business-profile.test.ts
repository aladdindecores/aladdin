import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BusinessAccount } from "@/server/queries/business-account";

vi.mock("server-only", () => ({}));
const rpc = vi.fn(async (..._args: unknown[]) => ({ error: null }));
const state = vi.hoisted(() => ({ account: null as unknown }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ getServerSupabase: async () => ({ rpc }) }));
vi.mock("@/server/queries/business-account", () => ({ loadBusinessAccount: async () => state.account }));

import { saveBusinessEmailAction, saveBusinessNameAction, saveBusinessPhoneAction } from "./business-profile";

const ACCOUNT: BusinessAccount = {
  orgId: "org-1", name: "Nile", nameAr: null, nameEn: "Nile", logoUrl: null,
  contactPhone: "+201012345678", phoneVerified: false, email: "owner@b.test", emailIsAccount: true, nameLocked: false,
  contact: { whatsapp: "+201100000000", email: "shop@b.test", showPhone: true, showWhatsapp: false, showEmail: true },
};
const contact = (patch: Record<string, unknown>) => ({
  p_org_id: "org-1", p_phone_e164: "+201012345678", p_whatsapp_e164: "+201100000000", p_contact_email: "shop@b.test",
  p_show_phone: true, p_show_whatsapp: false, p_show_email: true, ...patch,
});

beforeEach(() => {
  rpc.mockClear();
  state.account = ACCOUNT;
});

describe("business profile writers", () => {
  it("changes the number and leaves WhatsApp, e-mail and visibility as they were", async () => {
    expect(await saveBusinessPhoneAction("+201112223334")).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith("organization_contact_set", contact({ p_phone_e164: "+201112223334" }));
  });

  it("refuses a landline without writing", async () => {
    expect(await saveBusinessPhoneAction("+20225555555")).toEqual({ ok: false, code: "onboarding.error.mobileRequired" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("writes both names through the database's own writer", async () => {
    expect(await saveBusinessNameAction({ ar: "  ", en: "New Name" })).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith("organization_name_set", { p_org_id: "org-1", p_name_ar: "", p_name_en: "New Name" });
  });

  it("needs at least one name, and none for a verified business", async () => {
    expect((await saveBusinessNameAction({ ar: "", en: " " })).code).toBe("onboarding.error.businessNameRequired");
    state.account = { ...ACCOUNT, nameLocked: true };
    expect((await saveBusinessNameAction({ ar: "", en: "New" })).ok).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("changes the business e-mail only when the account has none of its own", async () => {
    expect((await saveBusinessEmailAction("new@b.test")).ok).toBe(false);
    state.account = { ...ACCOUNT, email: "shop@b.test", emailIsAccount: false };
    expect((await saveBusinessEmailAction("not-an-email")).code).toBe("onboarding.error.contactInvalid");
    expect(rpc).not.toHaveBeenCalled();
    expect(await saveBusinessEmailAction("new@b.test")).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith("organization_contact_set", contact({ p_contact_email: "new@b.test" }));
  });

  it("does nothing for someone who does not manage a business", async () => {
    state.account = null;
    expect((await saveBusinessPhoneAction("+201112223334")).ok).toBe(false);
    expect((await saveBusinessNameAction({ ar: "", en: "New" })).ok).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });
});
