import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Every colour, radius and size of words comes from tokens.css, so that both themes, the sizes
 * people choose and the look as a whole change in one place. What is drawn onto a picture has its
 * own tokens there too (`--aq-overlay-…`).
 */

const SRC = new URL("../", import.meta.url);
const files = (readdirSync(SRC, { recursive: true }) as string[]).filter(
  (file) => file.endsWith(".css") && !file.endsWith("tokens.css"),
);

/** The declarations of a file: what is set, to what, on which line. */
function declarationsOf(file: string) {
  const text = readFileSync(new URL(file, SRC), "utf8")
    // Comments go, their line ends stay.
    .replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ""));
  return [...text.matchAll(/(?<=[{;]\s*)([\w-]+)\s*:\s*([^;{}]+)(?=[;}])/g)].map((match) => ({
    where: `${file}:${text.slice(0, match.index).split("\n").length}`,
    property: match[1] ?? "",
    value: (match[2] ?? "").trim(),
  }));
}

const all = files.flatMap(declarationsOf);
const wrong = (is: (declaration: (typeof all)[number]) => boolean) =>
  all.filter(is).map(({ where, property, value }) => `${where} ${property}: ${value}`);

const NAMED = /(?<![\w-])(white|black|red|green|blue|gray|grey|orange|yellow|cyan|purple)(?![\w-])/;

/**
 * The main buttons. New ones are a `Button` of the parts; what is chosen, open or under the pointer
 * has tokens of its own (`--aq-highlight`, `--aq-bg-selected`, `--aq-on`), so that the colour of
 * the main button can change alone.
 */
const MAIN_BUTTON =
  /(\.primary|\[data-kind="primary"\]|\.newProject|\.keepCopy|\.exportResume|\.addButton|\.apply|\.save|\.message button)$/;

/** The parts of the selectors whose rules use a token of the main button, without their states. */
function usingAccent(file: string): string[] {
  const text = readFileSync(new URL(file, SRC), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  return [...text.matchAll(/([^{};]+)\{([^{}]*)\}/g)]
    .filter(([, , body]) => /var\(--aq-(on-)?accent\b/.test(body ?? ""))
    .flatMap(([, selectors]) => (selectors ?? "").split(","))
    .map((selector) => selector.trim().replace(/:(hover|active|not\(:disabled\)|enabled)/g, ""));
}

describe("the styles of the editor", () => {
  it("are all looked at", () => {
    expect(files.length).toBeGreaterThan(40);
    expect(all.length).toBeGreaterThan(2_000);
  });

  it("take their colours from the tokens", () => {
    expect(
      wrong(
        ({ value }) =>
          /#[\da-f]{3,8}\b|\b(rgba?|hsla?|oklch|oklab)\(/i.test(value) ||
          // Only how much shows of what is under a mask, no colour anyone sees.
          (NAMED.test(value) && !/^linear-gradient\((to \w+, )?[^)]*black/.test(value)),
      ),
    ).toEqual([]);
  });

  it("keep the colour of the main button to main buttons", () => {
    const uses = files.flatMap((file) => usingAccent(file).map((selector) => ({ file, selector })));
    expect(uses.length).toBeGreaterThan(0);
    expect(uses.filter(({ selector }) => !MAIN_BUTTON.test(selector))).toEqual([]);
  });

  it("have the radii of the tokens", () => {
    expect(
      wrong(
        ({ property, value }) =>
          /^border-(\w+-)*radius$/.test(property) && /\d/.test(value.replace(/\b0\b/g, "")),
      ),
    ).toEqual([]);
  });

  it("have sizes of words that grow with the size people choose", () => {
    expect(
      wrong(
        ({ property, value }) =>
          (property === "font-size" || property === "font") &&
          /\d(px|pt|rem)/.test(value) &&
          !/var\(--aq-(font|size)-scale\)/.test(value),
      ),
    ).toEqual([]);
  });

  it("only use tokens there are", () => {
    const tokens = readFileSync(new URL("tokens.css", import.meta.url), "utf8");
    const own = new Set(
      [tokens, ...files.map((file) => readFileSync(new URL(file, SRC), "utf8"))].flatMap((text) =>
        [...text.matchAll(/(--aq-[\w-]+)\s*:/g)].map((match) => match[1]),
      ),
    );
    expect(
      wrong(({ value }) =>
        // One with something to fall back on is set from a component.
        [...value.matchAll(/var\((--aq-[\w-]+)\s*\)/g)].some((match) => !own.has(match[1])),
      ),
    ).toEqual([]);
  });
});
