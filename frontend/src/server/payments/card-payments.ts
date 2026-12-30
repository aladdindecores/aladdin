import "server-only";
import { timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { KashierConfig } from "@/lib/env/kashier";
import { createKashierSession, getKashierSessionPayment, parseKashierPayment } from "@/server/integrations/kashier/client";
import { verifyKashierWebhook, type KashierWebhookData } from "@/server/integrations/kashier/signature";
import type { Database } from "@/types/database.types";

/**
 * Card payments (ADR-0046; docs/superpowers/plans/2026-12-28-kashier-card-payments.md). The database decides what a result
 * means; this file only asks Kashier and passes the answer on. A webhook or a return address is never believed: all three
 * entry points (webhook, return, periodic job) end in `settleCardAttempt`, which asks Kashier's status lookup.
 */
export type CardDeps = { config: KashierConfig; db: SupabaseClient<Database>; fetcher?: typeof fetch };

export type CardSource = "webhook" | "return" | "job";

export type CardSettlement =
  | { kind: "unknown" }
  | { kind: "pending"; orderId: string; captured: number; expiresAt: string }
  | { kind: "applied"; orderId: string; outcome: string };

export const CARD_ATTEMPT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type AttemptRow = { order_id: string; state: string; session_id: string | null; expires_at: string };

/** Throws when Kashier or the database cannot answer: the caller retries later. */
export async function settleCardAttempt(deps: CardDeps, attemptId: string, source: CardSource): Promise<CardSettlement> {
  const { data, error } = await deps.db.rpc("marketplace_card_attempt_get", { p_attempt_id: attemptId });
  if (error) throw new Error("card attempt unavailable");
  const attempt = data as AttemptRow | null;
  if (!attempt) return { kind: "unknown" };
  // Already decided. A later event (a refund from the Kashier dashboard) must not read as a second payment. `closed` is still
  // checked: money can arrive after we stopped asking.
  if (attempt.state === "paid" || attempt.state === "review") return { kind: "applied", orderId: attempt.order_id, outcome: "already" };
  const pending = { kind: "pending", orderId: attempt.order_id, expiresAt: attempt.expires_at } as const;
  if (!attempt.session_id) return { ...pending, captured: 0 };

  const payment = parseKashierPayment(await getKashierSessionPayment(deps.config, attempt.session_id, deps.fetcher));
  if (payment.merchantOrderId !== attemptId) throw new Error("card payment answers for another order");
  // Only PAID was seen with money in it; how a declined card reads is untested, so everything else stays pending.
  if (payment.status !== "PAID") return { ...pending, captured: payment.capturedAmount ?? 0 };
  if (!payment.targetTransactionId || payment.capturedAmount === undefined || !payment.currency) {
    throw new Error("card payment answer is incomplete");
  }
  const applied = await deps.db.rpc("marketplace_card_payment_apply", {
    p_attempt_id: attemptId,
    p_transaction_id: payment.targetTransactionId,
    p_status: "paid",
    p_amount_egp: payment.capturedAmount,
    p_currency: payment.currency,
    p_source: source,
  });
  if (applied.error || !applied.data) throw new Error("card payment could not be applied");
  return { kind: "applied", orderId: attempt.order_id, outcome: String((applied.data as { outcome?: string }).outcome) };
}

export type CardStart = { ok: true; url: string } | { ok: false; code: string };

type StartRow = { attempt_id: string; order_number: string; amount_egp: number; session_url: string | null; expires_at: string };

/** `userDb` carries the buyer's session: the database checks the order is theirs and sets the amount. */
export async function startCardPayment(
  deps: CardDeps,
  userDb: SupabaseClient<Database>,
  orderId: string,
  buyer: { origin: string; email: string; locale: "ar" | "en" },
): Promise<CardStart> {
  const start = async () => {
    const { data, error } = await userDb.rpc("marketplace_card_attempt_start", { p_order_id: orderId });
    if (error || !data) return { ok: false as const, code: /^mp:([a-z_]+)/.exec(error?.message ?? "")?.[1] ?? "unexpected" };
    return { ok: true as const, row: data as unknown as StartRow };
  };

  const first = await start();
  if (!first.ok) return first;
  const { attempt_id: attemptId, order_number: orderNumber, amount_egp: amount, session_url: url, expires_at: expiresAt } = first.row;
  if (url) return { ok: true, url };

  try {
    const session = await createKashierSession(
      deps.config,
      {
        amount: Number(amount).toFixed(2),
        orderRef: attemptId,
        expireAt: new Date(expiresAt),
        returnUrl: `${buyer.origin}/api/payments/kashier/return/${attemptId}`,
        webhookUrl: `${buyer.origin}/api/payments/kashier/webhook`,
        customer: { email: buyer.email, reference: orderNumber },
        language: buyer.locale,
      },
      deps.fetcher,
    );
    const stored = await deps.db.rpc("marketplace_card_attempt_session", {
      p_attempt_id: attemptId,
      p_session_id: session.sessionId,
      p_session_url: session.sessionUrl,
    });
    if (!stored.error) return { ok: true, url: session.sessionUrl };
  } catch {
    // below: a second click may have opened the session already
  }
  const again = await start();
  if (again.ok && again.row.session_url) return { ok: true, url: again.row.session_url };
  await deps.db.rpc("marketplace_card_attempt_close", { p_attempt_id: attemptId });
  return { ok: false, code: "card_unavailable" };
}

const MAX_WEBHOOK_BYTES = 20_000;
const reply = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });

/** Kashier's server call. 200 = nothing more to do; 401 = not Kashier's signature; 5xx = send it again. */
export async function handleKashierWebhook(request: Request, deps: CardDeps | null): Promise<Response> {
  if (!deps) return reply(404);
  if (Number(request.headers.get("content-length") ?? 0) > MAX_WEBHOOK_BYTES) return reply(413);
  const text = await request.text();
  if (text.length > MAX_WEBHOOK_BYTES) return reply(413);
  let data: KashierWebhookData;
  try {
    const body = JSON.parse(text) as { data?: unknown };
    if (!body?.data || typeof body.data !== "object") return reply(400);
    data = body.data as KashierWebhookData;
  } catch {
    return reply(400);
  }
  const signed = verifyKashierWebhook(data, request.headers.get("x-kashier-signature"), deps.config.paymentApiKey);
  if (!signed) {
    // The first real webhook may differ from the documentation: the field NAMES say how, without any value.
    const names = Array.isArray(data.signatureKeys) ? data.signatureKeys.filter((k) => typeof k === "string" && /^[A-Za-z_]{1,40}$/.test(k)) : [];
    console.warn(`kashier webhook: signature refused (signed fields: ${names.slice(0, 20).join(",") || "none"})`);
    return reply(401);
  }
  const attemptId = signed.merchantOrderId;
  if (!attemptId || !CARD_ATTEMPT_ID.test(attemptId)) return reply(200);
  try {
    const result = await settleCardAttempt(deps, attemptId, "webhook");
    // it says paid and the lookup does not yet: ask to be told again
    return reply(result.kind === "pending" && signed.status === "SUCCESS" ? 503 : 200);
  } catch {
    console.error("kashier webhook: could not settle");
    return reply(502);
  }
}

const RECONCILE_BATCH = 200;
const RECONCILE_PARALLEL = 5;
/** The Worker waits 25 s: no new lookup is started after this long. */
const RECONCILE_BUDGET_MS = 15_000;
const RECENT_MS = 10 * 60_000;
const GIVE_UP_AFTER_MS = 60 * 60_000;

type DueRow = { attempt_id: string; expires_at: string };

/** Attempts still being paid first (soonest to close first), so old ones that keep failing cannot starve them. */
function byUrgency(rows: DueRow[], now: number): DueRow[] {
  const stale = (row: DueRow) => (Date.parse(row.expires_at) < now - RECENT_MS ? 1 : 0);
  return [...rows].sort((a, b) => stale(a) - stale(b) || Date.parse(a.expires_at) - Date.parse(b.expires_at));
}

function bearerMatches(header: string | null, secret: string): boolean {
  const given = Buffer.from(header ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** The periodic check, for payments whose webhook and return never arrived. Answers with counts only. */
export async function handleCardReconcile(request: Request, secret: string | null, deps: CardDeps | null, now = Date.now()): Promise<Response> {
  if (!secret || !deps) return reply(404);
  if (!bearerMatches(request.headers.get("authorization"), secret)) return reply(401);
  const { data, error } = await deps.db.rpc("marketplace_card_attempts_due", { p_limit: RECONCILE_BATCH });
  if (error || !Array.isArray(data)) return reply(502);
  const counts = { checked: 0, applied: 0, closed: 0, errors: 0 };
  const queue = byUrgency(data as DueRow[], now);
  const started = Date.now();
  const check = async ({ attempt_id: attemptId }: DueRow) => {
    counts.checked += 1;
    try {
      const result = await settleCardAttempt(deps, attemptId, "job");
      if (result.kind === "applied") counts.applied += 1;
      // Kashier's page closed an hour ago and no money is there: stop asking.
      else if (result.kind === "pending" && result.captured === 0 && now - Date.parse(result.expiresAt) > GIVE_UP_AFTER_MS) {
        const closed = await deps.db.rpc("marketplace_card_attempt_close", { p_attempt_id: attemptId });
        if (closed.error) counts.errors += 1;
        else counts.closed += 1;
      }
    } catch {
      counts.errors += 1;
    }
  };
  await Promise.all(
    Array.from({ length: RECONCILE_PARALLEL }, async () => {
      for (let row = queue.shift(); row && Date.now() - started < RECONCILE_BUDGET_MS; row = queue.shift()) await check(row);
    }),
  );
  return Response.json(counts, { headers: { "Cache-Control": "no-store" } });
}
