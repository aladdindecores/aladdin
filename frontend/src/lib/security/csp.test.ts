import { describe, expect, it } from "vitest";
import { buildContentSecurityPolicy, summarizeCspReport } from "./csp";

const policy = buildContentSecurityPolicy({
  nonce: "abc123",
  supabaseUrl: "https://ref.supabase.co/",
  mediaOrigin: "https://media.example.com",
});
const directives = new Map(policy.split("; ").map((d) => [d.split(" ")[0]!, d.split(" ").slice(1)]));

describe("Content-Security-Policy", () => {
  it("trusts scripts by nonce, not by host", () => {
    expect(directives.get("script-src")).toEqual(expect.arrayContaining(["'nonce-abc123'", "'strict-dynamic'"]));
    expect(directives.get("script-src")).not.toContain("'unsafe-eval'");
    expect(directives.get("object-src")).toEqual(["'none'"]);
    expect(directives.get("base-uri")).toEqual(["'none'"]);
  });

  it("asks for Trusted Types and a report", () => {
    expect(directives.get("require-trusted-types-for")).toEqual(["'script'"]);
    expect(directives.get("report-uri")).toEqual(["/api/csp-report"]);
  });

  it("allows the services the app calls from the browser", () => {
    const connect = directives.get("connect-src");
    for (const source of ["https://ref.supabase.co", "wss://ref.supabase.co", "https://media.example.com", "https://*.r2.cloudflarestorage.com", "https://*.google-analytics.com"]) {
      expect(connect).toContain(source);
    }
    expect(directives.get("frame-src")).toContain("https://challenges.cloudflare.com");
    expect(directives.get("img-src")).toContain("https://media.example.com");
    for (const provider of ["https://accounts.google.com", "https://www.facebook.com"]) expect(directives.get("form-action")).toContain(provider);
  });

  it("adds eval only for the dev server", () => {
    expect(buildContentSecurityPolicy({ nonce: "n", supabaseUrl: "http://127.0.0.1:54321", dev: true })).toContain("'unsafe-eval'");
  });
});

describe("CSP report summary", () => {
  it("drops paths and query strings, which can carry tokens", () => {
    const line = summarizeCspReport({
      "csp-report": {
        "effective-directive": "img-src",
        "blocked-uri": "https://cdn.example.com/a.png?token=secret",
        "document-uri": "https://aladdindecore.com/auth/staff-invitation/secret?x=secret",
      },
    });
    expect(line).toBe("img-src blocked=https://cdn.example.com page=/auth");
  });

  it("keeps keywords such as inline, and refuses junk", () => {
    expect(summarizeCspReport({ "csp-report": { "violated-directive": "script-src-elem", "blocked-uri": "inline" } })).toBe("script-src-elem blocked=inline page=-");
    expect(summarizeCspReport({ "csp-report": { "effective-directive": "x\ny", "blocked-uri": "a b\n" } })).toBeNull();
    expect(summarizeCspReport(null)).toBeNull();
  });
});
