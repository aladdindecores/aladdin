// Kashier SANDBOX check, run by the owner: node scripts/kashier-sandbox.mjs create | status <sessionId>
// Reads .local/kashier.env (git-ignored). Test host only. Never prints a key.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const HOST = "https://test-api.kashier.io";
let env;
try {
  env = Object.fromEntries(
    readFileSync(".local/kashier.env", "utf8").split(/\r?\n/)
      .filter((line) => line.includes("=") && !line.startsWith("#"))
      .map((line) => [line.slice(0, line.indexOf("=")).trim(), line.slice(line.indexOf("=") + 1).trim()]),
  );
} catch {
  mkdirSync(".local", { recursive: true });
  writeFileSync(".local/kashier.env", "KASHIER_MERCHANT_ID=\nKASHIER_PAYMENT_API_KEY=\nKASHIER_SECRET_KEY=\n");
  console.log("Created .local/kashier.env. Fill in the three TEST values, then run again.");
  process.exit(1);
}
const { KASHIER_MERCHANT_ID: merchantId, KASHIER_PAYMENT_API_KEY: paymentKey, KASHIER_SECRET_KEY: secretKey } = env;
if (!merchantId || !paymentKey || !secretKey) throw new Error(".local/kashier.env: fill in all three values");
if (secretKey.startsWith("ksk_live_")) throw new Error("This script takes TEST keys only");

async function call(path, init = {}) {
  const response = await fetch(`${HOST}${path}`, { ...init, headers: { Authorization: secretKey, ...init.headers } });
  const text = await response.text();
  const clean = [secretKey, paymentKey].reduce((t, key) => t.replaceAll(key, "[key]"), text).replace(/kcs_test_[\w-]+/g, "[clientSecret]");
  console.log(`HTTP ${response.status}`);
  return { ok: response.ok, text, clean };
}

const [command, sessionId] = process.argv.slice(2);
if (command === "create") {
  const result = await call("/v3/payment/sessions", {
    method: "POST",
    headers: { "api-key": paymentKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      merchantId, amount: "5.00", currency: "EGP", order: `sandbox-${Date.now()}`, type: "one-time", display: "ar",
      expireAt: new Date(Date.now() + 30 * 60_000).toISOString(), maxFailureAttempts: 3, allowedMethods: "card,wallet",
      merchantRedirect: "https://aladdindecore.com/market",
      customer: { email: "sandbox@example.com", reference: "sandbox" },
    }),
  });
  if (!result.ok) { console.log(result.clean.slice(0, 600)); process.exit(1); }
  const session = JSON.parse(result.text);
  writeFileSync(".local/kashier-pay-url.txt", `${session.sessionUrl}\n`);
  console.log(`sessionId: ${session.sessionId}`);
  console.log("Open the address in .local/kashier-pay-url.txt and pay with test card 5123450000000008, expiry 06/25, CVV 100.");
} else if (command === "status" && sessionId) {
  const result = await call(`/v3/payment/sessions/${encodeURIComponent(sessionId)}/payment`);
  writeFileSync(".local/kashier-status.json", result.clean);
  console.log("Saved (keys removed) to .local/kashier-status.json");
} else {
  console.log("usage: node scripts/kashier-sandbox.mjs create | status <sessionId>");
}
