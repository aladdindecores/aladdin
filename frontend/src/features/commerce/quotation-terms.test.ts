import { describe, expect, it } from "vitest";
import { parseTerms, previewTotals, round2, type TermsDraft } from "./quotation-terms";

const draft = (d: Partial<TermsDraft>): TermsDraft => ({
  discountType: "", discountValue: "", transportAmount: "", taxMode: "", taxRate: "14", taxOnTransport: false, ...d,
});
const fd = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

// The same cases as pgTAP 510: the preview and the database must agree.
describe("previewTotals", () => {
  it.each([
    ["no terms", {}, { discount: 0, transport: 0, tax: 0, total: 10000 }],
    ["tax on goods and transport", { transportAmount: "1000", taxMode: "added", taxOnTransport: true }, { discount: 0, transport: 1000, tax: 1540, total: 12540 }],
    ["tax on goods only", { transportAmount: "1000", taxMode: "added" }, { discount: 0, transport: 1000, tax: 1400, total: 12400 }],
    ["percentage discount before tax", { discountType: "percent", discountValue: "5", transportAmount: "1000", taxMode: "added" }, { discount: 500, transport: 1000, tax: 1330, total: 11830 }],
    ["prices that include tax", { discountType: "amount", discountValue: "2000", taxMode: "included" }, { discount: 2000, transport: 0, tax: 0, total: 8000 }],
    ["a discount above the goods", { discountType: "amount", discountValue: "99999" }, { discount: 10000, transport: 0, tax: 0, total: 0 }],
  ])("%s", (_name, d, expected) => {
    expect(previewTotals(10000, draft(d as Partial<TermsDraft>))).toEqual(expected);
  });

  it("rounds half up like the database, without binary noise", () => {
    expect([round2(1.005), round2(2.675), round2(10.004)]).toEqual([1.01, 2.68, 10]);
  });
});

describe("parseTerms", () => {
  it("reads a full set", () => {
    expect(
      parseTerms(fd({
        discountType: "percent", discountValue: "5", transportAmount: "0", taxMode: "added", taxRate: "14", taxOnTransport: "on",
        paymentTerms: "advance_balance", paymentAdvancePercent: "30", paymentNote: " By cheque ",
      })),
    ).toEqual({
      fieldErrors: {},
      terms: {
        discountType: "percent", discountValue: 5, transportAmount: 0, taxMode: "added", taxRate: 14, taxOnTransport: true,
        paymentTerms: "advance_balance", paymentAdvancePercent: 30, paymentNote: "By cheque",
      },
    });
  });

  it("keeps an empty transport apart from a free one, and drops values of options that are not chosen", () => {
    const { terms, fieldErrors } = parseTerms(fd({ discountType: "", discountValue: "9", transportAmount: "", taxMode: "none", taxRate: "14", paymentTerms: "on_delivery", paymentCreditDays: "30" }));
    expect(fieldErrors).toEqual({});
    expect(terms.transportAmount).toBeUndefined();
    expect([terms.discountValue, terms.taxRate, terms.paymentCreditDays]).toEqual([undefined, undefined, undefined]);
  });

  it.each([
    [{ discountType: "percent", discountValue: "100" }, "discountValue", "percentRange"],
    [{ discountType: "amount", discountValue: "" }, "discountValue", "discountPositive"],
    [{ transportAmount: "-1" }, "transportAmount", "transportPositive"],
    [{ taxMode: "added", taxRate: "0" }, "taxRate", "taxRateRange"],
    [{ paymentTerms: "advance_balance", paymentAdvancePercent: "abc" }, "paymentAdvancePercent", "percentRange"],
    [{ paymentTerms: "credit", paymentCreditDays: "1.5" }, "paymentCreditDays", "creditDaysRange"],
    [{ paymentNote: "x".repeat(1001) }, "paymentNote", "paymentNoteLong"],
  ])("refuses %j", (fields, key, message) => {
    expect(parseTerms(fd(fields as unknown as Record<string, string>)).fieldErrors).toEqual({ [key]: `commerce.validation.${message}` });
  });
});
