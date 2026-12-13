#!/usr/bin/env node
// Installs the shared media-ticket signing key on exactly two Workers. Default: the ACCEPTANCE pair below. With --production:
// aladdin-media-edge and aladdin-frontend-production (docs/guides/video-production-setup.md). Acceptance pair:
//   aladdin-media-edge-preview  secret TICKET_KEYS              = {"<kid>":"<base64url 32 bytes>"}
//   aladdin-frontend-preview    secret MEDIA_EDGE_TICKET_SECRET = "<the same base64url 32 bytes>"
//                               secret MEDIA_EDGE_TICKET_KID    = "<kid>"
// It does NOT enable edge delivery (MEDIA_EDGE_DELIVERY_ENABLED stays off), touch Production, DNS,
// R2 or any other Worker. Both target lists are fixed in this file; the only choice an argument makes is which of the two.
//
// Where the key exists, precisely:
//   - in this Node process's memory while it runs (never printed, logged, written to disk or put on
//     a command line; Node strings cannot be wiped, so it lives until the process exits);
//   - in the bodies of three HTTPS PUTs to api.cloudflare.com (TLS; the script refuses to run with
//     TLS verification disabled or NODE_OPTIONS set, and warns if extra CA certificates are trusted);
//   - in the two Workers' encrypted secrets (the API never returns secret values).
// The Cloudflare API token is read from the environment variable CF_MEDIA_KEY_TOKEN (set with
// `read -rs`, so it is not echoed or kept in shell history), removed from this process's
// environment at start, and never printed.
//
// Every secret PUT creates a new version of that Worker with the same code and deploys it at 100%
// immediately, so a full install creates 3 versions (1 media, 2 frontend). While edge delivery is
// off the app never reads these values, so users see no change. Later deploys keep the secrets.
//
// Modes (repository root; needs only Node 20+, no `pnpm install`):
//   node scripts/hosted-db/media-edge-ticket-key.mjs            checks only, changes nothing (default)
//   node scripts/hosted-db/media-edge-ticket-key.mjs --apply    checks, then installs a NEW key on both
//   node scripts/hosted-db/media-edge-ticket-key.mjs --verify   lists the secret NAMES on both Workers
//   node scripts/hosted-db/media-edge-ticket-key.mjs --remove   deletes the three secrets (recovery)
// Token: "Account > Workers Scripts > Edit" on the Aladdin account only, with an expiry within 24 h.
//   read -rsp 'Cloudflare API token: ' CF_MEDIA_KEY_TOKEN; echo; export CF_MEDIA_KEY_TOKEN
//   node scripts/hosted-db/media-edge-ticket-key.mjs --apply; unset CF_MEDIA_KEY_TOKEN

import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { pathToFileURL } from "node:url";

export const ACCOUNT_ID = "a4c2b7ac45e58a81691b9165492ce6a2";
const ACCEPTANCE_REF = "nxossqhdfltcqdwvbewi";
const LIVE_MARKERS = /kkpkgjrweysgvhvkhzun|aladdindecore\.com/;
const ACCEPTANCE_BUCKET = "aladdin-r2-acceptance-20261011-private";
const HYPERDRIVE_ID = "163eb6ad3a4c4b89840b28983999b995";
export const MEDIA = "aladdin-media-edge-preview";
export const FRONTEND = "aladdin-frontend-preview";

/** Production's Hyperdrive id is whatever the reviewed media Worker config says; the placeholder means "not created yet". */
export function productionHyperdriveId(toml = readFileSync(new URL("../../edge/media-worker/wrangler.toml", import.meta.url), "utf8")) {
  const top = toml.slice(0, toml.indexOf("\n[env."));
  return /\[\[hyperdrive\]\][^[]*?\nid = "([a-f0-9]{32})"/.exec(top)?.[1] ?? null;
}

const ACCEPTANCE = { production: false, media: MEDIA, frontend: FRONTEND, bucket: ACCEPTANCE_BUCKET, confirm: "install" };
const PRODUCTION = { production: true, media: "aladdin-media-edge", frontend: "aladdin-frontend-production", bucket: "aladdin-media-private", confirm: "install production" };
let target = ACCEPTANCE;
const MAX_TOKEN_LIFETIME_MS = 24 * 60 * 60 * 1000;
// Self-test only: a local mock of the Cloudflare API. Anything but loopback http is refused.
const API = process.env.MEDIA_EDGE_KEY_TEST_API ?? "https://api.cloudflare.com/client/v4";

/** Secret names per Worker, in install order (the media Worker first). */
export const SECRETS = Object.fromEntries(
  [ACCEPTANCE, PRODUCTION].flatMap((t) => [[t.media, ["TICKET_KEYS"]], [t.frontend, ["MEDIA_EDGE_TICKET_SECRET", "MEDIA_EDGE_TICKET_KID"]]]),
);

/** A new key id: `k` + UTC yyyymmddhhmm (13 chars, matches both sides' ^[a-z0-9]{1,16}$). */
export function newKid(now = new Date()) {
  return `k${now.toISOString().slice(0, 16).replace(/[-T:]/g, "")}`;
}

/** The three secret values for one key, in the formats edge/media-worker/src/ticket.ts and frontend/src/lib/env/storage.ts accept. */
export function secretValues(kid, keyBytes) {
  if (!/^[a-z0-9]{1,16}$/.test(kid) || keyBytes.length < 32) throw new Error("internal: bad key shape");
  const secret = keyBytes.toString("base64url");
  return { TICKET_KEYS: JSON.stringify({ [kid]: secret }), MEDIA_EDGE_TICKET_SECRET: secret, MEDIA_EDGE_TICKET_KID: kid };
}

function checkTransport() {
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0") throw new Error("NODE_TLS_REJECT_UNAUTHORIZED=0 disables TLS checks. Unset it and rerun.");
  if (process.env.NODE_OPTIONS) throw new Error("NODE_OPTIONS is set (it can load code into this process). Unset it for this run.");
  if (process.env.NODE_EXTRA_CA_CERTS) console.warn(`Warning: NODE_EXTRA_CA_CERTS adds trusted CAs (${process.env.NODE_EXTRA_CA_CERTS}).`);
  if (process.env.MEDIA_EDGE_KEY_TEST_API && !/^http:\/\/127\.0\.0\.1:\d+(\/|$)/.test(API)) throw new Error("MEDIA_EDGE_KEY_TEST_API must be a loopback http URL.");
}

async function api(token, method, path, body) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await response.json().catch(() => ({}));
  return { ok: response.ok && json.success !== false, status: response.status, json };
}

const redact = (text, hidden) => hidden.filter(Boolean).reduce((out, h) => out.split(h).join("<hidden>"), text);
const apiErrors = (json, hidden) =>
  redact((json.errors ?? []).map((e) => `${e.code ?? ""} ${e.message ?? ""}`.trim()).join("; "), hidden) || "no detail";

/** Short-lived, one account, no R2 / Hyperdrive rights. Throws on anything else. */
async function checkToken(token) {
  let verify = await api(token, "GET", "/user/tokens/verify");
  if (!verify.ok) verify = await api(token, "GET", `/accounts/${ACCOUNT_ID}/tokens/verify`);
  if (!verify.ok) throw new Error(`The token was refused (HTTP ${verify.status}): ${apiErrors(verify.json, [token])}`);
  if (verify.json.result?.status !== "active") throw new Error("The token is not active.");
  const expires = Date.parse(verify.json.result?.expires_on ?? "");
  if (!Number.isFinite(expires)) throw new Error("The token has no expiry. Create one that expires within 24 hours.");
  if (expires - Date.now() > MAX_TOKEN_LIFETIME_MS) throw new Error("The token expires more than 24 hours from now. Create a shorter-lived one.");

  const accounts = await api(token, "GET", "/accounts?per_page=50");
  if (!accounts.ok) throw new Error(`Cannot list accounts (HTTP ${accounts.status}): ${apiErrors(accounts.json, [token])}`);
  const ids = (accounts.json.result ?? []).map((a) => a.id);
  if (ids.length !== 1 || ids[0] !== ACCOUNT_ID) throw new Error(`The token must see exactly the Aladdin account ${ACCOUNT_ID}; it sees ${ids.length} account(s).`);

  // Least privilege, checked from the outside: these must be refused.
  for (const [label, path] of [["R2", `/accounts/${ACCOUNT_ID}/r2/buckets`], ["Hyperdrive", `/accounts/${ACCOUNT_ID}/hyperdrive/configs`]]) {
    if ((await api(token, "GET", path)).ok) throw new Error(`The token can read ${label}. Use a token with only Workers Scripts: Edit.`);
  }
}

const bindingsOf = (settings) => settings.json.result?.bindings ?? [];
// The verified sender address is on the live domain in every environment; it is not a resource or a destination.
const resourcesOf = (bindings) => bindings.filter((b) => !(b.type === "plain_text" && b.name === "EMAIL_FROM"));
const text = (bindings, name) => bindings.find((b) => b.name === name && b.type === "plain_text")?.text;

/**
 * A secret change deploys the Worker's LATEST version. Production keeps uploaded, not yet deployed versions (Workers Builds),
 * so changing a secret then would put unreleased code live. Refuse unless the latest version is the one serving 100%.
 */
async function checkLatestIsLive(token, name) {
  const base = `/accounts/${ACCOUNT_ID}/workers/scripts/${name}`;
  const deployments = await api(token, "GET", `${base}/deployments`);
  const versions = await api(token, "GET", `${base}/versions`);
  if (!deployments.ok || !versions.ok) throw new Error(`Cannot read ${name} versions. Stopped; no changes were made.`);
  const live = deployments.json.result?.deployments?.[0]?.versions ?? [];
  const latest = [...(versions.json.result?.items ?? [])].sort((a, b) => b.number - a.number)[0]?.id;
  if (!latest || live.length !== 1 || live[0].percentage !== 100 || live[0].version_id !== latest) {
    throw new Error(`${name}: the latest uploaded version is not the one serving 100% of traffic, so a secret change would release it. Run this right after a release is promoted. No changes were made.`);
  }
}

/** Both Workers exist and are wired to the chosen environment's resources only. Throws on anything else. */
async function checkTargets(token) {
  const { media: mediaName, frontend: frontName, bucket: wantedBucket, production } = target;
  const scripts = await api(token, "GET", `/accounts/${ACCOUNT_ID}/workers/scripts`);
  if (!scripts.ok) throw new Error(`Cannot list Workers (HTTP ${scripts.status}): ${apiErrors(scripts.json, [token])}. The token needs Workers Scripts: Edit.`);
  const names = new Set((scripts.json.result ?? []).map((s) => s.id));
  for (const name of [mediaName, frontName]) if (!names.has(name)) throw new Error(`Worker ${name} does not exist on the account. No changes were made.`);

  const settings = {};
  for (const name of [mediaName, frontName]) {
    const s = await api(token, "GET", `/accounts/${ACCOUNT_ID}/workers/scripts/${name}/settings`);
    if (!s.ok) throw new Error(`Cannot read ${name} settings (HTTP ${s.status}): ${apiErrors(s.json, [token])}`);
    const resources = JSON.stringify(resourcesOf(bindingsOf(s)));
    if (!production && LIVE_MARKERS.test(resources)) throw new Error(`${name} references a Production resource. Stopped; no changes were made.`);
    if (production && (resources.includes(ACCEPTANCE_REF) || resources.includes(ACCEPTANCE_BUCKET))) throw new Error(`${name} references an Acceptance resource. Stopped; no changes were made.`);
    settings[name] = bindingsOf(s);
  }

  const media = settings[mediaName];
  const bucket = media.find((b) => b.type === "r2_bucket" && b.name === "MEDIA_BUCKET")?.bucket_name;
  const hyperdrive = media.find((b) => b.type === "hyperdrive" && b.name === "HYPERDRIVE")?.id;
  const wantedHyperdrive = production ? (process.env.MEDIA_EDGE_KEY_TEST_HYPERDRIVE && process.env.MEDIA_EDGE_KEY_TEST_API ? process.env.MEDIA_EDGE_KEY_TEST_HYPERDRIVE : productionHyperdriveId()) : HYPERDRIVE_ID;
  if (!wantedHyperdrive) throw new Error("edge/media-worker/wrangler.toml has no Production Hyperdrive id yet. No changes were made.");
  if (bucket !== wantedBucket) throw new Error(`${mediaName} is not bound to the expected bucket. Stopped; no changes were made.`);
  if (hyperdrive !== wantedHyperdrive) throw new Error(`${mediaName} is not bound to the expected Hyperdrive. Stopped; no changes were made.`);

  const front = settings[frontName];
  // Production's Supabase address is a build-time value, not a Worker variable; its bucket name identifies it.
  if (!production && text(front, "NEXT_PUBLIC_SUPABASE_URL") !== `https://${ACCEPTANCE_REF}.supabase.co`) throw new Error(`${frontName} is not on the Acceptance Supabase project. Stopped; no changes were made.`);
  if (text(front, "R2_PRIVATE_BUCKET") !== wantedBucket) throw new Error(`${frontName} is not on the expected R2 bucket. Stopped; no changes were made.`);
  if (text(front, "MEDIA_EDGE_DELIVERY_ENABLED") === "true") throw new Error(`${frontName} already has edge delivery enabled. Turn it off before changing keys.`);
  for (const name of SECRETS[frontName]) {
    if (front.some((b) => b.name === name && b.type !== "secret_text")) throw new Error(`${frontName} has ${name} as a plain variable; remove it first.`);
  }
  if (production) for (const name of [mediaName, frontName]) await checkLatestIsLive(token, name);
  return settings;
}

async function secretNames(token, worker) {
  const listed = await api(token, "GET", `/accounts/${ACCOUNT_ID}/workers/scripts/${worker}/secrets`);
  if (!listed.ok) throw new Error(`Cannot list ${worker} secrets (HTTP ${listed.status}): ${apiErrors(listed.json, [token])}`);
  return (listed.json.result ?? []).map((s) => s.name);
}

async function report(token) {
  let complete = true;
  for (const worker of [target.media, target.frontend]) {
    const names = await secretNames(token, worker);
    for (const name of SECRETS[worker]) {
      const present = names.includes(name);
      complete &&= present;
      console.log(`  ${worker}: ${name} ${present ? "installed" : "MISSING"}`);
    }
  }
  return complete;
}

async function apply(token, rl) {
  const kid = newKid();
  const keyBytes = randomBytes(32);
  const values = secretValues(kid, keyBytes);
  keyBytes.fill(0);
  const hidden = [token, values.MEDIA_EDGE_TICKET_SECRET, values.TICKET_KEYS];
  console.log(`\nA new 256-bit key was generated in memory (key id ${kid}; the id is not secret).`);
  console.log("It will replace any existing ticket key on both Workers. Each secret change deploys a new Worker version immediately.");
  if ((await rl.question(`Type ${target.confirm} to continue, anything else to stop: `)).trim() !== target.confirm) throw new Error("Stopped: no changes were made.");

  const done = [];
  for (const worker of [target.media, target.frontend]) {
    for (const name of SECRETS[worker]) {
      const put = await api(token, "PUT", `/accounts/${ACCOUNT_ID}/workers/scripts/${worker}/secrets`, { name, text: values[name], type: "secret_text" });
      if (!put.ok) {
        const where = done.length ? `Already changed: ${done.join(", ")}.` : "Nothing was changed.";
        throw new Error(`Setting ${worker} ${name} failed (HTTP ${put.status}): ${apiErrors(put.json, hidden)}. ${where} Rerun --apply to install a fresh key on both (see README "Recovery").`);
      }
      done.push(`${worker} ${name}`);
      console.log(`  set ${worker}: ${name}`);
    }
  }
  console.log("\nVerifying (names only):");
  if (!(await report(token))) throw new Error("A secret is missing after install. Rerun --apply.");
  console.log(`\nDone. Key id ${kid} is installed on both Workers. Edge delivery is still OFF.`);
}

async function remove(token, rl) {
  console.log(`\nThis deletes ${SECRETS[target.media].join(", ")} from ${target.media} and ${SECRETS[target.frontend].join(", ")} from ${target.frontend}.`);
  console.log("Each delete deploys a new Worker version immediately. Private media on the edge then answers 404 (fail closed).");
  if ((await rl.question("Type remove to continue, anything else to stop: ")).trim() !== "remove") throw new Error("Stopped: no changes were made.");
  if (target.production) for (const name of [target.media, target.frontend]) await checkLatestIsLive(token, name);
  for (const worker of [target.frontend, target.media]) {
    const names = await secretNames(token, worker);
    for (const name of SECRETS[worker].filter((n) => names.includes(n))) {
      const del = await api(token, "DELETE", `/accounts/${ACCOUNT_ID}/workers/scripts/${worker}/secrets/${name}`);
      if (!del.ok) throw new Error(`Deleting ${worker} ${name} failed (HTTP ${del.status}): ${apiErrors(del.json, [token])}. Rerun --remove.`);
      console.log(`  deleted ${worker}: ${name}`);
    }
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--production")) target = PRODUCTION;
  const rest = args.filter((a) => a !== "--production");
  const mode = rest[0] ?? "--check";
  if (!["--check", "--apply", "--verify", "--remove"].includes(mode) || rest.length > 1) {
    throw new Error("Usage: media-edge-ticket-key.mjs [--production] [--check | --apply | --verify | --remove]. Targets are fixed in the script.");
  }
  const token = process.env.CF_MEDIA_KEY_TOKEN ?? "";
  delete process.env.CF_MEDIA_KEY_TOKEN;
  checkTransport();
  if (!token) throw new Error("Set the token first: read -rsp 'Cloudflare API token: ' CF_MEDIA_KEY_TOKEN; echo; export CF_MEDIA_KEY_TOKEN");

  console.log(`${target.production ? "PRODUCTION" : "Acceptance only"}: ${target.media} and ${target.frontend} on account ${ACCOUNT_ID}.\n`);
  await checkToken(token);
  console.log("Token: active, expires within 24 h, sees only the Aladdin account, cannot read R2 or Hyperdrive.");
  await checkTargets(token);
  console.log("Targets: both Workers exist and are bound to the expected resources; edge delivery is off.");
  console.log("\nCurrent secrets (names only):");
  await report(token);

  if (mode === "--check" || mode === "--verify") {
    if (mode === "--check") console.log("\nChecks passed. Nothing was changed. Rerun with --apply to install a new key.");
    return;
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    await (mode === "--apply" ? apply(token, rl) : remove(token, rl));
    console.log("Now run `clear` and `unset CF_MEDIA_KEY_TOKEN`, and delete the API token in the Cloudflare dashboard.");
  } finally {
    rl.close();
  }
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1] ?? "")).href) {
  main().catch((error) => { console.error(`\n${error.message}`); process.exit(1); });
}
