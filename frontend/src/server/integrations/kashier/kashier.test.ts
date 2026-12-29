import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { parseKashierEnv, type KashierConfig } from "@/lib/env/kashier";
import { createKashierSession, KashierError } from "./client";
import { verifyKashierWebhook } from "./signature";

// The worked example published at developers.kashier.io/docs/webhooks (illustrative key, not ours).
const data = {
  amount: 1,
  channel: "online | e-commerce",
  currency: "EGP",
  kashierOrderId: "9ad06b17-755b-4e21-9774-aff3e2726ac9",
  merchantOrderId: "1653481557813",
  method: "card",
  orderReference: "TEST-ORD-38855",
  status: "SUCCESS",
  transactionId: "TX-249893963",
  transactionResponseCode: "00",
  signatureKeys: [
    "amount", "channel", "currency", "kashierOrderId", "merchantOrderId",
    "method", "orderReference", "status", "transactionId", "transactionResponseCode",
  ],
};
const DIGEST = "9610477b2255b2a8ef84fd89adfaa5f1305ff9c20324205851890f1ea03109f4";

describe("verifyKashierWebhook", () => {
  it("accepts the published example, whatever the order of signatureKeys and the hex case", () => {
    expect(verifyKashierWebhook(data, DIGEST, "11111")).toMatchObject({ amount: "1", status: "SUCCESS" });
    const reversed = { ...data, signatureKeys: [...data.signatureKeys].reverse() };
    expect(verifyKashierWebhook(reversed, DIGEST.toUpperCase(), "11111")).not.toBeNull();
  });

  it("returns signed fields only", () => {
    expect(verifyKashierWebhook({ ...data, extra: "unsigned" }, DIGEST, "11111")).not.toHaveProperty("extra");
  });

  it("refuses a changed amount, another key, and a missing or malformed signature", () => {
    expect(verifyKashierWebhook({ ...data, amount: 2 }, DIGEST, "11111")).toBeNull();
    expect(verifyKashierWebhook(data, DIGEST, "22222")).toBeNull();
    for (const bad of [null, undefined, "", "zz", DIGEST.slice(2)]) expect(verifyKashierWebhook(data, bad, "11111")).toBeNull();
  });

  it("refuses a signature that does not cover a field the payment decision reads", () => {
    const signatureKeys = data.signatureKeys.filter((key) => key !== "amount");
    const digest = createHmac("sha256", "11111").update("anything").digest("hex");
    expect(verifyKashierWebhook({ ...data, signatureKeys }, digest, "11111")).toBeNull();
  });

  it("encodes * as %2A (masked card numbers)", () => {
    const masked = { ...data, card: "512345******0008", signatureKeys: ["amount", "card", "currency", "merchantOrderId", "status", "transactionId"] };
    const signed = "amount=1&card=512345%2A%2A%2A%2A%2A%2A0008&currency=EGP&merchantOrderId=1653481557813&status=SUCCESS&transactionId=TX-249893963";
    const digest = createHmac("sha256", "11111").update(signed).digest("hex");
    expect(verifyKashierWebhook(masked, digest, "11111")).not.toBeNull();
  });
});

describe("parseKashierEnv", () => {
  const set = { KASHIER_MODE: "test", KASHIER_MERCHANT_ID: "MID-0", KASHIER_PAYMENT_API_KEY: "pk", KASHIER_SECRET_KEY: "ksk_test_x", APP_ENV: "staging" };

  it("is off when nothing is set", () => {
    expect(parseKashierEnv({ KASHIER_MODE: "" })).toBeNull();
    expect(parseKashierEnv(set)).toMatchObject({ mode: "test" });
  });

  it("refuses a partial set, live keys off Production and a key of the other mode", () => {
    expect(() => parseKashierEnv({ ...set, KASHIER_SECRET_KEY: "" })).toThrow("KASHIER_SECRET_KEY");
    expect(() => parseKashierEnv({ ...set, KASHIER_MODE: "live", KASHIER_SECRET_KEY: "ksk_live_x" })).toThrow("only on Production");
    expect(() => parseKashierEnv({ ...set, KASHIER_SECRET_KEY: "ksk_live_x" })).toThrow("other mode");
  });
});

describe("createKashierSession", () => {
  const config: KashierConfig = { mode: "test", merchantId: "MID-0", paymentApiKey: "pk", secretKey: "ksk_test_x" };
  const input = {
    amount: "10.00", orderRef: "o-1", expireAt: new Date("2027-01-01T00:00:00Z"), language: "en" as const,
    returnUrl: "https://example.test/r", webhookUrl: "https://example.test/w", customer: { email: "a@example.test", reference: "u-1" },
  };
  const url = "https://payments.kashier.io/sessions/s1#kcs_test_secret";

  it("posts to the test host with both keys", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ sessionId: "s1", sessionUrl: url, status: "CREATED" }));
    await expect(createKashierSession(config, input, fetcher)).resolves.toEqual({ sessionId: "s1", sessionUrl: url });
    const [target, init] = fetcher.mock.calls[0]!;
    expect(target).toBe("https://test-api.kashier.io/v3/payment/sessions");
    expect(init.headers).toMatchObject({ Authorization: "ksk_test_x", "api-key": "pk" });
    expect(JSON.parse(init.body)).toMatchObject({ amount: "10.00", currency: "EGP", order: "o-1", merchantId: "MID-0" });
  });

  it("fails without leaking a key, and refuses a payment page on another host", async () => {
    const refused = vi.fn().mockResolvedValue(new Response("ksk_test_x", { status: 403 }));
    const error = await createKashierSession(config, input, refused).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(KashierError);
    expect((error as Error).message).toBe("Kashier create session failed (HTTP 403)");
    const elsewhere = vi.fn().mockResolvedValue(Response.json({ sessionId: "s1", sessionUrl: "https://evil.example/s1" }));
    await expect(createKashierSession(config, input, elsewhere)).rejects.toBeInstanceOf(KashierError);
  });
});
