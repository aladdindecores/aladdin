import { beforeEach, describe, expect, it, vi } from "vitest";
import { PAYMENT_SETTINGS_START } from "@/lib/marketplace/payment-settings";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), revalidate: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("@/lib/supabase/server", () => ({ getServerSupabase: async () => ({ rpc: mocks.rpc }) }));

import { ar } from "@/lib/i18n/messages/ar";
import { en } from "@/lib/i18n/messages/en";
import { requirementFor } from "@/lib/permissions/admin";
import { savePaymentSettingsAction } from "./marketplace-payment-settings";

beforeEach(() => {
  mocks.rpc.mockReset();
  mocks.revalidate.mockReset();
  mocks.rpc.mockResolvedValue({ data: 2, error: null });
});

describe("savePaymentSettingsAction", () => {
  it("saves a valid document over the version it was read from", async () => {
    expect(await savePaymentSettingsAction(PAYMENT_SETTINGS_START, 1, "the accountant asked")).toEqual({ ok: true, code: "marketplacePayments.saved" });
    expect(mocks.rpc).toHaveBeenCalledWith("admin_marketplace_payment_settings_save", {
      p_settings: PAYMENT_SETTINGS_START,
      p_expected_version: 1,
      p_reason: "the accountant asked",
    });
    expect(mocks.revalidate).toHaveBeenCalledWith("/admin/marketplace/payments");
  });

  it("never sends an invalid document to the database", async () => {
    expect(await savePaymentSettingsAction({ ...PAYMENT_SETTINGS_START, hold_days: 61 }, 1, "why")).toEqual({ ok: false, code: "marketplacePayments.errors.invalid" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it.each([
    [{ code: "42501", message: "permission marketplace_payments.manage is required" }, "forbidden"],
    [{ code: "22023", message: "stale settings" }, "stale"],
    [{ code: "22023", message: "a reason of 3-500 characters is required" }, "reason"],
    [{ code: "22023", message: "no changes" }, "unchanged"],
    [{ code: "22023", message: "invalid payment settings: hold_days" }, "invalid"],
    [{ code: "57P01", message: "down" }, "unavailable"],
  ])("maps %o to %s and refreshes nothing", async (error, code) => {
    mocks.rpc.mockResolvedValue({ data: null, error });
    expect(await savePaymentSettingsAction(PAYMENT_SETTINGS_START, 1, "why")).toEqual({ ok: false, code: `marketplacePayments.errors.${code}` });
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });

  it("guards the page with marketplace_payments.view", () => {
    expect(requirementFor("/admin/marketplace/payments")).toBe("marketplace_payments.view");
  });

  it("has a name for every setting and a message for every result, in both languages", () => {
    for (const { marketplacePayments: m } of [ar, en]) {
      expect(Object.keys(m.fields).sort()).toEqual(Object.keys(PAYMENT_SETTINGS_START).sort());
      expect(m.saved).toBeTruthy();
      expect(Object.keys(m.errors).sort()).toEqual(["forbidden", "invalid", "reason", "stale", "unavailable", "unchanged"]);
    }
  });
});
