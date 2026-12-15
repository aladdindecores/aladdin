// Plan "prod-marketplace-media-colors" (Production, 318 -> 320: the two migrations of the seller product page, on top of prod-marketplace-seller). No network, no database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { PLANS, FORWARD_FIX, checkAcceptance, checkAcceptancePost, checkRecovery } from "./acceptance-gate.mjs";

const here = (f) => new URL(f, import.meta.url);
const read = (f) => readFileSync(here(f), "utf8");
const name = "prod-marketplace-media-colors";
const P = PLANS[name];
const versions = readdirSync(here("../../supabase/migrations")).filter((f) => f.endsWith(".sql")).map((f) => f.slice(0, 14));
const history = (done) => [...Array.from({ length: P.applied - 1 }, (_, i) => String(20200000000000 + i)), P.latest, ...done].sort().map((v) => ({ local: v, remote: v }));
const list = { migrations: [...history([]), ...P.pending.map((v) => ({ local: v, remote: null }))] };
const dry = { dryRun: true, migrations: P.pending.map((x) => `${x}_x.sql`) };

test("two migrations on top of 318 / 20261213130001, and the gate accepts exactly that", () => {
  assert.deepEqual([P.applied, P.latest, P.pending], [318, "20261213130001", ["20261214100001", "20261214110001"]]);
  assert.equal(versions.filter((v) => v <= P.latest).length, P.applied);
  assert.deepEqual(checkAcceptance({ target: "production", plan: name, list, dry, localVersions: versions }), []);
  assert.notDeepEqual(checkAcceptance({ target: "acceptance", plan: name, list, dry, localVersions: versions }), []);
  assert.deepEqual(checkAcceptancePost({ target: "production", plan: name, list: { migrations: history(P.pending) } }), []);
});

test("recovery is the pinned forward-fix, and the permission contracts exist", () => {
  const sha = createHash("sha256").update(readFileSync(here(FORWARD_FIX["marketplace-media-colors"].file))).digest("hex");
  assert.deepEqual(checkRecovery({ plan: name, label: "", forwardFixSha256: { "marketplace-media-colors": sha } }), []);
  assert.notDeepEqual(checkRecovery({ plan: name, label: "", forwardFixSha256: { "marketplace-media-colors": "0".repeat(64) } }), []);
  for (const v of [P.preContract, P.postContract]) assert.ok(read(`../../supabase/permissions/${v}.json`).includes(`"${v}"`), v);
});

test("the production scripts accept the plan", () => {
  for (const f of ["production-apply.sh", "production-preflight.sh"]) assert.ok(read(`./${f}`).includes(`|| "$PLAN" = "${name}" `), f);
});
