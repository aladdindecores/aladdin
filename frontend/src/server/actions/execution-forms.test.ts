import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), revalidatePath: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ getServerSupabase: async () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/workspace/module-base", () => ({ moduleBase: async () => "/showroom" }));

import { confirmOrderReceiptAction, markOrderDeliveredAction, reportOrderIssueAction } from "./execution-forms";

const form = (extra: Record<string, string> = {}) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ orderId: "o1", expectedVersion: "4", ...extra })) fd.set(k, v);
  return fd;
};
const args = { p_order_id: "o1", p_expected_version: 4 };

beforeEach(() => {
  mocks.revalidatePath.mockReset();
  mocks.rpc.mockReset().mockResolvedValue({ data: 5, error: null });
});

it("sends each step to its own function and refreshes the order", async () => {
  expect(await markOrderDeliveredAction({ ok: false }, form())).toEqual({ ok: true, code: "execution.flash.orderDelivered" });
  expect(await confirmOrderReceiptAction({ ok: false }, form())).toEqual({ ok: true, code: "execution.flash.orderReceived" });
  expect(await reportOrderIssueAction({ ok: false }, form({ note: " Broken " }))).toEqual({ ok: true, code: "execution.flash.issueReported" });
  expect(mocks.rpc.mock.calls).toEqual([
    ["mark_order_delivered", args], ["confirm_order_receipt", args], ["report_order_issue", { ...args, p_note: "Broken" }],
  ]);
  expect(mocks.revalidatePath).toHaveBeenCalledWith("/showroom/orders/o1");
});

it("refuses a missing or oversized reason before the database is asked", async () => {
  for (const note of ["", "  ", "ab", "x".repeat(1001)])
    expect(await reportOrderIssueAction({ ok: false }, form({ note }))).toEqual({ ok: false, fieldErrors: { note: "execution.validation.issueNote" } });
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it("says so when the other side moved first, and does not guess a missing version", async () => {
  mocks.rpc.mockResolvedValue({ data: null, error: { code: "VC001", message: "order was modified concurrently" } });
  expect(await confirmOrderReceiptAction({ ok: false }, form())).toEqual({ ok: false, code: "execution.errors.conflict" });
  mocks.rpc.mockClear();
  expect(await confirmOrderReceiptAction({ ok: false }, form({ expectedVersion: "" }))).toEqual({ ok: false, code: "states.genericRetry" });
  expect(mocks.rpc).not.toHaveBeenCalled();
});
