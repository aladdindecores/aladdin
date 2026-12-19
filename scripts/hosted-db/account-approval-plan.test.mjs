// Plans "account-approval" (Acceptance) and "prod-account-approval" (Production): 329 -> 332, account approval and verification revoke (PRs #467, #469, #470). No network, no database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { PLANS, FORWARD_FIX, checkAcceptance, checkAcceptancePost, checkRecovery } from "./acceptance-gate.mjs";

const here = (f) => new URL(f, import.meta.url);
const read = (f) => readFileSync(here(f), "utf8");
const versions = readdirSync(here("../../supabase/migrations")).filter((f) => f.endsWith(".sql")).map((f) => f.slice(0, 14));
const key = "account-approval";
const PENDING = ["20261218110001", "20261218120001", "20261218130001", "20261218140001"];

for (const [name, target] of [["account-approval", "acceptance"], ["prod-account-approval", "production"]]) {
  const P = PLANS[name];
  const history = (done) => [...Array.from({ length: P.applied - 1 }, (_, i) => String(20200000000000 + i)), P.latest, ...done].sort().map((v) => ({ local: v, remote: v }));
  const list = { migrations: [...history([]), ...P.pending.map((v) => ({ local: v, remote: null }))] };
  const dry = { dryRun: true, migrations: P.pending.map((x) => `${x}_x.sql`) };

  test(`${name}: four migrations on top of 329 / 20261218100001, and the gate accepts exactly that`, () => {
    assert.deepEqual([P.applied, P.latest, P.pending], [329, "20261218100001", PENDING]);
    assert.equal(versions.filter((v) => v <= P.latest).length, P.applied);
    assert.deepEqual(checkAcceptance({ target, plan: name, list, dry, localVersions: versions }), []);
    assert.notDeepEqual(checkAcceptance({ target: target === "production" ? "acceptance" : "production", plan: name, list, dry, localVersions: versions }), []);
    assert.deepEqual(checkAcceptancePost({ target, plan: name, list: { migrations: history(P.pending) } }), []);
  });

  test(`${name}: recovery is the pinned forward-fix, and the permission contracts exist`, () => {
    const sha = createHash("sha256").update(readFileSync(here(FORWARD_FIX[key].file))).digest("hex");
    assert.deepEqual(P.fixes, [key]);
    assert.ok(P.changed.includes("public.admin_account_approval_set") && P.changed.includes("public.organization_public_location*"));
    assert.deepEqual(checkRecovery({ plan: name, label: "", forwardFixSha256: { [key]: sha } }), []);
    assert.notDeepEqual(checkRecovery({ plan: name, label: "", forwardFixSha256: { [key]: "0".repeat(64) } }), []);
    for (const v of [P.preContract, P.postContract]) assert.ok(read(`../../supabase/permissions/${v}.json`).includes(`"${v}"`), v);
  });
}

test("the Acceptance scripts accept account-approval", () => {
  for (const f of ["acceptance-apply.sh", "acceptance-preflight.sh"]) assert.ok(read(`./${f}`).includes('[ "$PLAN" = "account-approval" ]'), f);
});

test("the forward-fix guard is the plan's own last migration, and it refuses once a verification was revoked", () => {
  const sql = read(`./${FORWARD_FIX[key].file}`);
  assert.ok(sql.includes("version > '20261218140001'"));
  assert.ok(sql.includes("status::text = 'revoked'"));
});

test("the older forward-fixes let the four migrations through, and name the order", () => {
  for (const f of ["seller-description", "birthday-editable", "profile-addresses", "org-type-engineer-contractor"]) {
    const sql = read(`./forward-fix/${f}-restore-previous.sql`);
    for (const v of PENDING) assert.ok(sql.includes(`'${v}'`), `${f} ${v}`);
  }
  assert.ok(read("./forward-fix/seller-description-restore-previous.sql").includes("run account-approval-restore-previous.sql FIRST"));
});

test("the Production scripts accept prod-account-approval", () => {
  for (const f of ["production-apply.sh", "production-preflight.sh"]) assert.ok(read(`./${f}`).includes('[ "$PLAN" = "prod-account-approval" ]'), f);
});
