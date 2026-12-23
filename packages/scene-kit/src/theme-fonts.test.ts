import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { fontsOfKit } from "./theme-fonts.ts";

const css = readFileSync(new URL("./kit/kit.css", import.meta.url), "utf8");

test("the fonts of the themes are those the styles ask for first", () => {
  const asked = [...css.matchAll(/--font-(?:body|display):\s*"([^"]+)"/g)].map(([, name]) => name);
  const themes = [...css.matchAll(/data-theme=("[\w-]+")/g)].map(([, theme]) => theme as string);
  expect(new Set(fontsOfKit(themes))).toEqual(new Set(asked));
});

test("a theme brings its font only where something says it", () => {
  expect(fontsOfKit(['<html data-theme="ink"><p class="paper">candy'])).toEqual([
    "Noto Sans SC",
    "Noto Serif SC",
  ]);
  expect(fontsOfKit(["document.documentElement.dataset.theme = 'candy'"])).toEqual([
    "Noto Sans SC",
    "ZCOOL KuaiLe",
  ]);
});
