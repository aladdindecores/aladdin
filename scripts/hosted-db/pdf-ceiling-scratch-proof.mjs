#!/usr/bin/env node
/**
 * Scratch proof for the plans `pdf-ceiling` and `prod-pdf-ceiling`. Runs on a throwaway CI database (.github/workflows/pdf-ceiling-apply-proof.yml) that holds
 * exactly the hosted history (`supabase db reset --version 20261212100001 --no-seed`). Never connects to a hosted database and needs no secret.
 * It applies the plan's migration, checks the catalog diff is exactly the plan's list, then runs the pinned forward-fix (refused while a stored PDF limit is above
 * 25 MiB, then accepted, twice) and checks the catalog is back to the pre-state.
 */
import { readFileSync, readdirSync, renameSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { load, diff, checkExpected } from "./catalog-diff.mjs";
import { PLANS, FORWARD_FIX } from "./acceptance-gate.mjs";

const C = process.env.SCRATCH_CONTAINER || "supabase_db_aladdin";
const P = PLANS["pdf-ceiling"];
const here = dirname(fileURLToPath(import.meta.url));
const fingerprint = readFileSync(join(here, "catalog-fingerprint.sql"), "utf8");
const fix = readFileSync(join(here, FORWARD_FIX["pdf-ceiling"].file), "utf8");

const psql = (sql) => {
  const r = spawnSync("docker", ["exec", "-i", C, "psql", "-X", "-qAt", "-U", "supabase_admin", "-d", "postgres", "-v", "ON_ERROR_STOP=1"], { input: sql, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return { ok: r.status === 0, out: r.stdout.trim(), err: r.stderr };
};
const must = (sql) => { const r = psql(sql); if (!r.ok) throw new Error(r.err); return r.out; };
const state = () => must("select count(*) || '|' || max(version) from supabase_migrations.schema_migrations;");
const catalog = () => load(must(fingerprint));

let ok = true;
const report = (name, problems) => { if (problems.length) ok = false; console.log(`${problems.length ? "FAIL" : "ok  "} ${name}${problems.length ? `\n     ${problems.slice(0, 40).join("\n     ")}` : ""}`); };

const want = `${P.applied}|${P.latest}`;
if (state() !== want) throw new Error(`container ${C} is at ${state()}; it must be at ${want}`);
const pre = catalog();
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
report("pre -> post: exactly the plan's list", checkExpected(diff(pre, catalog()).touched, P.changed));

must("update public.media_limits set max_bytes = 62914560 where kind = 'pdf';");
const refused = psql(fix);
report("forward-fix refuses while a stored PDF limit is above 25 MiB", !refused.ok && refused.err.includes("forward-fix refused") ? [] : [refused.ok ? "it ran" : refused.err]);
must("update public.media_limits set max_bytes = 10485760 where kind = 'pdf';");
for (const name of ["forward-fix gives back the pre-state catalog", "running it a second time changes nothing"]) {
  const r = psql(fix);
  report(name, r.ok ? diff(pre, catalog()).lines : [r.err]);
}
console.log(ok ? "pdf-ceiling scratch proof: OK" : "pdf-ceiling scratch proof: FAILED");
process.exit(ok ? 0 : 1);
