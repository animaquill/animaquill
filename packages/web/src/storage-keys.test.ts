import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Every key of the local storage the editor writes goes by `scoped`, whose names never change, or
 * is one of the few with a name of its own. A key under another name would lose what people have
 * in their browsers.
 */

const PACKAGES = new URL("../..", import.meta.url).pathname;

/** The code of the packages, without tests, as the page has it. */
function sources(): { readonly file: string; readonly text: string }[] {
  const found: { file: string; text: string }[] = [];
  const walk = (folder: string) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) {
        if (!["node_modules", "e2e", "dev", "dist", "test-results"].includes(entry.name))
          walk(path);
      } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$|-support\.ts$/.test(entry.name)) {
        found.push({ file: path.slice(PACKAGES.length), text: readFileSync(path, "utf8") });
      }
    }
  };
  for (const name of readdirSync(PACKAGES)) walk(join(PACKAGES, name, "src"));
  return found;
}

/** Keys with names of their own, by the names of their constants. */
const OWN_NAMES = new Set([
  "PERSIST_ASKED_KEY",
  "PROJECTS_HERE_KEY",
  "RELAY_TRUST_KEY",
  "RELAY_PORTS_KEY",
]);

describe("the keys of the local storage", () => {
  it("go by `scoped`, or are of the few with names of their own", () => {
    const wrong: string[] = [];
    const call =
      /\b(?:localStorage|storage\(\)|local\(\))\.(?:getItem|setItem|removeItem)\(\s*([^,)]+)/g;
    for (const { file, text } of sources()) {
      for (const match of text.matchAll(call)) {
        const key = (match[1] ?? "").trim();
        const isScoped = key.startsWith("scoped(") || key.startsWith("keyOf(");
        if (!isScoped && !OWN_NAMES.has(key)) wrong.push(`${file}: ${key}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});
