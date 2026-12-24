import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

/**
 * The browser tests run against the site too, after a release, and there is no `window.aqState` and
 * the like on it, which `dev/main.tsx` makes for tests, nor the other pages of `dev`. A file that
 * uses one says which of its tests need the development page (`devPageOnly`, `needsDevPage`), or
 * they all fail there for no reason.
 */

const UI = new URL("..", import.meta.url).pathname;

const read = (path: string) => readFileSync(join(UI, path), "utf8");

const withoutComments = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "");

it("browser tests that need the development page say so", () => {
  const hooks = [...read("dev/main.tsx").matchAll(/\baq[A-Z]\w+(?=:)/g)].map(([name]) => name);
  const pages = readdirSync(join(UI, "dev")).filter(
    (name) => name.endsWith(".html") && !["index.html", "compositor.html"].includes(name),
  );
  const made = [...hooks, ...pages];
  expect(made).toEqual(expect.arrayContaining(["aqState", "parts.html"]));
  const files = readdirSync(join(UI, "e2e")).filter((name) => name.endsWith(".ts"));
  /** What a test takes from another file that uses one of them, by the name it has there. */
  const helpers = files
    .filter((name) => !name.endsWith(".spec.ts"))
    .flatMap((name) => withoutComments(read(`e2e/${name}`)).split(/^(?=export )/m))
    .filter((part) => made.some((one) => part.includes(one)))
    .flatMap((part) => /^export (?:async )?(?:function|const) (\w+)/.exec(part)?.[1] ?? []);
  const silent = files
    // The evaluation of the assistant runs only when asked for, and never on the site.
    .filter((name) => name.endsWith(".spec.ts") && name !== "ai-eval.spec.ts")
    .filter((name) => {
      const text = withoutComments(read(`e2e/${name}`));
      const imported = [...text.matchAll(/import \{([^}]*)\} from "\.\/(?!support\.ts)/g)].join(
        " ",
      );
      const uses =
        made.some((one) => text.includes(one)) ||
        helpers.some((one) => new RegExp(`\\b${one}\\b`).test(imported));
      return uses && !/devPageOnly\(|needsDevPage\(|!devPage|only the development page/.test(text);
    });
  expect(silent).toEqual([]);
});
