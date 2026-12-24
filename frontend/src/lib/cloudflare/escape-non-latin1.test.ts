import { describe, expect, it } from "vitest";
import { escapeNonLatin1 } from "../../../scripts/escape-non-latin1.mjs";

const isLatin1 = (text: string) => !/[^\u0000-\u00ff]/.test(text);
const run = (code: string) => new Function(`return (${code})`)() as unknown;

describe("escapeNonLatin1", () => {
  it("leaves only Latin-1 characters and keeps what the code evaluates to", () => {
    const code = `["\u0661\u0662".replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660)), "\u0645\u062d\u0627\u0641\u0638\u0629 x".replace(/^\\s*\u0645\u062d\u0627\u0641\u0638\u0629\\s*/, ""), \`\u0646\u0639\u0645\`]`;
    const escaped = escapeNonLatin1(code);
    expect(isLatin1(escaped)).toBe(true);
    expect(run(escaped)).toEqual(run(code));
  });

  it("handles a character the code already escapes with a backslash", () => {
    const code = `["\\\u0627", "\\\\\u0627"]`;
    const escaped = escapeNonLatin1(code);
    expect(isLatin1(escaped)).toBe(true);
    expect(run(escaped)).toEqual(run(code));
  });

  it("keeps surrogate pairs in unicode regexes", () => {
    const code = `/^[\u{1F600}-\u{1F64F}]$/u.test("\u{1F603}")`;
    expect(run(escapeNonLatin1(code))).toBe(true);
  });

  it("does not touch Latin-1 text", () => {
    const code = `"caf\u00e9 \\n"`;
    expect(escapeNonLatin1(code)).toBe(code);
  });
});
