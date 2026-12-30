import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), revalidate: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("@/lib/supabase/server", () => ({ getServerSupabase: async () => ({ rpc: mocks.rpc }) }));

import { COURIER_ERRORS } from "@/features/marketplace/courier/courier-model";
import { ar } from "@/lib/i18n/messages/ar";
import { en } from "@/lib/i18n/messages/en";
import { isCourierOnly, requirementFor, type AdminAccess } from "@/lib/permissions/admin";
import { assignTripAction, courierCashHandedAction, courierStepAction, newOrderCodeAction, reviewCashAction, saveCourierAction } from "./marketplace-couriers";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const ADMIN = "/admin/marketplace/couriers";

beforeEach(() => {
  mocks.rpc.mockReset().mockResolvedValue({ data: { ok: true }, error: null });
  mocks.revalidate.mockReset();
});

describe("a courier's steps", () => {
  it("sends the code in Latin digits, and only with 'delivered'", async () => {
    expect(await courierStepAction(A, "delivered", "٤٨٢٧")).toEqual({ ok: true });
    await courierStepAction(A, "refused", "4827");
    expect(mocks.rpc.mock.calls).toEqual([
      ["marketplace_courier_step", { p_job_id: A, p_step: "delivered", p_code: "4827" }],
      ["marketplace_courier_step", { p_job_id: A, p_step: "refused" }],
    ]);
    expect(mocks.revalidate).toHaveBeenCalledWith("/courier");
  });

  it("does not spend one of the buyer's five tries on a half-typed code", async () => {
    expect(await courierStepAction(A, "delivered", "48")).toEqual({ ok: false, code: "code_wrong" });
    expect(await courierStepAction(A, "delivered")).toEqual({ ok: false, code: "code_wrong" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it.each([["code_wrong", "code_wrong"], ["code_blocked", "code_blocked"], [undefined, "code_wrong"]])("never reads the answer %s as delivered", async (code, shown) => {
    mocks.rpc.mockResolvedValue({ data: { ok: false, code }, error: null });
    expect(await courierStepAction(A, "delivered", "1111")).toEqual({ ok: false, code: shown });
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });

  it("refuses an unknown step and a malformed trip before the database", async () => {
    expect(await courierStepAction(A, "settle" as never)).toEqual({ ok: false, code: "unexpected" });
    expect(await courierStepAction("x", "refused")).toEqual({ ok: false, code: "unexpected" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it.each([
    [{ code: "23514", message: "mp:attempt_too_early" }, "attempt_too_early"],
    [{ code: "23514", message: "mp:nothing_to_hand" }, "nothing_to_hand"],
    [{ code: "42501", message: "denied" }, "not_permitted"],
    [{ code: "57P01", message: "down" }, "unexpected"],
  ])("maps %o to %s", async (error, code) => {
    mocks.rpc.mockResolvedValue({ data: null, error });
    expect(await courierCashHandedAction()).toEqual({ ok: false, code });
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
});

describe("an admin's decisions about couriers", () => {
  it("assigns an order or a return, reviews cash and makes a new code", async () => {
    await assignTripAction(A, null, B);
    await assignTripAction(A, B, B);
    await reviewCashAction(A, false);
    await newOrderCodeAction(A);
    expect(mocks.rpc.mock.calls).toEqual([
      ["admin_marketplace_trip_assign", { p_order_id: A, p_return_id: null, p_courier: B }],
      ["admin_marketplace_trip_assign", { p_order_id: A, p_return_id: B, p_courier: B }],
      ["admin_marketplace_cash_review", { p_handover_id: A, p_received: false }],
      ["admin_marketplace_order_code_new", { p_order_id: A }],
    ]);
    expect(mocks.revalidate).toHaveBeenCalledTimes(4);
    expect(mocks.revalidate).toHaveBeenCalledWith(ADMIN);
  });

  it("saves the phone in international form, or none", async () => {
    await saveCourierAction(A, " Karim ", "01012345678", true);
    await saveCourierAction(A, "Karim", " ", false);
    expect(mocks.rpc.mock.calls.map((c) => c[1])).toEqual([
      { p_user_id: A, p_name: "Karim", p_phone: "+201012345678", p_active: true },
      { p_user_id: A, p_name: "Karim", p_phone: null, p_active: false },
    ]);
    expect(await saveCourierAction(A, "Karim", "12", true)).toEqual({ ok: false, code: "invalid_payload" });
    expect(await saveCourierAction(A, "K", "", true)).toEqual({ ok: false, code: "invalid_payload" });
  });
});

describe("who opens what", () => {
  const access = (permissions: AdminAccess["permissions"]): AdminAccess => ({ isStaff: true, rank: 1, permissions, roles: [] });

  it("keeps a courier out of the console, and nobody else", () => {
    expect(isCourierOnly(access(["marketplace_delivery.deliver"]))).toBe(true);
    expect(isCourierOnly(access(["marketplace_delivery.deliver", "marketplace_couriers.manage"]))).toBe(false);
    expect(isCourierOnly(access([]))).toBe(false);
    expect(isCourierOnly({ ...access(["marketplace_delivery.deliver"]), isStaff: false })).toBe(false);
    expect(requirementFor(ADMIN)).toBe("marketplace_couriers.manage");
  });

  it("has every refusal in both languages", () => {
    for (const { marketplaceCouriers: m } of [ar, en]) expect(Object.keys(m.errors).sort()).toEqual([...COURIER_ERRORS].sort());
  });
});
