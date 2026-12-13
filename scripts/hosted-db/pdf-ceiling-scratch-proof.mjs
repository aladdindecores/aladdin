#!/usr/bin/env node
/**
 * Scratch proof for the Production plan `prod-pdf-ceiling`. Runs on a throwaway CI database (.github/workflows/pdf-ceiling-apply-proof.yml) that holds
 * the unified-product history (`supabase db reset --version 20261212100001 --no-seed`). Never connects to a hosted database and needs no secret.
 * It applies the plan's three migrations, checks the catalog diff is exactly the plan's list, then runs both pinned forward-fixes: refused while a stored PDF limit
 * is above 25 MiB, table kept while it has a row, and back to the pre-state once it is empty (twice).
 */
import { readFileSync, readdirSync, renameSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { load, diff, checkExpected } from "./catalog-diff.mjs";
import { PLANS, FORWARD_FIX } from "./acceptance-gate.mjs";

const C = process.env.SCRATCH_CONTAINER || "supabase_db_aladdin";
const P = PLANS["prod-pdf-ceiling"];
const here = dirname(fileURLToPath(import.meta.url));
const fingerprint = readFileSync(join(here, "catalog-fingerprint.sql"), "utf8");
const [pdfFix, personalFix] = P.fixes.map((n) => readFileSync(join(here, FORWARD_FIX[n].file), "utf8"));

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
report("pre -> post: exactly the plan's list", checkExpected(diff(pre, catalog()).touched, P.changed));

must("update public.media_limits set max_bytes = 62914560 where kind = 'pdf';");
const refused = psql(pdfFix);
report("pdf forward-fix refuses while a stored PDF limit is above 25 MiB", !refused.ok && refused.err.includes("forward-fix refused") ? [] : [refused.ok ? "it ran" : refused.err]);
must("update public.media_limits set max_bytes = 10485760 where kind = 'pdf';");

// A row without a user (FK triggers off for this one insert): the table must survive.
must("set session_replication_role = replica; insert into public.personal_projects (owner_id, title, space_type) values (gen_random_uuid(), 'proof', 'other');");
const kept = psql(personalFix);
report("personal forward-fix keeps a table that has rows", kept.ok && must("select count(*) from public.personal_projects;") === "1" ? [] : [kept.err]);
must("delete from public.personal_projects;");

for (const name of ["both forward-fixes give back the pre-state catalog", "running them a second time changes nothing"]) {
  const runs = [psql(pdfFix), psql(personalFix)];
  report(name, runs.every((r) => r.ok) ? diff(pre, catalog()).lines : runs.map((r) => r.err));
}
console.log(ok ? "pdf-ceiling scratch proof: OK" : "pdf-ceiling scratch proof: FAILED");
process.exit(ok ? 0 : 1);
