import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The 340x525 mark is served as a 64x98 variant. A theme-hidden copy is judged by its width/height attributes
 * (PageSpeed "incorrect aspect ratio"), so they must match that variant within Lighthouse's 2 px.
 */
describe("Landing mark dimensions", () => {
  it.each(["landing-brand-mobile-header.tsx", "landing-brand-mobile.tsx"])("%s", (file) => {
    const source = readFileSync(join(process.cwd(), "src/features/landing/brand", file), "utf8");
    const marks = [...source.matchAll(/mark-(?:navy|cream)\.png" width=\{(\d+)\} height=\{(\d+)\}/g)];
    expect(marks.length).toBeGreaterThan(0);
    for (const [, width, height] of marks) expect(Math.abs((Number(width) * 98) / 64 - Number(height))).toBeLessThanOrEqual(2);
  });
});
