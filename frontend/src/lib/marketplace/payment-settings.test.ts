import { describe, expect, it } from "vitest";
import { PAYMENT_SETTINGS_START, parseSettingNumber, paymentSettingsSchema, settingsExample } from "./payment-settings";

describe("payment settings document", () => {
  it("accepts the start values: nineteen rules and the InstaPay account", () => {
    expect(paymentSettingsSchema.parse(PAYMENT_SETTINGS_START)).toEqual(PAYMENT_SETTINGS_START);
    expect(Object.keys(PAYMENT_SETTINGS_START)).toHaveLength(21);
  });

  it("reads a version saved before the InstaPay account existed as an account not written yet", () => {
    const { instapay_address: _a, instapay_account_name: _n, ...old } = PAYMENT_SETTINGS_START;
    expect(paymentSettingsSchema.parse(old)).toEqual(PAYMENT_SETTINGS_START);
  });

  it.each([
    ["aladdin@instapay", "Aladdin", true],
    ["aladdin@instapay", "", false],
    ["", "Aladdin", false],
    ["ab", "Aladdin", false],
    [" aladdin@instapay", "Aladdin", false],
    ["a".repeat(101), "Aladdin", false],
  ])("InstaPay account '%s' / '%s' is valid: %s", (instapay_address, instapay_account_name, ok) => {
    expect(paymentSettingsSchema.safeParse({ ...PAYMENT_SETTINGS_START, instapay_address, instapay_account_name }).success).toBe(ok);
  });

  it.each([
    ["commission_percent", 50.01],
    ["commission_percent", -1],
    ["commission_percent", 1.234],
    ["commission_percent", "5"],
    ["hold_days", 1.5],
    ["deposit_percent", 4],
    ["cash_refund_days", 0],
    ["payout_cycle", "hourly"],
    ["auto_deduct", "yes"],
    ["defect_bearer", "buyer"],
    ["free_shipping", true],
  ])("refuses %s = %s", (key, value) => {
    expect(paymentSettingsSchema.safeParse({ ...PAYMENT_SETTINGS_START, [key]: value }).success).toBe(false);
  });

  it.each([0, 0.07, 1.15, 7.5, 33.33, 50])("accepts a commission of %s", (value) => {
    expect(paymentSettingsSchema.safeParse({ ...PAYMENT_SETTINGS_START, commission_percent: value }).success).toBe(true);
  });
});

describe("parseSettingNumber", () => {
  it.each([
    ["٧٫٥", 2, 7.5],
    ["7.5", 2, 7.5],
    [" 14 ", 0, 14],
    ["٢٠٠٠", 0, 2000],
    ["7.5", 0, null],
    ["1.234", 2, null],
    ["", 0, null],
    ["-1", 0, null],
    ["1e3", 0, null],
    ["abc", 2, null],
  ] as const)("reads %s with %s decimals as %s", (raw, decimals, expected) => {
    expect(parseSettingNumber(raw, decimals)).toBe(expected);
  });
});

describe("settingsExample", () => {
  // delivered Sunday 2026-12-27, hold 14 days: held through 2027-01-10; the next Thursday is 2027-01-14
  const example = (patch: object) => settingsExample({ ...PAYMENT_SETTINGS_START, ...patch }, "2026-12-27");

  it("follows the start values", () => {
    expect(example({})).toEqual({ holdEnds: "2027-01-10", payoutOn: "2027-01-14", commission: 490, changeMindRefund: 9600 });
  });

  it("pays on the first matching day after the hold", () => {
    expect(example({ payout_cycle: "daily" }).payoutOn).toBe("2027-01-11");
    expect(example({ payout_cycle: "twice_monthly" }).payoutOn).toBe("2027-01-15");
    expect(example({ payout_cycle: "monthly" }).payoutOn).toBe("2027-02-01");
    // the hold ends ON a Thursday (2027-01-14): the payout is the Thursday after
    expect(example({ hold_days: 18 }).payoutOn).toBe("2027-01-21");
  });

  it("deducts what the rule says when the buyer changes their mind", () => {
    expect(example({ change_mind_deduct: "return_only" }).changeMindRefund).toBe(9800);
    expect(example({ change_mind_deduct: "none" }).changeMindRefund).toBe(10000);
  });

  it("keeps piasters exact", () => {
    expect(example({ commission_percent: 7.55 }).commission).toBe(739.9);
  });
});
