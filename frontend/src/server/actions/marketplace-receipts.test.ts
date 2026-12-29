import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), revalidate: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("@/lib/supabase/server", () => ({ getServerSupabase: async () => ({ rpc: mocks.rpc }) }));

import { RECEIPT_ERRORS, RECEIPT_TABS } from "@/features/admin/marketplace/receipts-model";
import { ar } from "@/lib/i18n/messages/ar";
import { en } from "@/lib/i18n/messages/en";
import { requirementFor } from "@/lib/permissions/admin";
import { refundOrderAction, reviewReceiptAction } from "./marketplace-receipts";

const ORDER = "11111111-1111-4111-8111-111111111111";
const PROOF = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  mocks.rpc.mockReset().mockResolvedValue({ data: {}, error: null });
  mocks.revalidate.mockReset();
});

describe("receipt decisions", () => {
  it.each([true, false])("sends the answer %s for the receipt that was on screen", async (received) => {
    expect(await reviewReceiptAction(ORDER, PROOF, received)).toEqual({ ok: true });
    expect(mocks.rpc).toHaveBeenCalledWith("admin_marketplace_receipt_review", { p_order_id: ORDER, p_proof_id: PROOF, p_received: received });
    expect(mocks.revalidate).toHaveBeenCalledWith("/admin/marketplace/receipts");
  });

  it("records a refund with its trimmed reference, and 'no transfer' without one", async () => {
    await refundOrderAction(ORDER, "  IPN-77 ");
    await refundOrderAction(ORDER, null);
    expect(mocks.rpc.mock.calls.map((c) => c[1])).toEqual([{ p_order_id: ORDER, p_sent: true, p_reference: "IPN-77" }, { p_order_id: ORDER, p_sent: false }]);
  });

  it("never takes a blank reference for 'no transfer'", async () => {
    expect(await refundOrderAction(ORDER, "  ")).toEqual({ ok: false, code: "reference_required" });
    expect(await reviewReceiptAction("x", PROOF, true)).toEqual({ ok: false, code: "unexpected" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it.each([
    [{ code: "23514", message: "mp:proof_not_reviewable" }, "proof_not_reviewable"],
    [{ code: "42501", message: "mp:not_permitted" }, "not_permitted"],
    [{ code: "42501", message: "denied" }, "not_permitted"],
    [{ code: "57P01", message: "down" }, "unexpected"],
  ])("maps %o to %s and refreshes nothing", async (error, code) => {
    mocks.rpc.mockResolvedValue({ data: null, error });
    expect(await reviewReceiptAction(ORDER, PROOF, true)).toEqual({ ok: false, code });
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });

  it("opens the page for either permission and has every text in both languages", () => {
    expect(requirementFor("/admin/marketplace/receipts")).toEqual(["marketplace_receipts.review", "marketplace_payouts.manage"]);
    for (const { marketplaceReceipts: m } of [ar, en]) {
      expect(Object.keys(m.errors).sort()).toEqual([...RECEIPT_ERRORS].sort());
      for (const block of [m.tabs, m.hints, m.empty]) expect(Object.keys(block).sort()).toEqual([...RECEIPT_TABS].sort());
    }
  });
});
