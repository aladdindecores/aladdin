#!/usr/bin/env node
/**
 * Measurement and recovery proof for the prod-one-account-phase2 plan (docs/operations/ONE_ACCOUNT_PHASE2_PRODUCTION_PLAN_20261223.md). Runs on a throwaway CI
 * runner (.github/workflows/one-account-phase2-apply-proof.yml). The local container holds what Production holds today (341 migrations). It snapshots the catalog,
 * applies the two migrations the way the release does, compares the MEASURED changes with the pinned list, then runs the pinned forward-fix and requires the
 * catalog to be identical to the first snapshot. Never connects to a hosted database and needs no secret.
 */
import { readFileSync, readdirSync, renameSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { load, diff } from "./catalog-diff.mjs";
import { PLANS } from "./acceptance-gate.mjs";

const C = process.env.SCRATCH_CONTAINER || "supabase_db_aladdin";
const P = PLANS["prod-one-account-phase2"];
const here = dirname(fileURLToPath(import.meta.url));
const fingerprint = readFileSync(join(here, "catalog-fingerprint.sql"), "utf8");

const must = (sql, user = "supabase_admin") => {
  const r = spawnSync("docker", ["exec", "-i", C, "psql", "-X", "-qAt", "-U", user, "-d", "postgres", "-v", "ON_ERROR_STOP=1"], { input: sql, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout.trim();
};
const state = () => must("select count(*) || '|' || max(version) from supabase_migrations.schema_migrations;");

const want = `${P.applied}|${P.latest}`;
if (state() !== want) throw new Error(`container ${C} is at ${state()}; it must be at ${want}`);
const before = load(must(fingerprint));
// Migrations added after the plan are not part of this release: keep them out of `migration up`.
const migrations = resolve(here, "../../supabase/migrations");
const later = readdirSync(migrations).filter((f) => f.endsWith(".sql") && f.split("_")[0] > P.pending.at(-1));
for (const f of later) renameSync(join(migrations, f), join(migrations, `${f}.later`));
let up;
try {
  up = spawnSync("pnpm", ["exec", "supabase", "migration", "up", "--local"], { cwd: resolve(here, "../.."), stdio: "inherit" });
} finally {
  for (const f of later) renameSync(join(migrations, `${f}.later`), join(migrations, f));
}
if (up.status !== 0) throw new Error("supabase migration up failed");
const done = `${P.applied + P.pending.length}|${P.pending.at(-1)}`;
if (state() !== done) throw new Error(`after migration up the container is at ${state()}, expected ${done}`);
const after = load(must(fingerprint));

const touched = diff(before, after).touched;
const changed = [...new Set([...touched.keys()].map((k) => (k.includes("(") ? k.slice(0, k.indexOf("(")) : k)))].sort();
console.log(`measured changed objects (${changed.length}):`);
console.log(JSON.stringify(changed));
const problems = [...changed.filter((x) => !P.changed.includes(x)).map((x) => `measured but not in the plan: ${x}`), ...P.changed.filter((x) => !changed.includes(x)).map((x) => `in the plan but not measured: ${x}`)];
// Recovery: the forward-fix on top of the released state must give back exactly the pre-release catalog.
// Run as postgres, the role a hosted migration uses, so recreated functions get the same owner.
must(readFileSync(join(here, "forward-fix/one-account-phase2-restore-previous.sql"), "utf8"), "postgres");
const left = diff(before, load(must(fingerprint))).lines;
if (left.length) {
  console.log(`FAIL the forward-fix leaves differences:\n${left.join("\n")}`);
  process.exit(1);
}
console.log("ok   the forward-fix restores the pre-release catalog exactly");
if (problems.length) {
  console.log(`FAIL the measured list differs from the pinned one (${problems.length})`);
  process.exit(1);
}
console.log("ok   the measured list equals the list pinned in acceptance-gate.mjs");
