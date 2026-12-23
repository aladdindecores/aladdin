/**
 * V8 stores a source file with one byte per character only while every character is Latin-1; a single one
 * beyond it (an Arabic letter in a regex literal) doubles the whole file. In the Worker that is tens of MB
 * against a 128 MB isolate limit, so the build rewrites those characters as `\uXXXX`, which means the same
 * in strings, template literals, regex literals and comments. (`String.raw` is the one exception.)
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function escapeNonLatin1(code) {
  return code.replace(/(\\*)([\u0100-\uffff])/g, (_, slashes, char) => {
    // An odd run means the last backslash already escapes this character: our `\u` replaces it.
    const kept = slashes.length % 2 ? slashes.slice(1) : slashes;
    return `${kept}\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`;
  });
}

/** Rewrites every `.js` / `.mjs` file under `dir` that needs it; returns how many changed. */
export function escapeDirectory(dir, skip = new Set()) {
  let changed = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (skip.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) changed += escapeDirectory(path, skip);
    else if (entry.isFile() && /\.m?js$/.test(entry.name)) {
      const code = readFileSync(path, "utf8");
      const escaped = escapeNonLatin1(code);
      if (escaped !== code) {
        writeFileSync(path, escaped);
        changed++;
      }
    }
  }
  return changed;
}
