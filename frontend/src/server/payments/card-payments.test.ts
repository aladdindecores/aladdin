import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { handleCardReconcile, handleKashierWebhook, settleCardAttempt, startCardPayment, type CardDeps } from "./card-payments";

const ATTEMPT = "0f0f0f0f-1111-4222-8333-444444444444";
const ORDER = "aaaaaaaa-1111-4222-8333-444444444444";
const KEY = "test-payment-key";
const SECRET = "r".repeat(32);
const EXPIRES = "2026-12-30T10:00:00Z";

const paid = { status: "PAID", merchantOrderId: ATTEMPT, capturedAmount: 1055, currency: "EGP", targetTransactionId: "TX-1", cardDataToken: "x" };
let answer: { status: number; data: unknown };
let rpcCalls: [string, Record<string, unknown>][];
let attempt: Record<string, unknown> | null;
let due: { attempt_id: string; expires_at: string }[];

const rpc = vi.fn(async (name: string, args: Record<string, unknown>) => {
  rpcCalls.push([name, args]);
  if (name === "marketplace_card_attempt_get") return { data: attempt, error: null };
  if (name === "marketplace_card_payment_apply") return { data: { outcome: "confirmed" }, error: null };
  if (name === "marketplace_card_attempts_due") return { data: due, error: null };
  return { data: null, error: null };
});
const fetcher = vi.fn(async () => new Response(JSON.stringify({ data: answer.data }), { status: answer.status }));
const deps = {
  config: { mode: "test", merchantId: "MID-0", paymentApiKey: KEY, secretKey: "ksk_test_x" },
  db: { rpc },
  fetcher,
} as unknown as CardDeps;
const applied = () => rpcCalls.filter(([name]) => name === "marketplace_card_payment_apply");

beforeEach(() => {
  fetcher.mockClear();
  rpcCalls = [];
  attempt = { order_id: ORDER, state: "open", session_id: "sess-1", expires_at: EXPIRES };
  due = [{ attempt_id: ATTEMPT, expires_at: EXPIRES }];
  answer = { status: 200, data: paid };
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("settleCardAttempt", () => {
  it("applies what the lookup says, and nothing else of it", async () => {
    await expect(settleCardAttempt(deps, ATTEMPT, "job")).resolves.toEqual({ kind: "applied", orderId: ORDER, outcome: "confirmed" });
    expect(applied()[0]![1]).toEqual({ p_attempt_id: ATTEMPT, p_transaction_id: "TX-1", p_status: "paid", p_amount_egp: 1055, p_currency: "EGP", p_source: "job" });
  });
  it("leaves an unpaid session alone", async () => {
    answer.data = { status: "CREATED", merchantOrderId: ATTEMPT, capturedAmount: 0, currency: "EGP" };
    await expect(settleCardAttempt(deps, ATTEMPT, "job")).resolves.toMatchObject({ kind: "pending", captured: 0 });
    expect(applied()).toHaveLength(0);
  });
  it("refuses another order's answer, a payment without a transaction, and a failed lookup", async () => {
    for (const data of [{ ...paid, merchantOrderId: "other" }, { ...paid, targetTransactionId: undefined }]) {
      answer.data = data;
      await expect(settleCardAttempt(deps, ATTEMPT, "job")).rejects.toThrow();
    }
    answer = { status: 500, data: null };
    await expect(settleCardAttempt(deps, ATTEMPT, "job")).rejects.toThrow();
    expect(applied()).toHaveLength(0);
  });
  it("reads a null transaction on an unpaid answer as pending", async () => {
    answer.data = { status: "DECLINED", merchantOrderId: ATTEMPT, capturedAmount: null, currency: null, targetTransactionId: null };
    await expect(settleCardAttempt(deps, ATTEMPT, "job")).resolves.toMatchObject({ kind: "pending", captured: 0 });
  });
  it("does not ask Kashier about an attempt it does not know", async () => {
    attempt = null;
    await expect(settleCardAttempt(deps, ATTEMPT, "return")).resolves.toEqual({ kind: "unknown" });
  });
});

function webhook(data: Record<string, unknown>, key = KEY): Request {
  const signatureKeys = ["amount", "currency", "merchantOrderId", "status", "transactionId"];
  const signature = createHmac("sha256", key).update(signatureKeys.map((k) => `${k}=${encodeURIComponent(String(data[k]))}`).join("&")).digest("hex");
  return new Request("https://app.test/hook", { method: "POST", headers: { "x-kashier-signature": signature }, body: JSON.stringify({ data: { ...data, signatureKeys } }) });
}
const event = { amount: 1055, currency: "EGP", merchantOrderId: ATTEMPT, status: "SUCCESS", transactionId: "TX-other" };

describe("Kashier webhook", () => {
  it("looks the payment up and applies the lookup's transaction, not the body's", async () => {
    expect((await handleKashierWebhook(webhook(event), deps)).status).toBe(200);
    expect(applied()[0]![1]).toMatchObject({ p_transaction_id: "TX-1", p_source: "webhook" });
  });
  it("leaves a decided attempt alone, so a refund is not taken for a second payment", async () => {
    attempt = { ...attempt, state: "paid" };
    expect((await handleKashierWebhook(webhook(event), deps)).status).toBe(200);
    expect(fetcher).not.toHaveBeenCalled();
    expect(applied()).toHaveLength(0);
  });
  it("refuses a wrong signature before touching anything", async () => {
    expect((await handleKashierWebhook(webhook(event, "another"), deps)).status).toBe(401);
    expect(rpcCalls).toHaveLength(0);
  });
  it("asks to be told again when the lookup fails or lags", async () => {
    answer = { status: 500, data: null };
    expect((await handleKashierWebhook(webhook(event), deps)).status).toBe(502);
    answer = { status: 200, data: { status: "CREATED", merchantOrderId: ATTEMPT } };
    expect((await handleKashierWebhook(webhook(event), deps)).status).toBe(503);
  });
  it("answers 200 to a signed event of an order that is not ours, and 404 without keys", async () => {
    expect((await handleKashierWebhook(webhook({ ...event, merchantOrderId: "sandbox-1" }), deps)).status).toBe(200);
    expect((await handleKashierWebhook(webhook(event), null)).status).toBe(404);
  });
});

describe("periodic check", () => {
  const call = (header: string | null, now?: number) =>
    handleCardReconcile(new Request("https://app.internal/x", { method: "POST", headers: header ? { authorization: header } : {} }), SECRET, deps, now);
  it("needs the secret", async () => {
    expect((await call(null)).status).toBe(401);
    expect((await call("Bearer nope")).status).toBe(401);
    expect(rpcCalls).toHaveLength(0);
  });
  it("applies a payment nobody reported", async () => {
    await expect((await call(`Bearer ${SECRET}`)).json()).resolves.toEqual({ checked: 1, applied: 1, closed: 0, errors: 0 });
  });
  it("checks attempts still being paid before old ones", async () => {
    const now = Date.parse(EXPIRES);
    due = [
      { attempt_id: "old", expires_at: "2026-12-29T00:00:00Z" },
      { attempt_id: ATTEMPT, expires_at: EXPIRES },
    ];
    await call(`Bearer ${SECRET}`, now);
    expect(rpcCalls.filter(([name]) => name === "marketplace_card_attempt_get").map(([, args]) => args.p_attempt_id)).toEqual([ATTEMPT, "old"]);
  });
  it("gives up on an unpaid attempt only an hour after its page closed", async () => {
    answer.data = { status: "CREATED", merchantOrderId: ATTEMPT, capturedAmount: 0 };
    const expired = Date.parse(EXPIRES);
    await expect((await call(`Bearer ${SECRET}`, expired + 59 * 60_000)).json()).resolves.toMatchObject({ closed: 0 });
    await expect((await call(`Bearer ${SECRET}`, expired + 61 * 60_000)).json()).resolves.toMatchObject({ closed: 1 });
  });
});

describe("startCardPayment", () => {
  const row = { attempt_id: ATTEMPT, order_number: "AL-1", amount_egp: 1055, session_url: null, expires_at: EXPIRES };
  const buyer = { origin: "https://app.test", email: "buyer@example.com", locale: "ar" as const };
  const url = "https://payments.kashier.io/session/s1";
  const userDb = (...rows: unknown[]) => {
    const userRpc = vi.fn();
    for (const r of rows) userRpc.mockResolvedValueOnce(r);
    return { rpc: userRpc } as unknown as CardDeps["db"];
  };
  const create = (status: number) => vi.fn(async () => new Response(JSON.stringify({ sessionId: "s1", sessionUrl: url }), { status }));

  it("opens a session for the database's amount and stores it", async () => {
    const sessionFetch = create(200);
    const result = await startCardPayment({ ...deps, fetcher: sessionFetch as unknown as typeof fetch }, userDb({ data: row, error: null }), ORDER, buyer);
    expect(result).toEqual({ ok: true, url });
    const body = JSON.parse(String((sessionFetch.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body).toMatchObject({ amount: "1055.00", order: ATTEMPT, allowedMethods: "card", merchantRedirect: `https://app.test/api/payments/kashier/return/${ATTEMPT}`, serverWebhook: "https://app.test/api/payments/kashier/webhook" });
    expect(rpcCalls.map(([name]) => name)).toEqual(["marketplace_card_attempt_session"]);
  });
  it("a second click that loses the race gets the first session, and nothing is closed", async () => {
    const db = userDb({ data: row, error: null }, { data: { ...row, session_url: url }, error: null });
    const result = await startCardPayment({ ...deps, fetcher: create(400) as unknown as typeof fetch }, db, ORDER, buyer);
    expect(result).toEqual({ ok: true, url });
    expect(rpcCalls).toHaveLength(0);
  });
  it("closes an attempt that never got a session, and passes the database's refusal on", async () => {
    const db = userDb({ data: row, error: null }, { data: row, error: null });
    await expect(startCardPayment({ ...deps, fetcher: create(500) as unknown as typeof fetch }, db, ORDER, buyer)).resolves.toEqual({ ok: false, code: "card_unavailable" });
    expect(rpcCalls.map(([name]) => name)).toEqual(["marketplace_card_attempt_close"]);
    const refused = userDb({ data: null, error: { message: "mp:payment_window_closed" } });
    await expect(startCardPayment(deps, refused, ORDER, buyer)).resolves.toEqual({ ok: false, code: "payment_window_closed" });
  });
});
