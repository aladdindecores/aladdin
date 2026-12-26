import { summarizeCspReport } from "@/lib/security/csp";

/** Where browsers send Report-Only CSP violations. Public and unauthenticated by nature: small bodies, one short log line. */
const MAX_BYTES = 8 * 1024;

export async function POST(request: Request): Promise<Response> {
  if (Number(request.headers.get("content-length") ?? 0) <= MAX_BYTES) {
    const text = await request.text().catch(() => "");
    if (text.length <= MAX_BYTES) {
      try {
        const line = summarizeCspReport(JSON.parse(text));
        if (line) console.warn(`[csp] ${line}`);
      } catch {
        // Not JSON: nothing to record.
      }
    }
  }
  return new Response(null, { status: 204 });
}
