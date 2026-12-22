import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CATALOG } from "./catalog.ts";
import { inRanges, packRanges, unpackRanges } from "./covers.ts";
import { facesOf, fontFacesCss } from "./faces.ts";
import { FONT_FILES } from "./files.ts";
import {
  CHOICES,
  DEFAULT_FONT,
  EMOJI_FONT,
  builtInById,
  builtInFont,
  hasEmoji,
  namesOf,
  sameName,
} from "./names.ts";
import { CHARACTERS } from "./characters.ts";
import { BLANK_FONT, rangesOf } from "./shapes.ts";

const lacking = (text: string) => {
  const ranges = rangesOf(DEFAULT_FONT);
  return [...text].filter((char) => !inRanges(ranges, char.codePointAt(0) as number)).join("");
};

describe("the catalog", () => {
  it("has every file as it says, with its licence", () => {
    const files = readdirSync(FONT_FILES);
    for (const { id, file, hash, size, license, emoji } of CATALOG) {
      const bytes = readFileSync(join(FONT_FILES, file));
      expect(bytes.length, id).toBe(size);
      const digest = createHash("sha256").update(bytes).digest("base64");
      expect(`sha256-${digest.replaceAll("+", "-").replaceAll("/", "_")}`, id).toBe(hash);
      expect(license).toBe("OFL-1.1");
      const text = readFileSync(join(FONT_FILES, `${id}.license.txt`), "utf8");
      expect(text, id).toContain("SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007");
      expect(text, id).toContain("Copyright");
      if (!emoji) expect(files, id).toContain(`${id}.svg`);
    }
    // Nothing else, such as a file of a version that nobody can name.
    for (const file of files)
      expect(
        CATALOG.some(({ id }) => file.startsWith(`${id}.`)),
        file,
      ).toBe(true);
  });

  it("has names that lead to one font each, whatever case they are in", () => {
    const names = CATALOG.flatMap(namesOf).map(sameName);
    expect(new Set(names).size).toBe(names.length);
    expect(builtInFont("得意黑")?.id).toBe("smiley-sans@1");
    expect(builtInFont(" smiley sans ")?.id).toBe("smiley-sans@1");
    expect(builtInFont("思源黑体")).toBe(DEFAULT_FONT);
    expect(builtInFont("微软雅黑")).toBeUndefined();
    expect(builtInById("noto-color-emoji@1")).toBe(EMOJI_FONT);
    expect(CHOICES.map(({ label }) => label)).toEqual([
      "思源黑体",
      "思源宋体",
      "得意黑",
      "霞鹜文楷",
      "霞鹜漫黑",
      "站酷快乐体",
      "站酷庆科黄油体",
      "马善政毛笔楷书",
    ]);
  });
});

describe("the default font", () => {
  it("has all 8105 characters of the table of common ones", () => {
    const table = readFileSync(new URL("../scripts/table-8105.txt", import.meta.url), "utf8");
    const characters = table.replaceAll("\n", "");
    expect([...characters]).toHaveLength(8105);
    expect(lacking(characters)).toBe("");
  });

  it("has the names, the elements and the words of the net that smaller tables lack", () => {
    expect(lacking("啰喆堃镕玥珺祎翀瞭噁囧槑鿔鿭鿫鿏𬬻𬭊𬭳𬭛𬭶")).toBe("");
    expect(lacking("ABCabc0129，。！？；：“”‘’…—《》【】、·￥℃㎡①②→±×÷αβπあア")).toBe("");
  });
});

describe("characters as ranges", () => {
  it("come back as they were packed", () => {
    const ranges = [
      [0x20, 0x7e],
      [0xa0, 0xa0],
      [0x4e00, 0x9fff],
      [0x20000, 0x2a6df],
      [0x10ffff, 0x10ffff],
    ] as const;
    expect(unpackRanges(packRanges(ranges))).toEqual(ranges);
    expect(unpackRanges("")).toEqual([]);
    expect(() => unpackRanges("gA==")).toThrow();
    expect(() => unpackRanges("/////w8=")).toThrow();
    expect(Object.keys(CHARACTERS)).toEqual(CATALOG.map(({ id }) => id));
    for (const font of CATALOG) expect(packRanges(rangesOf(font))).toBe(CHARACTERS[font.id]);
  });
});

describe("emoji", () => {
  it("are what asks to be one, and what the default font has not", () => {
    for (const text of ["好😀", "👨‍👩‍👧", "🇨🇳", "❤️", "1️⃣", "👍🏽"])
      expect(hasEmoji(text), text).toBe(true);
    for (const text of ["", "你好", "1#*", "©®", "→①", "a\u200db", "鿔"])
      expect(hasEmoji(text), text).toBe(false);
  });
});

describe("faces", () => {
  const file = (from: number, to = from, style: "normal" | "italic" = "normal") => ({
    weight: [from, to] as const,
    style,
  });

  it("stand for every weight between them, without a gap", () => {
    expect(facesOf([file(400)]).map(({ weight }) => weight)).toEqual([[1, 1000]]);
    expect(facesOf([file(700), file(400)]).map(({ weight }) => weight)).toEqual([
      [1, 550],
      [551, 1000],
    ]);
    expect(facesOf([file(400), file(400)])).toHaveLength(1);
    expect(facesOf([file(400), file(700, 700, "italic")]).map(({ style }) => style)).toEqual([
      "normal",
      "italic",
    ]);
  });

  it("come with the default font below each, under every name", () => {
    const css = fontFacesCss(
      [{ names: ["得意黑", 'a"b'], files: [file(400)] }],
      () => "own.woff2",
      "default.woff2",
    );
    const rules = css.split("\n");
    expect(rules).toHaveLength(4);
    expect(rules[0]).toContain('font-family:"得意黑";src:url("default.woff2")');
    expect(rules[1]).toContain('font-family:"得意黑";src:url("own.woff2")');
    expect(rules[0]?.split("font-weight")[1]).toBe(rules[1]?.split("font-weight")[1]);
    expect(rules[2]).toContain('font-family:"a\\22 b"');
  });
});

describe("the blank font", () => {
  it("is a small WOFF2", () => {
    const bytes = Buffer.from(BLANK_FONT, "base64");
    expect(bytes.subarray(0, 4).toString("latin1")).toBe("wOF2");
    expect(bytes.length).toBeLessThan(1000);
  });
});
