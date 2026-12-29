import { describe, expect, it } from "vitest";
import { ar } from "@/lib/i18n/messages/ar";
import { en } from "@/lib/i18n/messages/en";
import { ACCOUNT_ERRORS, ACCOUNT_TABS, accountErrorCode, breakdown } from "./account-model";
import { cashOrder, order } from "./account-fixtures";

const lines = (o: Parameters<typeof breakdown>[0]) => breakdown(o).map((r) => [r.key, r.amount]);

describe("the lines of an order", () => {
  it("always add up to the amount", () => {
    const partly = order({ taken_egp: 9310, net_egp: 6517, amount_egp: -2793, adjust_egp: -2793 });
    const refused = order({ share: null, delivered_at: null, net_egp: 200, amount_egp: 200, adjust_egp: 200 });
    for (const o of [order(), cashOrder, partly, refused]) expect(breakdown(o).reduce((sum, r) => sum + (r.amount ?? 0), 0)).toBe(o.amount_egp);
  });
  it("say only what matters", () => {
    expect(lines(order())).toEqual([["products", 9800], ["commission", -490]]);
    expect(lines(cashOrder)).toEqual([["products", 9800], ["commission", -490], ["delivery", 200], ["cash", -10000]]);
    expect(lines(order({}, { delivered_by: "seller" }))[2]).toEqual(["freeToBuyer", null]);
    expect(lines(order({ share: null, adjust_egp: 200 }))).toEqual([["refused", 200]]);
  });
});

it("maps database errors, and has every text in both languages", () => {
  expect(accountErrorCode({ message: "mp:amount_changed" })).toBe("amount_changed");
  expect(accountErrorCode({ code: "42501", message: "denied" })).toBe("not_permitted");
  expect(accountErrorCode({ message: "mp:something_new" })).toBe("unexpected");
  for (const { marketplaceAccounts: m } of [ar, en]) {
    expect(Object.keys(m.errors).sort()).toEqual([...ACCOUNT_ERRORS].sort());
    for (const block of [m.admin.tabs, m.admin.empty]) expect(Object.keys(block).sort()).toEqual([...ACCOUNT_TABS].sort());
  }
});
