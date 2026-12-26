/**
 * Content-Security-Policy, REPORT-ONLY (PageSpeed best practices, 2026-12-24). The browser reports what this policy
 * would block and blocks nothing. It is set per request by the middleware because the script nonce must be fresh;
 * Next reads that nonce from the request header and puts it on its own inline scripts.
 *
 * `'strict-dynamic'`: a script carrying the nonce may load further scripts, which covers Turnstile, Google Maps and
 * Tag Manager. CSP3 browsers then ignore `https:` and `'unsafe-inline'`; they are there for older ones.
 *
 * Before enforcing: see docs/security/CSP_REPORT_ONLY.md.
 */
export const CSP_HEADER = "Content-Security-Policy-Report-Only";
export const CSP_REPORT_PATH = "/api/csp-report";

type PolicyInput = { nonce: string; supabaseUrl: string; mediaOrigin?: string; dev?: boolean };

const R2 = "https://*.r2.cloudflarestorage.com";
const GOOGLE_ANALYTICS = ["https://www.googletagmanager.com", "https://*.google-analytics.com", "https://*.analytics.google.com"];
const GOOGLE_MAPS = ["https://*.googleapis.com", "https://*.gstatic.com", "https://*.google.com"];
const TURNSTILE = "https://challenges.cloudflare.com";

export function buildContentSecurityPolicy({ nonce, supabaseUrl, mediaOrigin, dev = false }: PolicyInput): string {
  const supabase = new URL(supabaseUrl).origin;
  const storage = [supabase, ...(mediaOrigin ? [new URL(mediaOrigin).origin] : []), R2];
  const policy: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", "https:", "'unsafe-inline'", ...(dev ? ["'unsafe-eval'"] : [])],
    "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
    "font-src": ["'self'", "data:", "https://fonts.gstatic.com"],
    "img-src": ["'self'", "data:", "blob:", ...storage, ...GOOGLE_ANALYTICS, ...GOOGLE_MAPS],
    "media-src": ["'self'", "blob:", ...storage],
    "connect-src": [
      "'self'",
      ...storage,
      supabase.replace(/^http/, "ws"),
      TURNSTILE,
      ...GOOGLE_ANALYTICS,
      ...GOOGLE_MAPS,
      "https://cloudflareinsights.com",
    ],
    "frame-src": ["'self'", TURNSTILE, "https://www.openstreetmap.org", "https://www.googletagmanager.com"],
    "worker-src": ["'self'", "blob:"],
    "object-src": ["'none'"],
    "base-uri": ["'none'"],
    // A form POST may end in a redirect to a sign-in provider.
    "form-action": ["'self'", supabase, "https://accounts.google.com", "https://www.facebook.com"],
    "require-trusted-types-for": ["'script'"],
    "report-uri": [CSP_REPORT_PATH],
  };
  return Object.entries(policy)
    .map(([name, sources]) => `${name} ${sources.join(" ")}`)
    .join("; ");
}

const DIRECTIVE = /^[a-z-]{1,40}$/;
const KEYWORD = /^[a-z-]{1,30}$/;

/**
 * One log line from a browser's report, or null for junk. URLs are cut to the origin (and the page to its first path
 * segment): ours can carry invitation and confirmation tokens, which must never reach the logs.
 */
export function summarizeCspReport(body: unknown): string | null {
  const report = (body as { "csp-report"?: Record<string, unknown> } | null)?.["csp-report"];
  const directive = report?.["effective-directive"] ?? String(report?.["violated-directive"] ?? "").split(" ")[0];
  if (typeof directive !== "string" || !DIRECTIVE.test(directive)) return null;
  return `${directive} blocked=${originOf(report?.["blocked-uri"])} page=${firstSegment(report?.["document-uri"])}`;
}

function originOf(value: unknown): string {
  if (typeof value !== "string") return "-";
  if (KEYWORD.test(value)) return value;
  try {
    const url = new URL(value);
    return url.origin === "null" ? url.protocol : url.origin;
  } catch {
    return "-";
  }
}

function firstSegment(value: unknown): string {
  try {
    return `/${new URL(String(value)).pathname.split("/")[1] ?? ""}`;
  } catch {
    return "-";
  }
}
