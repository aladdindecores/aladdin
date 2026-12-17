// Plans "org-type" (Acceptance) and "prod-org-type" (Production): 322 -> 323, the organization types engineer and contractor. No network, no database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { PLANS, FORWARD_FIX, checkAcceptance, checkAcceptancePost, checkRecovery } from "./acceptance-gate.mjs";

const here = (f) => new URL(f, import.meta.url);
const read = (f) => readFileSync(here(f), "utf8");
const versions = readdirSync(here("../../supabase/migrations")).filter((f) => f.endsWith(".sql")).map((f) => f.slice(0, 14));
const key = "org-type-engineer-contractor";

for (const [name, target] of [["org-type", "acceptance"], ["prod-org-type", "production"]]) {
  const P = PLANS[name];
  const history = (done) => [...Array.from({ length: P.applied - 1 }, (_, i) => String(20200000000000 + i)), P.latest, ...done].sort().map((v) => ({ local: v, remote: v }));
  const list = { migrations: [...history([]), ...P.pending.map((v) => ({ local: v, remote: null }))] };
  const dry = { dryRun: true, migrations: P.pending.map((x) => `${x}_x.sql`) };

  test(`${name}: one migration on top of 322 / 20261215100001, and the gate accepts exactly that`, () => {
    assert.deepEqual([P.applied, P.latest, P.pending], [322, "20261215100001", ["20261216090001"]]);
    assert.equal(versions.filter((v) => v <= P.latest).length, P.applied);
    assert.deepEqual(checkAcceptance({ target, plan: name, list, dry, localVersions: versions }), []);
    assert.notDeepEqual(checkAcceptance({ target: target === "production" ? "acceptance" : "production", plan: name, list, dry, localVersions: versions }), []);
    assert.deepEqual(checkAcceptancePost({ target, plan: name, list: { migrations: history(P.pending) } }), []);
  });

  test(`${name}: recovery is the pinned forward-fix, and the permission contracts exist`, () => {
    const sha = createHash("sha256").update(readFileSync(here(FORWARD_FIX[key].file))).digest("hex");
    assert.deepEqual(P.fixes, [key]);
    assert.deepEqual(checkRecovery({ plan: name, label: "", forwardFixSha256: { [key]: sha } }), []);
    assert.notDeepEqual(checkRecovery({ plan: name, label: "", forwardFixSha256: { [key]: "0".repeat(64) } }), []);
    for (const v of [P.preContract, P.postContract]) assert.ok(read(`../../supabase/permissions/${v}.json`).includes(`"${v}"`), v);
  });
}

test("the Production scripts accept prod-org-type and the Acceptance scripts org-type", () => {
  for (const f of ["production-apply.sh", "production-preflight.sh"]) assert.ok(read(`./${f}`).includes('[ "$PLAN" = "prod-org-type" ]'), f);
  for (const f of ["acceptance-apply.sh", "acceptance-preflight.sh"]) assert.ok(read(`./${f}`).includes('[ "$PLAN" = "org-type" ]'), f);
});

test("the forward-fix guard is the plan's own migration", () => {
  assert.ok(read(`./${FORWARD_FIX[key].file}`).includes("version > '20261216090001'"));
});
