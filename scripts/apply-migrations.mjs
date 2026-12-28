#!/usr/bin/env node
/**
 * Applies the repository's migrations to one hosted database, for .github/workflows/database-migrations.yml (ADR-0048).
 *
 *   node scripts/apply-migrations.mjs check|apply acceptance|production      connection string in SUPABASE_DB_URL
 *
 * check   fails unless the database has every migration. Changes nothing.
 * apply   history guard and dry run, then `supabase db push`, then up-to-date and function-permission checks. On Production it first refuses a
 *         migration that removes or rewrites data (those keep a manual plan in scripts/hosted-db) and requires a Production backup that
 *         succeeded in the last 26 hours. Never uses --include-all, repair or reset.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseCliJson } from "./migration-history-guard.mjs";

export const PROJECTS = { acceptance: "nxossqhdfltcqdwvbewi", production: "kkpkgjrweysgvhvkhzun" };
const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const BACKUP_SQL = `select count(*)::int as n from app.backup_runs
  where environment = 'production' and kind = 'backup' and status = 'succeeded' and finished_at > now() - interval '26 hours';`;

/** The session pooler or the direct host of the expected project; anything else (swapped secrets, the 6543 pooler) is refused. */
export function checkUrl(url, target) {
  const ref = PROJECTS[target];
  let u;
  try { u = new URL(url); } catch { return "SUPABASE_DB_URL is not a URL (is the password percent-encoded?)"; }
  if (!/^postgres(ql)?:$/.test(u.protocol)) return "SUPABASE_DB_URL is not a postgres connection string";
  const pooler = u.username === `postgres.${ref}` && u.hostname.endsWith(".pooler.supabase.com") && u.port === "5432";
  const direct = u.hostname === `db.${ref}.supabase.co`;
  return pooler || direct ? null : `SUPABASE_DB_URL does not point at the ${target} project ${ref} through the session pooler (5432) or its direct host`;
}

/**
 * Statements of one migration that remove or rewrite existing data. Comments, strings and function bodies are ignored; the bodies of
 * `do` blocks run at apply time, so they are read. SQL built in a string and passed to `execute` is not seen.
 */
export function riskyStatements(sql) {
  let text = "";
  const found = [];
  const token = /--[^\n]*|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'|(\$[A-Za-z_]*\$)([\s\S]*?)\1/g;
  let last = 0;
  for (let m; (m = token.exec(sql)); ) {
    text += sql.slice(last, m.index);
    last = token.lastIndex;
    if (m[1] && /(^|;)\s*do(\s+language\s+\w+)?\s*$/i.test(text)) found.push(...riskyStatements(m[2]));
    text += m[0].startsWith("-") || m[0].startsWith("/") ? " " : "''";
  }
  text += sql.slice(last);
  const risks = [
    /\bdrop\s+(table|schema|column|type)\b/,
    /\balter\s+table\b.*\bdrop\s+(?!constraint\b|default\b|not\s|identity\b|expression\b|table\b|column\b)\w/,
    /\balter\s+column\s+\S+\s+(set\s+data\s+)?type\b/,
    /(^|\)|\b(begin|then|else|loop)\b)\s*(truncate\b|delete\s+from\b|update\s+(only\s+)?[\w."]+(\s+(as\s+)?\w+)?\s+set\b)/,
  ];
  for (const statement of text.split(";")) {
    const s = statement.replace(/\s+/g, " ").trim().toLowerCase();
    if (s && risks.some((r) => r.test(s))) found.push(s.slice(0, 120));
  }
  return found;
}

const pendingOf = (list) => parseCliJson(list).migrations.filter((m) => m.local && !m.remote).map((m) => m.local);
const rowsOf = (out) => {
  const doc = JSON.parse(out.slice(out.search(/[[{]/)));
  return Array.isArray(doc) ? doc : doc.rows;
};

/**
 * `io.sb(args)` runs the Supabase CLI, `io.node(args)` a repository script and `io.psql(args)` psql; each returns stdout and throws
 * on failure. The permission inventory goes through psql because it is two statements (`set local`, then the select), which
 * `supabase db query --db-url` refuses as one prepared statement.
 */
export function run({ mode, target, url, io, migrationsDir = join(ROOT, "supabase/migrations"), log = console.log }) {
  if (!["check", "apply"].includes(mode) || !PROJECTS[target]) throw new Error("usage: apply-migrations.mjs check|apply acceptance|production");
  const bad = checkUrl(url, target);
  if (bad) throw new Error(bad);
  const dir = mkdtempSync(join(tmpdir(), "migrations-"));
  const save = (name, content) => { const p = join(dir, name); writeFileSync(p, content); return p; };
  const list = () => io.sb(["migration", "list", "--db-url", url, "--output-format", "json"]);
  const query = (file) => io.sb(["db", "query", "--db-url", url, "-o", "json", "-f", file]);
  const guard = (args) => io.node(["scripts/migration-history-guard.mjs", ...args]);
  try {
    const before = list();
    const pending = pendingOf(before);
    log(`${target}: ${pending.length} pending migration(s) ${pending.join(" ")}`);
    if (mode === "check") {
      guard([save("list.json", before), "--expect", "up-to-date"]);
      return pending;
    }
    const verifyPermissions = () => {
      const out = io.psql([url, "-X", "-q", "-A", "-t", "-1", "-v", "ON_ERROR_STOP=1", "-f", "scripts/function-permissions.sql"]);
      log(io.node(["scripts/hosted-db/verify-permissions-readonly.mjs", save("permissions.json", JSON.stringify([{ permissions: JSON.parse(out) }]))]));
    };
    // Also with nothing pending: a run that failed after its push must not turn green on the next run without this check.
    if (pending.length === 0) { verifyPermissions(); return pending; }
    guard([save("list.json", before), "--expect", "plan", "--dry-run", save("dry.json", io.sb(["db", "push", "--db-url", url, "--dry-run", "--output-format", "json"]))]);
    if (target === "production") {
      const risky = readdirSync(migrationsDir)
        .filter((f) => f.endsWith(".sql") && pending.includes(f.slice(0, 14)))
        .flatMap((f) => riskyStatements(readFileSync(join(migrationsDir, f), "utf8")).map((s) => `${f}: ${s}`));
      if (risky.length) throw new Error(`REFUSED: these remove or rewrite data; use a manual plan (scripts/hosted-db):\n${risky.join("\n")}`);
      if (!(rowsOf(query(save("backup.sql", BACKUP_SQL)))[0]?.n > 0)) throw new Error("REFUSED: no Production backup succeeded in the last 26 hours");
    }
    log(io.sb(["db", "push", "--db-url", url, "--yes"]));
    guard([save("after.json", list()), "--expect", "up-to-date"]);
    verifyPermissions();
    log(`${target}: applied ${pending.length} migration(s) and verified`);
    return pending;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const [mode, target] = process.argv.slice(2);
  const url = process.env.SUPABASE_DB_URL ?? "";
  let password = "";
  try { password = new URL(url).password; } catch { /* checkUrl reports it */ }
  const secrets = [url, password, password && decodeURIComponent(password)].filter(Boolean);
  const redact = (s) => secrets.reduce((out, x) => out.split(x).join("[REDACTED]"), String(s));
  if (process.env.GITHUB_ACTIONS) for (const s of secrets.slice(1)) console.log(`::add-mask::${s}`);
  const exec = (command, args) => {
    const r = spawnSync(command, args, { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 26 });
    if (r.status !== 0) throw new Error(redact(`${args.slice(0, 3).join(" ")} failed:\n${r.stdout}${r.stderr}${r.error ?? ""}`));
    return r.stdout;
  };
  const io = { sb: (args) => exec("pnpm", ["exec", "supabase", ...args]), node: (args) => exec(process.execPath, args), psql: (args) => exec("psql", args) };
  try {
    run({ mode, target, url, io, log: (s) => console.log(redact(s)) });
  } catch (e) {
    console.error(redact(e.message));
    process.exit(1);
  }
}
