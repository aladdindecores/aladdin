// The hosted migration runner (scripts/apply-migrations.mjs). No network, no database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PROJECTS, checkUrl, riskyStatements, run } from "./apply-migrations.mjs";

const url = (target) => `postgresql://postgres.${PROJECTS[target]}:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`;
const read = (p) => readFileSync(fileURLToPath(new URL(`../${p}`, import.meta.url)), "utf8").replaceAll("\r\n", "\n");

test("only the session pooler or direct host of the expected project", () => {
  assert.equal(checkUrl(url("production"), "production"), null);
  assert.equal(checkUrl(`postgres://postgres:pw@db.${PROJECTS.acceptance}.supabase.co:5432/postgres`, "acceptance"), null);
  assert.ok(checkUrl(url("acceptance"), "production"));
  assert.ok(checkUrl(url("production").replace(":5432", ":6543"), "production"));
  assert.ok(checkUrl("not a url", "production"));
});

test("data removal and rewrites are flagged", () => {
  for (const sql of [
    "drop table public.a;",
    "alter table public.a drop column b;",
    "alter table public.a drop b;",
    "alter table public.a alter column b type text;",
    "truncate public.a;",
    "delete from public.a where x;",
    "update public.a set b = 1;",
    "with o as (select 1) delete from public.a;",
    "do $$ begin update public.a set b = 1; end $$;",
  ]) assert.notDeepEqual(riskyStatements(sql), [], sql);
});

test("additive statements, function bodies, comments and clauses are not", () => {
  for (const sql of [
    "-- drop table public.a;\ncreate table public.a (b uuid references public.c on delete restrict);",
    "create function app.f() returns void language sql as $$ delete from public.a; $$;",
    "create trigger t before update or delete on public.a for each row execute function app.f();",
    "insert into public.a values (1) on conflict (b) do update set b = 2;",
    "alter table public.a drop constraint c; alter table public.a alter column b drop not null;",
    "comment on table public.a is 'never drop table';",
    read("supabase/migrations/20261225090001_marketplace_payments_foundation.sql"),
  ]) assert.deepEqual(riskyStatements(sql), [], sql.slice(0, 80));
});

const fake = ({ pending = [], backups = 1 } = {}) => {
  const calls = [];
  let pushed = false;
  return {
    calls,
    sb: (args) => {
      calls.push(args.filter((a) => !a.startsWith("postgres")).join(" "));
      if (args[0] === "migration") return JSON.stringify({ migrations: pending.map((v) => ({ local: v, remote: pushed ? v : "" })) });
      if (args[1] === "query") return JSON.stringify([{ n: backups }]);
      if (!args.includes("--dry-run")) pushed = true;
      return "{}";
    },
    node: (args) => { calls.push(args[0]); return ""; },
    psql: (args) => { calls.push(`psql ${args.at(-1)}`); return "[]"; },
  };
};
const pushes = (io) => io.calls.filter((c) => c.startsWith("db push") && c.includes("--yes")).length;
const dir = (sql) => {
  const d = mkdtempSync(join(tmpdir(), "m-"));
  writeFileSync(join(d, "20270101000000_x.sql"), sql);
  return d;
};
const apply = (target, io, sql = "create table public.a ();") => run({ mode: "apply", target, url: url(target), io, migrationsDir: dir(sql), log: () => {} });

test("apply pushes once and verifies; nothing pending pushes nothing but still verifies", () => {
  const io = fake({ pending: ["20270101000000"] });
  apply("production", io);
  assert.equal(pushes(io), 1);
  assert.equal(io.calls.at(-1), "scripts/hosted-db/verify-permissions-readonly.mjs");
  const idle = fake();
  apply("production", idle);
  assert.equal(pushes(idle), 0);
  assert.deepEqual(idle.calls.slice(-2), ["psql scripts/function-permissions.sql", "scripts/hosted-db/verify-permissions-readonly.mjs"], "nothing pending still verifies");
});

test("Production refuses a risky migration and a missing backup before pushing; Preview does not ask", () => {
  for (const [io, sql, why] of [
    [fake({ pending: ["20270101000000"] }), "drop table public.a;", /remove or rewrite/],
    [fake({ pending: ["20270101000000"], backups: 0 }), "select 1;", /no Production backup/],
  ]) {
    assert.throws(() => apply("production", io, sql), why);
    assert.equal(pushes(io), 0);
  }
  const preview = fake({ pending: ["20270101000000"], backups: 0 });
  apply("acceptance", preview, "drop table public.a;");
  assert.equal(pushes(preview), 1);
});

test("the workflows: Production needs the reviewer environment and a verified Preview; the release checks before deploying", () => {
  const w = read(".github/workflows/database-migrations.yml");
  const production = w.slice(w.indexOf("\n  production:"));
  assert.match(production, /needs: preview/);
  assert.match(production, /needs\.preview\.outputs\.verified == 'true'/);
  assert.match(production, /environment: cloudflare-production/);
  assert.match(production, /inputs\.target == 'production'/);
  assert.doesNotMatch(w, /include-all|db reset|migration repair|upload-artifact|pull_request/);
  const release = read(".github/workflows/cloudflare-production.yml");
  assert.ok(release.indexOf("apply-migrations.mjs check production") > 0);
  assert.ok(release.indexOf("apply-migrations.mjs check production") < release.indexOf("- name: Deploy aladdin-backend-production"));
});
