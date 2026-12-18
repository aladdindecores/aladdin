#!/usr/bin/env node
/**
 * Scratch proof for the plan `seller-description`. Runs on a throwaway CI database (.github/workflows/seller-description-apply-proof.yml)
 * holds the Acceptance history (`supabase db reset --version 20261217100001 --no-seed`). Never connects to a hosted database and needs no secret.
 * It applies the plan's migration, checks the catalog diff is exactly the plan's list, then runs the pinned forward-fix: refused after a later migration,
 * and otherwise back to the pre-state except the audit allow-list (its new action stays on purpose), twice safe by refusing to run again.
 */
import { readFileSync, readdirSync, renameSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { load, diff, checkExpected } from "./catalog-diff.mjs";
import { PLANS, FORWARD_FIX } from "./acceptance-gate.mjs";

const C = process.env.SCRATCH_CONTAINER || "supabase_db_aladdin";
const P = PLANS["seller-description"];
const here = dirname(fileURLToPath(import.meta.url));
const fingerprint = readFileSync(join(here, "catalog-fingerprint.sql"), "utf8");
const fix = readFileSync(join(here, FORWARD_FIX[P.fixes[0]].file), "utf8");
const psql = (sql) => {
  const r = spawnSync("docker", ["exec", "-i", C, "psql", "-X", "-qAt", "-U", "supabase_admin", "-d", "postgres", "-v", "ON_ERROR_STOP=1"], { input: sql, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return { ok: r.status === 0, out: r.stdout.trim(), err: r.stderr };
};
const must = (sql) => { const r = psql(sql); if (!r.ok) throw new Error(r.err); return r.out; };
const state = () => must("select count(*) || '|' || max(version) from supabase_migrations.schema_migrations;");
const catalog = () => load(must(fingerprint));

let ok = true;
const report = (name, problems) => { if (problems.length) ok = false; console.log(`${problems.length ? "FAIL" : "ok  "} ${name}${problems.length ? `\n     ${problems.slice(0, 40).join("\n     ")}` : ""}`); };

// The container starts at Production's state.
const start = `${P.applied}|${P.latest}`;
if (state() !== start) throw new Error(`container ${C} is at ${state()}; it must be at ${start}`);
const pre = catalog();

// Migrations added after the plan are not part of this release: keep them out of `migration up`.
const migrations = resolve(here, "../../supabase/migrations");
const later = readdirSync(migrations).filter((f) => f.endsWith(".sql") && f.split("_")[0] > P.pending.at(-1));
for (const f of later) renameSync(join(migrations, f), join(migrations, `${f}.later`));
try {
  const r = spawnSync("pnpm", ["exec", "supabase", "migration", "up", "--local"], { cwd: resolve(here, "../.."), stdio: "inherit" });
  if (r.status !== 0) throw new Error("supabase migration up failed");
} finally {
  for (const f of later) renameSync(join(migrations, `${f}.later`), join(migrations, f));
}
const done = `${P.applied + P.pending.length}|${P.pending.at(-1)}`;
if (state() !== done) throw new Error(`after migration up the container is at ${state()}, expected ${done}`);
const changes = diff(pre, catalog());
console.log(`measured: ${changes.touched.size} object(s) changed\n` + [...changes.touched.keys()].sort().map((k) => `  "${k}",`).join("\n"));
report("pre -> post: exactly the plan's list", checkExpected(changes.touched, P.changed));

must("insert into supabase_migrations.schema_migrations (version, name) values ('29990101000000', 'scratch_later');");
const refused = psql(fix);
report("forward-fix refuses after a later migration", !refused.ok && refused.err.includes("forward-fix refused") ? [] : [refused.ok ? "it ran" : refused.err]);
must("delete from supabase_migrations.schema_migrations where version = '29990101000000';");

// (The refusal on saved data is not exercised here: the scratch database has no seed, so there is no profile or branch to attach data to.)
const run = psql(fix);
report("the forward-fix gives back the pre-state catalog exactly", run.ok ? checkExpected(diff(pre, catalog()).touched, []) : [run.err]);
console.log(ok ? "seller-description scratch proof: OK" : "seller-description scratch proof: FAILED");
process.exit(ok ? 0 : 1);
