import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), revalidate: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`redirect:${to}`); } }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("@/lib/supabase/server", () => ({ getServerSupabase: async () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/workspace/module-base", () => ({ moduleBase: async () => "/showroom" }));

import { addRfqItemAction, createRfqAction, saveQuotationDraftAction, withdrawQuotationAction } from "./commerce-forms";

const Q = "71000001-0000-4000-8000-000000000001";
const form = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ quotationId: Q, expectedVersion: "4", note: "", validityDate: "", ...fields })) fd.set(k, v);
  return fd;
};
const run = (fields: Record<string, string>) => saveQuotationDraftAction({ ok: false }, form(fields));
const calls = () => mocks.rpc.mock.calls.map(([name, args]) => [name, args]);

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-30T10:00:00Z"), toFake: ["Date"] });
  mocks.revalidate.mockReset();
  mocks.rpc.mockReset().mockImplementation(async (name: string) => ({
    data: name === "update_quotation" ? 5 : name === "submit_quotation" ? 6 : null,
    error: null,
  }));
});

afterEach(() => vi.useRealTimers());

describe("saveQuotationDraftAction", () => {
  it("sends exactly the price on the screen: it is saved first, then submitted at the saved version", async () => {
    expect(await run({ price_a: "450", validityDate: "2027-01-15", intent: "send" })).toEqual({ ok: true, code: "commerce.flash.quotationSubmitted" });
    expect(calls()).toEqual([
      ["update_quotation", { p_quotation_id: Q, p_expected_version: 4, p_validity_date: "2027-01-15", p_clear_note: true }],
      ["set_quotation_item_price", { p_item_id: "a", p_unit_price: 450 }],
      ["submit_quotation", { p_quotation_id: Q, p_expected_version: 5 }],
    ]);
  });

  it("saves without sending when Save is pressed", async () => {
    expect(await run({ price_a: "450" })).toEqual({ ok: true, code: "commerce.flash.pricesSaved" });
    expect(calls().map(([name]) => name)).toEqual(["update_quotation", "set_quotation_item_price"]);
  });

  it("saves the terms between the cover and the prices, and sends at the version after them", async () => {
    mocks.rpc.mockImplementation(async (name: string) => ({
      data: name === "update_quotation" ? 5 : name === "set_quotation_terms" ? 6 : name === "submit_quotation" ? 7 : null,
      error: null,
    }));
    const terms = { discountType: "percent", discountValue: "5", transportAmount: "1000", taxMode: "added", taxRate: "14", paymentTerms: "credit", paymentCreditDays: "30" };
    expect((await run({ price_a: "450", ...terms, intent: "send" })).ok).toBe(true);
    expect(calls().map(([name]) => name)).toEqual(["update_quotation", "set_quotation_terms", "set_quotation_item_price", "submit_quotation"]);
    expect(calls()[1]?.[1]).toMatchObject({
      p_expected_version: 5, p_discount_type: "percent", p_discount_value: 5, p_transport_amount: 1000,
      p_tax_mode: "added", p_tax_rate: 14, p_tax_on_transport: false, p_payment_terms: "credit", p_payment_credit_days: 30,
    });
    expect(calls()[3]?.[1]).toMatchObject({ p_expected_version: 6 });
  });

  it("writes nothing when a term is wrong", async () => {
    expect(await run({ price_a: "450", taxMode: "added", taxRate: "" })).toEqual({
      ok: false, code: "commerce.errors.termsInvalid", fieldErrors: { taxRate: "commerce.validation.taxRateRange" },
    });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("writes nothing when a line has no price", async () => {
    const res = await run({ price_a: "450", price_b: "", intent: "send" });
    expect(res).toEqual({ ok: false, code: "commerce.errors.quotationNeedsPrices", fieldErrors: { price_b: "commerce.validation.pricePositive" } });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("refuses a zero price on send only", async () => {
    expect((await run({ price_a: "0", intent: "send" })).code).toBe("commerce.errors.quotationNeedsPrices");
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect((await run({ price_a: "0" })).ok).toBe(true);
  });

  it("changes no price when the draft moved on since the page was opened", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "VC001", message: "quotation was modified concurrently" } });
    expect(await run({ price_a: "450", intent: "send" })).toEqual({ ok: false, code: "commerce.errors.conflict" });
    expect(calls().map(([name]) => name)).toEqual(["update_quotation"]);
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });

  it("refuses to send with a past validity date before writing anything; today is still valid", async () => {
    expect(await run({ price_a: "450", validityDate: "2026-12-29", intent: "send" })).toEqual({ ok: false, code: "commerce.errors.validityPassed" });
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect((await run({ price_a: "450", validityDate: "2026-12-30", intent: "send" })).ok).toBe(true);
  });

  it("reports the database's own refusal of the date and refreshes the draft it already saved", async () => {
    mocks.rpc.mockImplementation(async (name: string) =>
      name === "submit_quotation"
        ? { data: null, error: { code: "22023", message: "the quotation validity date has passed" } }
        : { data: 5, error: null },
    );
    expect(await run({ price_a: "450", validityDate: "2026-12-30", intent: "send" })).toEqual({ ok: false, code: "commerce.errors.validityPassed" });
    expect(mocks.revalidate).toHaveBeenCalledWith(`/showroom/quotations/${Q}`);
  });
});

describe("withdrawQuotationAction", () => {
  const withdraw = () => withdrawQuotationAction({ ok: false }, form({}));

  it("withdraws at the version on the screen and refreshes the quotation", async () => {
    mocks.rpc.mockResolvedValue({ data: 5, error: null });
    expect(await withdraw()).toEqual({ ok: true, code: "commerce.flash.quotationWithdrawn" });
    expect(calls()).toEqual([["withdraw_quotation", { p_quotation_id: Q, p_expected_version: 4 }]]);
    expect(mocks.revalidate).toHaveBeenCalledWith(`/showroom/quotations/${Q}`);
  });

  it("says so when the buyer decided first", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "22023", message: "only a submitted quotation can be withdrawn" } });
    expect(await withdraw()).toEqual({ ok: false, code: "commerce.errors.notWithdrawable" });
  });
});

describe("createRfqAction", () => {
  const P = "71000001-0000-4000-8000-0000000000a1";
  const R = "71000001-0000-4000-8000-0000000000b1";
  const create = (fields: Record<string, string>) =>
    createRfqAction({ ok: false }, form({ requesterOrgId: "buyer", supplierOrgId: "supplier", title: "Panels", productId: P, quantity: "10", ...fields }));

  it.each(["0", "-3", "", "abc", "0.004"])("writes nothing for the quantity %j", async (quantity) => {
    expect(await create({ quantity })).toEqual({ ok: false, fieldErrors: { quantity: "commerce.validation.quantityPositive" } });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("writes nothing for a past date, and names every wrong field at once", async () => {
    expect(await create({ requiredDate: "2026-12-29", quantity: "0", title: " " })).toEqual({
      ok: false,
      fieldErrors: {
        title: "commerce.validation.titleRequired",
        quantity: "commerce.validation.quantityPositive",
        requiredDate: "commerce.validation.requiredDatePast",
      },
    });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it.each(["2026-12-30", ""])("creates the request with its first line when the date is %j", async (requiredDate) => {
    mocks.rpc.mockImplementation(async (name: string) => ({ data: name === "create_rfq" ? R : P, error: null }));
    await expect(create({ requiredDate })).rejects.toThrow(`redirect:/showroom/rfqs/${R}?created=1`);
    expect(calls().map(([name]) => name)).toEqual(["create_rfq", "add_rfq_item"]);
    expect(calls()[1]?.[1]).toMatchObject({ p_rfq_id: R, p_product_id: P, p_quantity: 10 });
  });

  it("refuses a later line that would be stored as zero", async () => {
    expect(await addRfqItemAction({ ok: false }, form({ rfqId: R, productId: P, quantity: "0.004" }))).toEqual({
      ok: false,
      fieldErrors: { quantity: "commerce.validation.quantityPositive" },
    });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
