import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { PLANS, ONE_ACCOUNT_PENDING, PRODUCTION_RESTORE_VERIFIED_SNAPSHOTS, checkAcceptance, checkAcceptancePost, checkRecovery, pendingDrift } from "./acceptance-gate.mjs";

const here = (p) => new URL(p, import.meta.url);
const read = (p) => readFileSync(here(p), "utf8");
const NAME = "prod-one-account";
const P = () => PLANS[NAME];
const local = () => readdirSync(here("../../supabase/migrations/")).filter((f) => f.endsWith(".sql")).map((f) => f.slice(0, 14));
const filler = Array.from({ length: 332 }, (_, i) => ({ local: `2026010100${String(i).padStart(4, "0")}`, remote: `2026010100${String(i).padStart(4, "0")}` }));
const production = (applied = false) => ({ migrations: [...filler, { local: "20261218140001", remote: "20261218140001" }, ...P().pending.map((v) => ({ local: v, remote: applied ? v : "" }))] });
const dry = () => ({ dryRun: true, migrations: P().pending.map((v) => `${v}_x.sql`) });
const gate = { plan: NAME, target: "production" };

test("Production 333 -> 341: eight migrations in one plain push, between two permission contracts", () => {
  const p = P();
  assert.equal(p.target, "production");
  assert.equal(p.applied, 333);
  assert.equal(p.latest, "20261218140001");
  assert.equal(p.pending, ONE_ACCOUNT_PENDING);
  assert.equal(p.pending.length, 8);
  assert.deepEqual(p.pending, [...p.pending].sort());
  assert.equal(p.outOfOrder, undefined);
  assert.ok(p.pending.every((v) => v > p.latest), "no --include-all");
  for (const v of [p.preContract, p.postContract]) assert.ok(existsSync(here(`../../supabase/permissions/${v}.json`)), v);
});

test("the eight run in version order: the plans migration sits between one-account and 1B-2", () => {
  assert.deepEqual(P().pending, ["20261220090001", "20261220100001", "20261221090001", "20261221090002", "20261221090003", "20261221090004", "20261221090005", "20261221100001"]);
  assert.equal(P().preContract, "20261218140001");
  assert.equal(P().postContract, "20261221100001");
});

test("this checkout has exactly the planned migrations between Production's latest and the end of the plan", () => {
  assert.deepEqual(pendingDrift({ plan: NAME, localVersions: local().filter((v) => v <= P().pending.at(-1)) }), { unplanned: [], missing: [] });
});

test("the gate passes the Production history and dry run, and refuses a partial push", () => {
  assert.deepEqual(checkAcceptance({ ...gate, list: production(), dry: dry(), localVersions: local() }), []);
  assert.deepEqual(checkAcceptancePost({ ...gate, list: production(true) }), []);
  const partial = { migrations: production(true).migrations.map((r) => (r.local === P().pending.at(-1) ? { local: r.local, remote: "" } : r)) };
  assert.ok(checkAcceptancePost({ ...gate, list: partial }).some((x) => /still pending/.test(x)));
});

test("recovery is a snapshot restore only: no label, or a snapshot taken before 333, is refused", () => {
  assert.equal(P().freshBackup, true);
  assert.deepEqual(P().fixes, []);
  assert.ok(checkRecovery({ plan: NAME, label: "" }).some((x) => /needs --backup-label/.test(x)));
  const stale = Object.keys(PRODUCTION_RESTORE_VERIFIED_SNAPSHOTS).find((k) => PRODUCTION_RESTORE_VERIFIED_SNAPSHOTS[k].migrations < 333);
  assert.ok(checkRecovery({ plan: NAME, label: stale }).some((x) => /needs one taken at 333 or later/.test(x)));
  assert.ok(checkRecovery({ plan: NAME, label: "aladdin-production-20261212T143007Z" }).length > 0, "a 282 snapshot never satisfies the gate");
  assert.deepEqual(checkRecovery({ plan: NAME, label: "aladdin-production-20261222T095352Z" }), [], "the pinned 333 snapshot satisfies the gate");
});

test("the measured catalog changes are pinned", () => {
  assert.ok(P().changed.length > 0, "run the workflow one-account-apply-proof and paste its measured list into ONE_ACCOUNT_CHANGED");
});

test("the Production scripts know the plan and never use --include-all; the Acceptance scripts do not", () => {
  for (const f of ["production-apply.sh", "production-preflight.sh"]) assert.ok(read(`./${f}`).includes(`"$PLAN" = "${NAME}" ]`), f);
  for (const f of ["acceptance-apply.sh", "acceptance-preflight.sh"]) assert.ok(!read(`./${f}`).includes(NAME), f);
  assert.ok(!/(sb|supabase)[^\n"]*--include-all|migration repair|db reset/.test(read("./production-apply.sh").replace(/^#.*$/gm, "")));
});
