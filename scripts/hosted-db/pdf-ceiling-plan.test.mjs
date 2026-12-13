// Plans "pdf-ceiling" (Acceptance, 314 -> 315, out of order) and "prod-pdf-ceiling" (Production, 312 -> 315: the PDF ceiling and the two personal migrations). No network, no database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { PLANS, FORWARD_FIX, checkAcceptance, checkAcceptancePost, checkRecovery } from "./acceptance-gate.mjs";

const here = (f) => new URL(f, import.meta.url);
const read = (f) => readFileSync(here(f), "utf8");
const versions = () => readdirSync(here("../../supabase/migrations")).filter((f) => f.endsWith(".sql")).map((f) => f.slice(0, 14));
const sha = () => Object.fromEntries(["pdf-ceiling", "personal-open"].map((n) => [n, createHash("sha256").update(readFileSync(here(FORWARD_FIX[n].file))).digest("hex")]));
const history = (P, done) => [...Array.from({ length: P.applied - 1 }, (_, i) => String(20200000000000 + i)), P.latest, ...done].sort().map((v) => ({ local: v, remote: v }));
const list = (P) => ({ migrations: [...history(P, []), ...P.pending.map((v) => ({ local: v, remote: null }))] });
const dry = (P) => ({ dryRun: true, migrations: P.pending.map((x) => `${x}_x.sql`) });

for (const [name, target, scripts] of [["pdf-ceiling", "acceptance", ["acceptance-apply.sh", "acceptance-preflight.sh"]], ["prod-pdf-ceiling", "production", ["production-apply.sh", "production-preflight.sh"]]]) {
  const P = () => PLANS[name];
  const [applied, latest] = target === "production" ? [312, "20261212100001"] : [314, "20261213100002"];
  const pending = target === "production" ? ["20261213090001", "20261213100001", "20261213100002"] : ["20261213090001"];
  test(`${name}: ${pending.length} migration(s) on top of ${applied} / ${latest}, and the gate accepts exactly that`, () => {
    assert.deepEqual([P().applied, P().latest, P().pending], [applied, latest, pending]);
    assert.equal(versions().filter((v) => v <= latest && !P().pending.includes(v)).length, applied);
    assert.deepEqual(checkAcceptance({ target, plan: name, list: list(P()), dry: dry(P()), localVersions: versions() }), []);
    assert.notDeepEqual(checkAcceptance({ target: target === "production" ? "acceptance" : "production", plan: name, list: list(P()), dry: dry(P()), localVersions: versions() }), []);
    assert.deepEqual(checkAcceptancePost({ target, plan: name, list: { migrations: history(P(), P().pending) } }), []);
  });
  test(`${name}: recovery is the pinned forward-fixes, and the permission contracts exist`, () => {
    assert.deepEqual(checkRecovery({ plan: name, label: "", forwardFixSha256: sha() }), []);
    assert.notDeepEqual(checkRecovery({ plan: name, label: "", forwardFixSha256: { "pdf-ceiling": "0".repeat(64) } }), []);
    for (const v of [P().preContract, P().postContract]) assert.ok(read(`../../supabase/permissions/${v}.json`).includes(`"${v}"`), v);
  });
  test(`${name}: its scripts accept the plan`, () => {
    for (const f of scripts) assert.ok(read(`./${f}`).includes(target === "production" ? `|| "$PLAN" = "${name}" ` : `=~ ^(${name}|`), f);
  });
}
