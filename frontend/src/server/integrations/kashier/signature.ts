import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Kashier webhook signature (developers.kashier.io/docs/webhooks): HMAC-SHA256 with the Payment API Key over the fields named in
 * `data.signatureKeys`, sorted, as `key=value&...` with RFC 3986 encoded values.
 */

/** RFC 3986: encodeURIComponent alone leaves !'()* bare, and masked card numbers contain `*`. */
function encode(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/** The fields a payment decision reads. An event whose signature does not cover one of them is refused. */
const REQUIRED_SIGNED = ["amount", "currency", "merchantOrderId", "status", "transactionId"] as const;

export type KashierWebhookData = Record<string, unknown>;

/** Returns ONLY the signed fields, or null. Nothing outside the returned object is authenticated. */
export function verifyKashierWebhook(
  data: KashierWebhookData,
  signature: string | null | undefined,
  paymentApiKey: string,
): Record<string, string> | null {
  const keys = data.signatureKeys;
  if (!signature || !/^[0-9a-f]{64}$/i.test(signature)) return null;
  if (!Array.isArray(keys) || !keys.every((key): key is string => typeof key === "string")) return null;
  if (!REQUIRED_SIGNED.every((key) => keys.includes(key))) return null;

  const signed: Record<string, string> = {};
  const parts: string[] = [];
  for (const key of [...keys].sort()) {
    const value = data[key];
    if (value === undefined) continue;
    if (value === null) {
      parts.push(encode(key));
      continue;
    }
    if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") return null;
    signed[key] = String(value);
    parts.push(`${encode(key)}=${encode(String(value))}`);
  }
  if (!REQUIRED_SIGNED.every((key) => key in signed)) return null;

  const expected = createHmac("sha256", paymentApiKey).update(parts.join("&")).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex")) ? signed : null;
}
