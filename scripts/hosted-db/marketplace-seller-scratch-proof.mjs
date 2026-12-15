#!/usr/bin/env node
/**
 * Scratch proof for the Production plan `prod-marketplace-seller`. Runs on a throwaway CI database (.github/workflows/marketplace-seller-apply-proof.yml) that
 * holds Production's history (`supabase db reset --version 20261213100002 --no-seed`). Never connects to a hosted database and needs no secret.
 * It applies the plan's three migrations, checks the catalog diff is exactly the plan's list, then runs the pinned forward-fix: refused while a cover image row
 * exists, and back to the pre-state once it is gone (twice).
 */
import { readFileSync, readdirSync, renameSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { load, diff, checkExpected } from "./catalog-diff.mjs";
import { PLANS, FORWARD_FIX } from "./acceptance-gate.mjs";

const C = process.env.SCRATCH_CONTAINER || "supabase_db_aladdin";
const P = PLANS["prod-marketplace-seller"];
const here = dirname(fileURLToPath(import.meta.url));
const fingerprint = readFileSync(join(here, "catalog-fingerprint.sql"), "utf8");
const fix = readFileSync(join(here, FORWARD_FIX[P.fixes[0]].file), "utf8");
// The seller product page's own forward-fix runs first (recovery order): it takes the colour and video-position objects away again.
const fixMedia = readFileSync(join(here, FORWARD_FIX["marketplace-media-colors"].file), "utf8");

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

{
  // Recovery order: the seller fix refuses while the colour column is still there, so the media-colors fix runs first.
  const early = psql(fix);
  report("the seller forward-fix refuses until the media-colors forward-fix has run", !early.ok && early.err.includes("run the marketplace-media-colors forward-fix first") ? [] : [early.ok ? "it ran" : early.err]);
}
{
  const m = psql(fixMedia);
  report("the media-colors forward-fix runs on a database with no colour and no video position saved", m.ok ? [] : [m.err]);
}

// A row without an organization (FK triggers off for this one insert).
must("set session_replication_role = replica; insert into public.organization_images (organization_id, object_key, content_type, state, created_by, kind) values ('00000000-0000-4000-8000-00000000c0fe', '00000000-0000-4000-8000-00000000c0fe/00000000-0000-4000-8000-00000000c0ff.jpg', 'image/jpeg', 'pending', gen_random_uuid(), 'cover');");
const refused = psql(fix);
report("forward-fix refuses while a cover image row exists", !refused.ok && refused.err.includes("forward-fix refused") ? [] : [refused.ok ? "it ran" : refused.err]);
must("delete from public.organization_images where object_key = '00000000-0000-4000-8000-00000000c0fe/00000000-0000-4000-8000-00000000c0ff.jpg';");

for (const name of ["the forward-fix gives back the pre-state catalog", "running it a second time changes nothing"]) {
  const r = psql(fix);
  report(name, r.ok ? diff(pre, catalog()).lines : [r.err]);
}
console.log(ok ? "marketplace-seller scratch proof: OK" : "marketplace-seller scratch proof: FAILED");
process.exit(ok ? 0 : 1);
