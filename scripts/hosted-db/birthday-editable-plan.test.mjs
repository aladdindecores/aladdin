// Plans "birthday-editable" (Acceptance) and "prod-birthday-editable" (Production): 327 -> 328, the editable birthday (PR #464). No network, no database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { PLANS, FORWARD_FIX, checkAcceptance, checkAcceptancePost, checkRecovery } from "./acceptance-gate.mjs";

const here = (f) => new URL(f, import.meta.url);
const read = (f) => readFileSync(here(f), "utf8");
const versions = readdirSync(here("../../supabase/migrations")).filter((f) => f.endsWith(".sql")).map((f) => f.slice(0, 14));
const key = "birthday-editable";

for (const [name, target] of [["birthday-editable", "acceptance"], ["prod-birthday-editable", "production"]]) {
  const P = PLANS[name];
  const history = (done) => [...Array.from({ length: P.applied - 1 }, (_, i) => String(20200000000000 + i)), P.latest, ...done].sort().map((v) => ({ local: v, remote: v }));
  const list = { migrations: [...history([]), ...P.pending.map((v) => ({ local: v, remote: null }))] };
  const dry = { dryRun: true, migrations: P.pending.map((x) => `${x}_x.sql`) };

  test(`${name}: one migration on top of 327 / 20261216130001, and the gate accepts exactly that`, () => {
    assert.deepEqual([P.applied, P.latest, P.pending], [327, "20261216130001", ["20261217100001"]]);
    assert.equal(versions.filter((v) => v <= P.latest).length, P.applied);
    assert.deepEqual(checkAcceptance({ target, plan: name, list, dry, localVersions: versions }), []);
    assert.notDeepEqual(checkAcceptance({ target: target === "production" ? "acceptance" : "production", plan: name, list, dry, localVersions: versions }), []);
    assert.deepEqual(checkAcceptancePost({ target, plan: name, list: { migrations: history(P.pending) } }), []);
  });

  test(`${name}: recovery is the pinned forward-fix, and the permission contracts exist`, () => {
    const sha = createHash("sha256").update(readFileSync(here(FORWARD_FIX[key].file))).digest("hex");
    assert.deepEqual(P.fixes, [key]);
    assert.deepEqual(P.changed, ["public.profile_set_birth_date"]);
    assert.deepEqual(checkRecovery({ plan: name, label: "", forwardFixSha256: { [key]: sha } }), []);
    assert.notDeepEqual(checkRecovery({ plan: name, label: "", forwardFixSha256: { [key]: "0".repeat(64) } }), []);
    for (const v of [P.preContract, P.postContract]) assert.ok(read(`../../supabase/permissions/${v}.json`).includes(`"${v}"`), v);
  });
}

test("the Acceptance scripts accept birthday-editable", () => {
  for (const f of ["acceptance-apply.sh", "acceptance-preflight.sh"]) assert.ok(read(`./${f}`).includes('[ "$PLAN" = "birthday-editable" ]'), f);
});

test("the forward-fix guard is the plan's own migration", () => {
  assert.ok(read(`./${FORWARD_FIX[key].file}`).includes("version > '20261217100001'"));
});

test("the older forward-fixes let the birthday migration through, and name the order", () => {
  assert.ok(read("./forward-fix/profile-addresses-restore-previous.sql").includes("version <> '20261217100001'"));
  assert.ok(read("./forward-fix/org-type-engineer-contractor-restore-previous.sql").includes("'20261217100001'"));
  assert.ok(read("./forward-fix/profile-addresses-restore-previous.sql").includes("run its forward-fix (birthday-editable-restore-previous.sql) FIRST"));
});

test("the Production scripts accept prod-birthday-editable", () => {
  for (const f of ["production-apply.sh", "production-preflight.sh"]) assert.ok(read(`./${f}`).includes('[ "$PLAN" = "prod-birthday-editable" ]'), f);
});
