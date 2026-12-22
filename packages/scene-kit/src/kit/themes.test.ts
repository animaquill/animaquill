import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const css = readFileSync(new URL("./kit.css", import.meta.url), "utf8");

const THEMES = ["ink", "paper", "mono", "mint", "candy", "blueprint"] as const;

/** The variables a theme ends up with, in the order they are written. `bare` is with `data-bg="none"`. */
function variablesOf(theme: string, bare = false): Map<string, string> {
  const found = new Map<string, string>();
  for (const [, selector = "", body = ""] of css.matchAll(/^ {2}(:root[^{]*)\{([^}]*)\}/gm)) {
    if (selector.includes("data-bg")) {
      if (!bare) continue;
      const [yes = "", not = ""] = selector.split(":not(");
      if (not.includes(`"${theme}"`)) continue;
      if (yes.includes("data-theme") && !yes.includes(`"${theme}"`)) continue;
    } else if (!/^:root,|^:root\s*$/.test(selector) && !selector.includes(`"${theme}"`)) continue;
    for (const [, name = "", value = ""] of body.matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
      found.set(name, value.trim());
    }
  }
  return found;
}

type Color = readonly [red: number, green: number, blue: number, alpha: number];

const over = (top: Color, below: Color): Color => {
  const [, , , alpha] = top;
  const at = (index: 0 | 1 | 2) => top[index] * alpha + below[index] * (1 - alpha);
  return [at(0), at(1), at(2), 1];
};

function colorOf(variables: ReadonlyMap<string, string>, name: string): Color {
  const read = (value: string): Color => {
    const hex = /^#([0-9a-f]{6})$/i.exec(value)?.[1];
    if (hex) {
      const at = (from: number) => Number.parseInt(hex.slice(from, from + 2), 16);
      return [at(0), at(2), at(4), 1];
    }
    if (value === "transparent") return [0, 0, 0, 0];
    const variable = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
    if (variable) return colorOf(variables, variable);
    const [, one = "", share = "", other = ""] =
      /^color-mix\(in srgb, (\S+) (\d+)%, (\S+)\)$/.exec(value) ?? [];
    const [a, b, part] = [read(one), read(other), Number(share) / 100];
    if (other === "transparent") return [a[0], a[1], a[2], part];
    const at = (index: 0 | 1 | 2) => a[index] * part + b[index] * (1 - part);
    return [at(0), at(1), at(2), 1];
  };
  const value = variables.get(name);
  if (value === undefined) throw new Error(`There is no ${name}`);
  return read(value);
}

const lightOf = ([red, green, blue]: Color) => {
  const [r, g, b] = [red, green, blue].map((part) => {
    const share = part / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

function contrast(one: Color, other: Color): number {
  const [low, high] = [lightOf(one), lightOf(other)].toSorted((a, b) => a - b) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

for (const theme of THEMES) {
  test(`${theme}: one can read it`, () => {
    const variables = variablesOf(theme);
    const color = (name: string) => colorOf(variables, name);
    const page = color("--bg");
    const card = over(color("--card"), page);
    // The background goes over into --bg-2, so text can be on either.
    for (const [on, below] of Object.entries({ page, "--bg-2": color("--bg-2"), card })) {
      expect(contrast(color("--fg"), below), `text on ${on}`).toBeGreaterThanOrEqual(7);
      expect(contrast(color("--muted"), below), `muted on ${on}`).toBeGreaterThanOrEqual(4.5);
      // Large type and lines.
      expect(contrast(color("--accent"), below), `accent on ${on}`).toBeGreaterThanOrEqual(3);
      expect(contrast(color("--accent-2"), below), `accent 2 on ${on}`).toBeGreaterThanOrEqual(3);
    }
    expect(contrast(color("--accent"), page), "accent").toBeGreaterThanOrEqual(4.5);
    expect(contrast(color("--on-accent"), color("--accent")), "on accent").toBeGreaterThanOrEqual(
      4.5,
    );
    const marked = over(color("--hl-bg"), page);
    expect(contrast(color("--hl"), marked), "highlight").toBeGreaterThanOrEqual(4.5);
  });
}

const BLACK: Color = [0, 0, 0, 1];
const WHITE: Color = [255, 255, 255, 1];

for (const theme of THEMES) {
  test(`${theme}: one can read a card over any video`, () => {
    const variables = variablesOf(theme, true);
    for (const [on, video] of Object.entries({ black: BLACK, white: WHITE })) {
      const card = over(colorOf(variables, "--card"), video);
      expect(contrast(colorOf(variables, "--fg"), card), on).toBeGreaterThanOrEqual(7);
      expect(contrast(colorOf(variables, "--muted"), card), on).toBeGreaterThanOrEqual(4.5);
    }
  });
}

test("a theme changes nothing but variables", () => {
  for (const [, body = ""] of css.matchAll(/:root[^{]*data-theme[^{]*\{([^}]*)\}/g)) {
    for (const line of body.split(";")) {
      const name = line.trim().split(":")[0] ?? "";
      if (name !== "") expect(name).toMatch(/^--/);
    }
  }
});

test("all of it is in the layer", () => {
  const outside = css.replaceAll(/\/\*[\s\S]*?\*\//g, "").trim();
  expect(outside.startsWith("@layer aq-kit {")).toBe(true);
  let depth = 0;
  const ends = [...outside].flatMap((one, index) => {
    if (one === "{") depth += 1;
    if (one === "}") depth -= 1;
    return one === "}" && depth === 0 ? [index] : [];
  });
  expect(ends).toEqual([outside.length - 1]);
});
