import "server-only";
import { z } from "zod";
import type { KashierConfig } from "@/lib/env/kashier";

/**
 * Server calls to Kashier. Errors carry the HTTP status only: never a key, a clientSecret, a session URL or a response body.
 * Refunds are not here: which order id they take is undocumented and waits for the sandbox run.
 */
const HOSTS = { test: "https://test-api.kashier.io", live: "https://api.kashier.io" } as const;
const TIMEOUT_MS = 15_000;

export class KashierError extends Error {
  constructor(
    readonly operation: string,
    readonly status: number | null,
  ) {
    super(`Kashier ${operation} failed${status === null ? "" : ` (HTTP ${status})`}`);
    this.name = "KashierError";
  }
}

const sessionSchema = z.object({
  sessionId: z.string().min(1),
  sessionUrl: z.string().url().startsWith("https://payments.kashier.io/"),
});

export type NewKashierSession = {
  /** EGP with two decimals, computed by the database. */
  amount: string;
  /** Our unique reference for the order. */
  orderRef: string;
  expireAt: Date;
  returnUrl: string;
  webhookUrl: string;
  customer: { email: string; reference: string };
  language: "ar" | "en";
};

async function call(
  config: KashierConfig,
  fetcher: typeof fetch,
  operation: string,
  path: string,
  init: { method: "GET" | "POST"; headers?: Record<string, string>; body?: string },
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetcher(`${HOSTS[config.mode]}${path}`, {
      ...init,
      headers: { Authorization: config.secretKey, ...init.headers },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new KashierError(operation, null);
  }
  if (!response.ok) throw new KashierError(operation, response.status);
  try {
    return await response.json();
  } catch {
    throw new KashierError(operation, response.status);
  }
}

export async function createKashierSession(
  config: KashierConfig,
  input: NewKashierSession,
  fetcher: typeof fetch = fetch,
): Promise<{ sessionId: string; sessionUrl: string }> {
  const json = await call(config, fetcher, "create session", "/v3/payment/sessions", {
    method: "POST",
    headers: { "api-key": config.paymentApiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      merchantId: config.merchantId,
      amount: input.amount,
      currency: "EGP",
      order: input.orderRef,
      type: "one-time",
      display: input.language,
      expireAt: input.expireAt.toISOString(),
      maxFailureAttempts: 3,
      // Wallet waits until it was tried in the sandbox.
      allowedMethods: "card",
      merchantRedirect: input.returnUrl,
      serverWebhook: input.webhookUrl,
      customer: input.customer,
    }),
  });
  const session = sessionSchema.safeParse(json);
  if (!session.success) throw new KashierError("create session", 200);
  return session.data;
}

/**
 * The only fields of the lookup we read. The body also carries a card token and the account owner's details, which
 * zod drops here: never store or log the raw answer. Seen in the sandbox: CREATED (not paid, no transaction) and PAID.
 */
const paymentSchema = z.object({
  data: z.object({
    status: z.string().min(1).max(40),
    merchantOrderId: z.string().min(1).max(200),
    // null reads as missing: coercing it would turn "no amount" into 0
    capturedAmount: z.preprocess((value) => value ?? undefined, z.coerce.number().nonnegative().optional()),
    currency: z.string().max(10).nullish().transform((value) => value ?? undefined),
    targetTransactionId: z.string().max(200).nullish().transform((value) => value ?? undefined),
  }),
});

export type KashierPayment = z.infer<typeof paymentSchema>["data"];

export function parseKashierPayment(json: unknown): KashierPayment {
  const result = paymentSchema.safeParse(json);
  if (!result.success) throw new KashierError("read payment", 200);
  return result.data.data;
}

/** The raw answer: read it with parseKashierPayment. */
export function getKashierSessionPayment(config: KashierConfig, sessionId: string, fetcher: typeof fetch = fetch): Promise<unknown> {
  return call(config, fetcher, "get payment", `/v3/payment/sessions/${encodeURIComponent(sessionId)}/payment`, { method: "GET" });
}

/** Kashier matches `search` partially, so callers must compare merchantOrderId exactly. */
export function searchKashierOrders(config: KashierConfig, orderRef: string, fetcher: typeof fetch = fetch): Promise<unknown> {
  return call(config, fetcher, "search orders", `/v3/payment/orders?search=${encodeURIComponent(orderRef)}`, { method: "GET" });
}
