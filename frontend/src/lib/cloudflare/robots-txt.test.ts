import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * `/robots.txt` is a static file in `public/`, so Workers Assets answers it in a few hundred milliseconds. Without the file the request
 * reached the app Worker (about 2.4 s from Egypt) and Lighthouse's robots check sometimes timed out, which cost the SEO score 8 points.
 * Cloudflare's managed robots.txt (Content Signals) is added in front of this file by the zone; it is not part of the repository.
 */
describe("public/robots.txt", () => {
  const text = readFileSync(join(process.cwd(), "public", "robots.txt"), "utf8");

  it("allows crawling of every public page", () => {
    expect(text).toMatch(/^User-agent: \*$/m);
    expect(text).toMatch(/^Allow: \/$/m);
    expect(text).not.toMatch(/^Disallow:\s*\/\s*$/m);
  });

  it("holds only valid robots.txt directives", () => {
    for (const line of text.split(/\r?\n/).filter((l) => l.trim() !== "" && !l.startsWith("#"))) {
      expect(line).toMatch(/^(User-agent|Allow|Disallow|Sitemap|Crawl-delay):\s*\S+/i);
    }
  });
});
