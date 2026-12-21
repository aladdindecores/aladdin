import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The root not-found (app/not-found.tsx) renders the Marketplace's not-found page, and Next preloads that tree's client code on every
 * page. If this page mounts the full-catalog `I18nProvider`, the whole Arabic + English catalog (about 600 KB) reaches the Landing.
 */
describe("Marketplace not-found stays off the full i18n catalog", () => {
  const source = readFileSync(join(__dirname, "not-found.tsx"), "utf8");
  const imports = source.split("\n").filter((line) => line.startsWith("import "));

  it("does not import the full-catalog provider", () => {
    expect(imports.join("\n")).not.toMatch(/lib\/i18n\/provider/);
    expect(imports.join("\n")).not.toMatch(/\bI18nProvider\b/);
  });

  it("sends only the Landing's message slice", () => {
    expect(source).toMatch(/I18nMessagesProvider/);
    expect(source).toMatch(/landingMessages\(locale\)/);
  });
});
