# Content-Security-Policy: Report-Only (2026-12-24)

The policy lives in `frontend/src/lib/security/csp.ts`; `src/middleware.ts` sets it with a fresh nonce on each request. It is **Report-Only**: nothing is blocked. PageSpeed scores only an enforced policy, so its CSP and Trusted Types notes stay until enforcement.

## Reading the reports

Browsers POST violations to `/api/csp-report`. Each becomes one Workers Logs line: `[csp] <directive> blocked=<origin or keyword> page=/<first segment>`. No paths or query strings are logged. The endpoint is public, so anyone can write a junk line.

## Before enforcing

1. Watch the reports through sign-in (Turnstile, Google, Facebook), sign-up, uploads (images and video), the address map, Tag Manager after consent, and the Admin page builder.
2. Trusted Types: Turnstile, Maps and the Tag Manager loader assign a string to `script.src`, and the app's inline bootstraps and React may report too. They need a Trusted Types policy first. Enforce `require-trusted-types-for` separately, after the CSP.
3. `app/global-error.tsx` is a Client Component, so its theme script has no nonce.
4. The anonymous Landing page is edge-cached with its header, so its nonce repeats for `LANDING_EDGE_CACHE_SECONDS`. Before enforcing, switch to hashes there or stop caching it.
5. Add `frame-ancestors 'self'` to the enforced policy (browsers ignore it in Report-Only).

## HSTS

Unchanged: `max-age=63072000` from `frontend/cloudflare/worker.ts`. `includeSubDomains` and `preload` need the owner's approval, after every subdomain of `aladdindecore.com` is confirmed to serve HTTPS. Leaving the preload list takes months.
