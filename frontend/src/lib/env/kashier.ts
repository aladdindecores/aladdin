import "server-only";
import { z } from "zod";

/**
 * Server-only configuration of the Kashier card gateway (docs/superpowers/plans/2026-12-28-kashier-card-payments.md).
 * All four KASHIER_* variables unset = card payments do not exist. Anything in between is a configuration error.
 * Live keys are accepted only on Production. None of these may ever be NEXT_PUBLIC_*, logged or committed.
 */
const optional = z.preprocess((value) => (value === "" ? undefined : value), z.string().trim().min(1).max(512).optional());

const kashierEnvSchema = z
  .object({
    KASHIER_MODE: z.preprocess((value) => (value === "" ? undefined : value), z.enum(["test", "live"]).optional()),
    KASHIER_MERCHANT_ID: optional,
    KASHIER_PAYMENT_API_KEY: optional,
    KASHIER_SECRET_KEY: optional,
    APP_ENV: z.enum(["local", "staging", "production"]).default("local"),
  })
  .superRefine((env, ctx) => {
    const names = ["KASHIER_MODE", "KASHIER_MERCHANT_ID", "KASHIER_PAYMENT_API_KEY", "KASHIER_SECRET_KEY"] as const;
    const missing = names.filter((name) => !env[name]);
    if (missing.length === names.length) return;
    for (const name of missing) ctx.addIssue({ code: "custom", path: [name], message: "required once any KASHIER_* variable is set" });
    if (env.KASHIER_MODE === "live" && env.APP_ENV !== "production") {
      ctx.addIssue({ code: "custom", path: ["KASHIER_MODE"], message: "live is allowed only on Production" });
    }
    const other = env.KASHIER_MODE === "live" ? "ksk_test_" : "ksk_live_";
    if (env.KASHIER_MODE && env.KASHIER_SECRET_KEY?.startsWith(other)) {
      ctx.addIssue({ code: "custom", path: ["KASHIER_SECRET_KEY"], message: "belongs to the other mode" });
    }
  });

export type KashierConfig = {
  mode: "test" | "live";
  merchantId: string;
  paymentApiKey: string;
  secretKey: string;
};

/** null = not configured. The error names variables only, never their values. */
export function parseKashierEnv(source: Record<string, string | undefined>): KashierConfig | null {
  const result = kashierEnvSchema.safeParse(source);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid Kashier environment configuration:\n${issues}`);
  }
  const { KASHIER_MODE, KASHIER_MERCHANT_ID, KASHIER_PAYMENT_API_KEY, KASHIER_SECRET_KEY } = result.data;
  if (!KASHIER_MODE || !KASHIER_MERCHANT_ID || !KASHIER_PAYMENT_API_KEY || !KASHIER_SECRET_KEY) return null;
  return { mode: KASHIER_MODE, merchantId: KASHIER_MERCHANT_ID, paymentApiKey: KASHIER_PAYMENT_API_KEY, secretKey: KASHIER_SECRET_KEY };
}

/** Shared with the timers Worker, which asks the app to check unfinished card payments. Unset = that endpoint does not exist. */
export function readKashierReconcileSecret(): string | null {
  const secret = process.env.KASHIER_RECONCILE_SECRET?.trim() ?? "";
  return secret.length >= 32 ? secret : null;
}

export function readKashierEnv(): KashierConfig | null {
  return parseKashierEnv({
    KASHIER_MODE: process.env.KASHIER_MODE,
    KASHIER_MERCHANT_ID: process.env.KASHIER_MERCHANT_ID,
    KASHIER_PAYMENT_API_KEY: process.env.KASHIER_PAYMENT_API_KEY,
    KASHIER_SECRET_KEY: process.env.KASHIER_SECRET_KEY,
    APP_ENV: process.env.NEXT_PUBLIC_APP_ENV || undefined,
  });
}
