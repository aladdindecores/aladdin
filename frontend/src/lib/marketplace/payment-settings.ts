import { z } from "zod";

/**
 * The Marketplace payment settings (ADR-0046). The database checks the same document in
 * `app.marketplace_payment_settings_check`: change a key or a limit in both places.
 */
export const PAYMENT_NUMBER_LIMITS = {
  commission_percent: { min: 0, max: 50, decimals: 2 },
  hold_days: { min: 0, max: 60, decimals: 0 },
  max_owed_egp: { min: 0, max: 100000, decimals: 0 },
  owed_grace_days: { min: 0, max: 60, decimals: 0 },
  cash_refund_days: { min: 1, max: 14, decimals: 0 },
  deposit_percent: { min: 5, max: 90, decimals: 0 },
  refused_cash_limit: { min: 0, max: 10, decimals: 0 },
} as const satisfies Record<string, { min: number; max: number; decimals: 0 | 2 }>;
export type PaymentNumberKey = keyof typeof PAYMENT_NUMBER_LIMITS;

export const BEARERS = ["carrier", "seller", "aladdin"] as const;

/** Aladdin's InstaPay account. Both empty: not written yet, and checkout offers cash only. */
export const ACCOUNT_LIMITS = { instapay_address: { min: 3, max: 100 }, instapay_account_name: { min: 2, max: 100 } } as const;
export type PaymentAccountKey = keyof typeof ACCOUNT_LIMITS;
export const ACCOUNT_KEYS = Object.keys(ACCOUNT_LIMITS) as PaymentAccountKey[];

const limited = (key: PaymentNumberKey) => {
  const { min, max, decimals } = PAYMENT_NUMBER_LIMITS[key];
  const scale = 10 ** decimals;
  return z.number().min(min).max(max).refine((n) => Math.round(n * scale) / scale === n, "decimals");
};

// absent in the versions saved before 20261229100001
const account = (key: PaymentAccountKey) =>
  z.string().max(ACCOUNT_LIMITS[key].max).refine((v) => v === v.trim() && (v === "" || v.length >= ACCOUNT_LIMITS[key].min), "length").default("");

export const paymentSettingsSchema = z
  .object({
    commission_percent: limited("commission_percent"),
    hold_days: limited("hold_days"),
    payout_cycle: z.enum(["daily", "weekly_thursday", "twice_monthly", "monthly"]),
    self_delivery: z.enum(["none", "approved", "all"]),
    auto_deduct: z.boolean(),
    max_owed_egp: limited("max_owed_egp"),
    owed_grace_days: limited("owed_grace_days"),
    owed_action: z.enum(["stop_cash", "stop_selling", "notice"]),
    cash_refund_by: z.enum(["aladdin", "seller"]),
    cash_refund_days: limited("cash_refund_days"),
    deposit_enabled: z.boolean(),
    deposit_percent: limited("deposit_percent"),
    pickup_enabled: z.boolean(),
    change_mind_deduct: z.enum(["both", "return_only", "none"]),
    change_mind_bearer: z.enum(BEARERS),
    refused_bearer: z.enum(BEARERS),
    refused_cash_limit: limited("refused_cash_limit"),
    defect_bearer: z.enum(BEARERS),
    damage_bearer: z.enum(BEARERS),
    instapay_address: account("instapay_address"),
    instapay_account_name: account("instapay_account_name"),
  })
  .strict()
  .refine((s) => (s.instapay_address === "") === (s.instapay_account_name === ""), "account");
export type PaymentSettings = z.infer<typeof paymentSettingsSchema>;
export type PaymentSettingKey = keyof PaymentSettings;

/** The values version 1 is seeded with. The page reads the live ones; this is for tests. */
export const PAYMENT_SETTINGS_START: PaymentSettings = {
  commission_percent: 5,
  hold_days: 14,
  payout_cycle: "weekly_thursday",
  self_delivery: "approved",
  auto_deduct: true,
  max_owed_egp: 2000,
  owed_grace_days: 7,
  owed_action: "stop_cash",
  cash_refund_by: "aladdin",
  cash_refund_days: 3,
  deposit_enabled: true,
  deposit_percent: 30,
  pickup_enabled: true,
  change_mind_deduct: "both",
  change_mind_bearer: "carrier",
  refused_bearer: "carrier",
  refused_cash_limit: 2,
  defect_bearer: "seller",
  damage_bearer: "carrier",
  instapay_address: "",
  instapay_account_name: "",
};

/** The buyer's legal return period; a shorter hold is allowed but warned about. */
export const RETURN_PERIOD_DAYS = 14;

/** A number as typed: Arabic digits and `٫` are read. Null when empty, negative, malformed or too precise. */
export function parseSettingNumber(raw: string, decimals: 0 | 2): number | null {
  const latin = raw.trim().replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660)).replace("٫", ".");
  return (decimals === 0 ? /^\d+$/ : /^\d+(\.\d{1,2})?$/).test(latin) ? Number(latin) : null;
}

/** The order the page explains the rules with. */
export const EXAMPLE_ORDER = { products: 9800, delivery: 200, returnShipping: 200 } as const;

const DAY_MS = 86_400_000;
const PAYS_ON: Record<PaymentSettings["payout_cycle"], (day: Date) => boolean> = {
  daily: () => true,
  weekly_thursday: (day) => day.getUTCDay() === 4,
  twice_monthly: (day) => day.getUTCDate() === 1 || day.getUTCDate() === 15,
  monthly: (day) => day.getUTCDate() === 1,
};

/** What these settings do to `EXAMPLE_ORDER` delivered on `delivered` (YYYY-MM-DD). An illustration: real amounts are computed in the database. */
export function settingsExample(s: PaymentSettings, delivered: string): { holdEnds: string; payoutOn: string; commission: number; changeMindRefund: number } {
  const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const holdEnds = Date.parse(`${delivered}T00:00:00Z`) + s.hold_days * DAY_MS;
  let payout = holdEnds + DAY_MS;
  while (!PAYS_ON[s.payout_cycle](new Date(payout))) payout += DAY_MS;
  const { products, delivery, returnShipping } = EXAMPLE_ORDER;
  const deducted = { both: delivery + returnShipping, return_only: returnShipping, none: 0 }[s.change_mind_deduct];
  return {
    holdEnds: iso(holdEnds),
    payoutOn: iso(payout),
    commission: Math.round(products * s.commission_percent) / 100,
    changeMindRefund: products + delivery - deducted,
  };
}
