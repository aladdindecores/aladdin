// Plan "prod-one-account-phase2" (Production): 341 -> 343, one business per account + cancel invitation / co-owner removal. No network, no database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { PLANS, FORWARD_FIX, checkAcceptance, checkAcceptancePost, checkRecovery } from "./acceptance-gate.mjs";

const here = (f) => new URL(f, import.meta.url);
const read = (f) => readFileSync(here(f), "utf8");
const name = "prod-one-account-phase2";
const P = PLANS[name];
const PENDING = ["20261223090001", "20261224090001"];
const released = readdirSync(here("../../supabase/migrations")).filter((f) => f.endsWith(".sql")).map((f) => f.slice(0, 14)).filter((v) => v <= PENDING.at(-1));
const history = (done) => [...Array.from({ length: P.applied - 1 }, (_, i) => String(20200000000000 + i)), P.latest, ...done].sort().map((v) => ({ local: v, remote: v }));
const list = { migrations: [...history([]), ...P.pending.map((v) => ({ local: v, remote: null }))] };
const dry = { dryRun: true, migrations: P.pending.map((x) => `${x}_x.sql`) };

test("two migrations on top of 341 / 20261221100001, accepted on Production only", () => {
  assert.deepEqual([P.target, P.applied, P.latest, P.pending], ["production", 341, "20261221100001", PENDING]);
  assert.equal(released.filter((v) => v <= P.latest).length, P.applied);
  assert.deepEqual(released.filter((v) => v > P.latest).sort(), PENDING);
  assert.deepEqual(checkAcceptance({ target: "production", plan: name, list, dry, localVersions: released }), []);
  assert.notDeepEqual(checkAcceptance({ target: "acceptance", plan: name, list, dry, localVersions: released }), []);
  assert.deepEqual(checkAcceptancePost({ target: "production", plan: name, list: { migrations: history(P.pending) } }), []);
});

test("recovery is the pinned forward-fix, with no fresh snapshot needed", () => {
  assert.equal(P.freshBackup, undefined);
  assert.deepEqual(P.fixes, ["one-account-phase2"]);
  const sha = createHash("sha256").update(readFileSync(here(FORWARD_FIX["one-account-phase2"].file))).digest("hex");
  assert.deepEqual(checkRecovery({ plan: name, label: "", forwardFixSha256: { "one-account-phase2": sha } }), []);
  assert.notDeepEqual(checkRecovery({ plan: name, label: "", forwardFixSha256: { "one-account-phase2": "0".repeat(64) } }), []);
});

test("the permission contracts exist and the measured changes are pinned", () => {
  for (const v of [P.preContract, P.postContract]) assert.ok(read(`../../supabase/permissions/${v}.json`).includes(`"${v}"`), v);
  assert.ok(P.changed.length > 0, "run the workflow one-account-phase2-apply-proof and paste its measured list");
});

test("the Production scripts accept the plan and the Acceptance scripts do not", () => {
  for (const f of ["production-apply.sh", "production-preflight.sh"]) assert.ok(read(`./${f}`).includes(`[ "$PLAN" = "${name}" ]`), f);
  for (const f of ["acceptance-apply.sh", "acceptance-preflight.sh"]) assert.ok(!read(`./${f}`).includes(name), f);
});
