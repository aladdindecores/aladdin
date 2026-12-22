import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(resolve(process.cwd(), "src/app/globals.css"), "utf8").replace(/\r\n/g, "\n");

// the owner's call: the page shows its scrollbar all the time, like any site; boxes inside a page keep the fading one
describe("the page scrollbar", () => {
  it("keeps its thumb visible on whichever element scrolls the page", () => {
    expect(css).toContain("\n  html::-webkit-scrollbar-thumb,\n  body::-webkit-scrollbar-thumb {\n    background-color: var(--scrollbar-thumb-hover);\n  }\n");
  });

  it("does the same in Firefox", () => {
    expect(css).toContain("\n    html,\n    body {\n      scrollbar-color: var(--scrollbar-thumb-hover) transparent;\n    }\n");
  });
});
