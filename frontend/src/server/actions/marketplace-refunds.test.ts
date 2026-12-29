import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), revalidate: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("@/lib/supabase/server", () => ({ getServerSupabase: async () => ({ rpc: mocks.rpc }) }));

import { REFUND_ERRORS, REFUND_REASONS, REFUND_TABS } from "@/features/admin/marketplace/refunds-model";
import { ar } from "@/lib/i18n/messages/ar";
import { en } from "@/lib/i18n/messages/en";
import { requirementFor } from "@/lib/permissions/admin";
import { refundExceptionAction, sendRefundAction } from "./marketplace-refunds";

const REFUND = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  mocks.rpc.mockReset().mockResolvedValue({ data: {}, error: null });
  mocks.revalidate.mockReset();
});

describe("refund decisions", () => {
  it("records the trimmed transfer number, and closes a refund of nothing without one", async () => {
    expect(await sendRefundAction(REFUND, "  IPN-77 ")).toEqual({ ok: true });
    await sendRefundAction(REFUND, null);
    expect(mocks.rpc.mock.calls).toEqual([
      ["admin_marketplace_refund_send", { p_refund_id: REFUND, p_reference: "IPN-77" }],
      ["admin_marketplace_refund_send", { p_refund_id: REFUND }],
    ]);
    expect(mocks.revalidate).toHaveBeenCalledWith("/admin/marketplace/refunds");
  });

  it("never takes a blank number for 'nothing to send', nor an exception without a reason", async () => {
    expect(await sendRefundAction(REFUND, "  ")).toEqual({ ok: false, code: "reference_required" });
    expect(await refundExceptionAction(REFUND, true, null, " x ")).toEqual({ ok: false, code: "reason_required" });
    expect(await refundExceptionAction(REFUND, true, "buyer" as never, "Promised")).toEqual({ ok: false, code: "unexpected" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("sends the exception as it was chosen", async () => {
    await refundExceptionAction(REFUND, true, "seller", " Promised ");
    expect(mocks.rpc).toHaveBeenCalledWith("admin_marketplace_refund_exception", { p_refund_id: REFUND, p_full: true, p_bearer: "seller", p_reason: "Promised" });
  });

  it.each([
    [{ code: "23514", message: "mp:refund_not_lower" }, "refund_not_lower"],
    [{ code: "42501", message: "denied" }, "not_permitted"],
    [{ code: "57P01", message: "down" }, "unexpected"],
  ])("maps %o to %s and refreshes nothing", async (error, code) => {
    mocks.rpc.mockResolvedValue({ data: null, error });
    expect(await sendRefundAction(REFUND, "IPN-77")).toEqual({ ok: false, code });
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });

  it("opens the page for the payouts permission only and has every text in both languages", () => {
    expect(requirementFor("/admin/marketplace/refunds")).toBe("marketplace_payouts.manage");
    for (const { marketplaceRefunds: m } of [ar, en]) {
      expect(Object.keys(m.errors).sort()).toEqual([...REFUND_ERRORS].sort());
      expect(Object.keys(m.reasons).sort()).toEqual([...REFUND_REASONS].sort());
      expect(Object.keys(m.tabs).sort()).toEqual([...REFUND_TABS].sort());
    }
  });
});
