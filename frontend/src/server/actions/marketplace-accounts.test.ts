import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), revalidate: vi.fn(), authorize: vi.fn(), verify: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("@/lib/supabase/server", () => ({ getServerSupabase: async () => ({ rpc: mocks.rpc }) }));
vi.mock("@/server/media/limits", () => ({ imageMaxBytes: async () => 1000 }));
vi.mock("@/server/storage/media", () => ({ authorizeMediaUpload: mocks.authorize, verifyPendingMedia: mocks.verify }));

import { requirementFor } from "@/lib/permissions/admin";
import { confirmDebtReceiptAction, payShowroomAction, requestDebtReceiptUploadAction, reviewDebtReceiptAction, savePayoutAccountAction } from "./marketplace-accounts";

const ORG = "11111111-1111-4111-8111-111111111111";
const ID = "22222222-2222-4222-8222-222222222222";
const KEY = `proofs/${ORG}/${ID}.png`;

beforeEach(() => {
  mocks.rpc.mockReset().mockResolvedValue({ data: {}, error: null });
  mocks.revalidate.mockReset();
  mocks.authorize.mockReset().mockResolvedValue({ provider: "r2" });
  mocks.verify.mockReset().mockResolvedValue(undefined);
});

describe("showroom accounts", () => {
  it("opens the admin page for the payouts permission only", () => {
    expect(requirementFor("/admin/marketplace/accounts")).toBe("marketplace_payouts.manage");
  });
  it("records a payout with its trimmed reference; zero needs none", async () => {
    expect(await payShowroomAction(ORG, 9310, " IP-1 ", ID)).toEqual({ ok: true });
    expect(mocks.rpc).toHaveBeenCalledWith("admin_marketplace_payout", { p_organization_id: ORG, p_amount: 9310, p_reference: "IP-1", p_key: ID });
    expect(await payShowroomAction(ORG, 0, "", ID)).toEqual({ ok: true });
    mocks.rpc.mockClear();
    expect(await payShowroomAction(ORG, 9310, " ", ID)).toEqual({ ok: false, code: "reference_required" });
    expect(await payShowroomAction(ORG, -1, "IP-1", ID)).toEqual({ ok: false, code: "unexpected" });
    expect(await payShowroomAction(ORG, Number.NaN, "IP-1", ID)).toEqual({ ok: false, code: "unexpected" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("reports a changed amount and refreshes nothing", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "23514", message: "mp:amount_changed" } });
    expect(await payShowroomAction(ORG, 9310, "IP-1", ID)).toEqual({ ok: false, code: "amount_changed" });
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
  it("sends the review and the account", async () => {
    await reviewDebtReceiptAction(ID, false);
    expect(mocks.rpc).toHaveBeenLastCalledWith("admin_marketplace_debt_review", { p_settlement_id: ID, p_received: false });
    await savePayoutAccountAction(ORG, " a@instapay ", " Me ");
    expect(mocks.rpc).toHaveBeenLastCalledWith("marketplace_seller_payout_account_save", { p_organization_id: ORG, p_address: "a@instapay", p_name: "Me" });
    expect(await savePayoutAccountAction(ORG, "a", "Me")).toEqual({ ok: false, code: "instapay_address_required" });
  });
  it("uploads through the media service, and confirms only a checked file of the same receipt", async () => {
    mocks.rpc.mockResolvedValue({ data: { proof_id: ID, object_key: KEY }, error: null });
    expect(await requestDebtReceiptUploadAction(ORG, "image/png", 500)).toMatchObject({ ok: true, proofId: ID, objectKey: KEY });
    expect(await requestDebtReceiptUploadAction(ORG, "image/png", 5000)).toEqual({ ok: false, code: "file_too_large" });
    expect(await requestDebtReceiptUploadAction(ORG, "application/pdf", 500)).toEqual({ ok: false, code: "image_type_invalid" });
    expect(await confirmDebtReceiptAction(ID, KEY, 490)).toEqual({ ok: true });
    expect(mocks.rpc).toHaveBeenLastCalledWith("marketplace_seller_debt_receipt_confirm", { p_proof_id: ID, p_amount: 490 });
    mocks.rpc.mockClear();
    expect(await confirmDebtReceiptAction(ORG, KEY, 490)).toEqual({ ok: false, code: "unexpected" });
    mocks.verify.mockRejectedValue(new Error("bad bytes"));
    expect(await confirmDebtReceiptAction(ID, KEY, 490)).toEqual({ ok: false, code: "upload_failed" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
