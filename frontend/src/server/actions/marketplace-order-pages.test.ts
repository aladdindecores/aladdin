import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ getServerSupabase: async () => ({ rpc: mocks.rpc }) }));
vi.mock("@/server/storage/media", () => ({ authorizeMediaUpload: vi.fn(), verifyPendingMedia: vi.fn() }));
vi.mock("@/server/media/limits", () => ({ imageMaxBytes: vi.fn() }));

import { sellerOrderActionPageAction } from "./marketplace-order-pages";

const ORDER = "11111111-1111-4111-8111-111111111111";
const sent = () => mocks.rpc.mock.calls.at(-1)?.[1].p_payload;

beforeEach(() => mocks.rpc.mockReset().mockResolvedValue({ data: { id: ORDER, handover_result: { ok: true } }, error: null }));

describe("the showroom hands over an order paid to Aladdin", () => {
  it("sends the code in Latin digits and keeps the answer out of the order", async () => {
    expect(await sellerOrderActionPageAction(ORDER, "mark_delivered", { code: "٤٨٢٧" })).toEqual({ ok: true, order: { id: ORDER } });
    expect(sent()).toEqual({ code: "4827" });
  });

  it.each(["code_wrong", "code_blocked"])("never shows %s as delivered", async (code) => {
    mocks.rpc.mockResolvedValue({ data: { id: ORDER, handover_result: { ok: false, code } }, error: null });
    expect(await sellerOrderActionPageAction(ORDER, "mark_delivered", { code: "1111" })).toEqual({ ok: false, code });
  });

  it("does not spend a try on a half-typed code, and still marks an older order without one", async () => {
    expect(await sellerOrderActionPageAction(ORDER, "mark_delivered", { code: "48" })).toEqual({ ok: false, code: "code_wrong" });
    expect(mocks.rpc).not.toHaveBeenCalled();
    await sellerOrderActionPageAction(ORDER, "mark_delivered", {});
    expect(sent()).toEqual({});
  });

  it("passes only the two known reasons", async () => {
    await sellerOrderActionPageAction(ORDER, "mark_delivery_failed", { reason: "refused" });
    expect(sent()).toEqual({ reason: "refused" });
    expect(await sellerOrderActionPageAction(ORDER, "mark_delivery_failed", { reason: "bored" as never })).toEqual({ ok: false, code: "reason_required" });
  });
});
