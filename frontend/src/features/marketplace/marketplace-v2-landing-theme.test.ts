import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The Landing is dark only when the visitor chose dark (`landing-brand.module.css`, `tokens.css`), but `.dark` is on <html>
 * whenever the device is dark. An unguarded dark card rule painted cream text on the cream Landing.
 */
const GUARD = ':global(html.dark:not(:where(:not([data-theme-pref="dark"]):has([data-landing-surface])))) .embedded';

describe("embedded product card dark rules", () => {
  const css = readFileSync(join(process.cwd(), "src/features/marketplace/marketplace-v2.module.css"), "utf8");
  const darkSelectors = css.split("\n").filter((line) => /^:global\([^{]*\.dark/.test(line)).flatMap((line) => (line.split("{")[0] ?? "").split(/,\s*(?=:global)/));

  it("never apply on the Landing unless the visitor chose dark", () => {
    const embedded = darkSelectors.filter((selector) => selector.includes(".embedded"));
    expect(embedded.length).toBeGreaterThan(0);
    for (const selector of embedded) expect(selector.startsWith(GUARD)).toBe(true);
  });
});
