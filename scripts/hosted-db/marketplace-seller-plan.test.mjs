// Plan "prod-marketplace-seller" (Production, 315 -> 320: the three migrations of PR #433 and the two of PR #436). No network, no database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { PLANS, FORWARD_FIX, checkAcceptance, checkAcceptancePost, checkRecovery } from "./acceptance-gate.mjs";

const here = (f) => new URL(f, import.meta.url);
const read = (f) => readFileSync(here(f), "utf8");
const name = "prod-marketplace-seller";
const P = PLANS[name];
const versions = readdirSync(here("../../supabase/migrations")).filter((f) => f.endsWith(".sql")).map((f) => f.slice(0, 14));
const history = (done) => [...Array.from({ length: P.applied - 1 }, (_, i) => String(20200000000000 + i)), P.latest, ...done].sort().map((v) => ({ local: v, remote: v }));
const list = { migrations: [...history([]), ...P.pending.map((v) => ({ local: v, remote: null }))] };
const dry = { dryRun: true, migrations: P.pending.map((x) => `${x}_x.sql`) };

test("five migrations on top of 315 / 20261213100002, and the gate accepts exactly that", () => {
  assert.deepEqual([P.applied, P.latest, P.pending], [315, "20261213100002", ["20261213110001", "20261213120001", "20261213130001", "20261214100001", "20261214110001"]]);
  assert.equal(versions.filter((v) => v <= P.latest).length, P.applied);
  assert.deepEqual(checkAcceptance({ target: "production", plan: name, list, dry, localVersions: versions }), []);
  assert.notDeepEqual(checkAcceptance({ target: "acceptance", plan: name, list, dry, localVersions: versions }), []);
  assert.deepEqual(checkAcceptancePost({ target: "production", plan: name, list: { migrations: history(P.pending) } }), []);
});

test("recovery is the two pinned forward-fixes, and the permission contracts exist", () => {
  const shas = Object.fromEntries(["marketplace-seller", "marketplace-media-colors"].map((k) => [k, createHash("sha256").update(readFileSync(here(FORWARD_FIX[k].file))).digest("hex")]));
  assert.deepEqual(checkRecovery({ plan: name, label: "", forwardFixSha256: shas }), []);
  assert.notDeepEqual(checkRecovery({ plan: name, label: "", forwardFixSha256: { ...shas, "marketplace-media-colors": "0".repeat(64) } }), []);
  assert.notDeepEqual(checkRecovery({ plan: name, label: "", forwardFixSha256: { ...shas, "marketplace-seller": "0".repeat(64) } }), []);
  for (const v of [P.preContract, P.postContract]) assert.ok(read(`../../supabase/permissions/${v}.json`).includes(`"${v}"`), v);
});

test("the production scripts accept the plan", () => {
  for (const f of ["production-apply.sh", "production-preflight.sh"]) assert.ok(read(`./${f}`).includes(`|| "$PLAN" = "${name}" `), f);
});
