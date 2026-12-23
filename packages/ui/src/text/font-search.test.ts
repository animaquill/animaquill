import { CHOICES } from "@animaquill/fonts";
import { expect, test } from "vitest";
import { initialsOf, matchesFont } from "./font-search.ts";

test("takes the first letters of the pinyin, and of other words", () => {
  expect(initialsOf("得意黑")).toBe("dyh");
  expect(initialsOf("霞鹜文楷 Lite")).toBe("xwwkl");
  expect(initialsOf("Noto Sans SC")).toBe("nss");
  expect(initialsOf("楷书 行书")).toBe("ksxs");
});

test("finds a font by a part of a name, in any case and with any spaces, or by its letters", () => {
  const names = ["思源黑体", "Noto Sans SC"];
  for (const typed of ["", " ", "黑", "syht", "yh", "notosans", "SANS sc", "nss"]) {
    expect(matchesFont(names, typed), typed).toBe(true);
  }
  for (const typed of ["宋", "xyz", "htsy"]) expect(matchesFont(names, typed), typed).toBe(false);
});

test("every font of the editor is found by the letters of its name", () => {
  for (const { label } of CHOICES) {
    const letters = initialsOf(label);
    expect(letters, label).toMatch(/^[a-z0-9]{2,}$/);
    expect(matchesFont([label], letters), label).toBe(true);
  }
});
