import type { SceneFont } from "@animaquill/core";
import { DEFAULT_FONT, builtInFont, type CatalogFont } from "@animaquill/fonts";
import { describe, expect, it } from "vitest";
import type { FontShelf } from "../text/font-shelf.ts";
import { sceneFontFiles } from "./scene-fonts.ts";

const sceneFont = ({ family, hash, weight }: CatalogFont): SceneFont => ({
  family,
  names: [family],
  files: [{ hash, weight, style: "normal" }],
});
const SMILEY = builtInFont("得意黑") as CatalogFont;
const FONTS = [sceneFont(DEFAULT_FONT), sceneFont(SMILEY)];

const shelfWith = (ids: readonly string[]): FontShelf => ({
  file: async ({ id }) => {
    if (!ids.includes(id)) throw new TypeError("offline");
    return new Blob([`editor ${id}`]);
  },
  has: async ({ id }) => ids.includes(id),
});

const nothing = async () => undefined;

const textsOf = async (files: ReadonlyMap<string, Blob>) =>
  Object.fromEntries(
    await Promise.all([...files].map(async ([path, file]) => [path, await file.text()] as const)),
  );

describe("the fonts of a scene", () => {
  it("are files with a stylesheet that has them by name, the default one below each", async () => {
    const shelf = shelfWith([DEFAULT_FONT.id, SMILEY.id]);
    const { files, missing } = await sceneFontFiles(FONTS, nothing, shelf);
    const { "aq-lib/fonts/page.css": css = "", ...others } = await textsOf(files);
    expect(missing).toEqual([]);
    expect(Object.values(others)).toEqual([`editor ${DEFAULT_FONT.id}`, `editor ${SMILEY.id}`]);
    const faces = css.split("\n").filter((line) => line.includes("得意黑"));
    expect(faces).toHaveLength(2);
    expect(faces[0]).toContain('url("0.woff2")');
    expect(faces[1]).toContain('url("1.woff2")');
    // The same in everything else, so that the browser takes them for one face.
    expect(faces[0]?.replace("0.woff2", "1.woff2")).toBe(faces[1]);
  });

  it("come from the project first, also where the editor could not get them", async () => {
    const own = async (hash: string) =>
      hash === SMILEY.hash ? new Blob(["project"]) : Promise.reject(new Error("gone"));
    const { files, missing } = await sceneFontFiles(FONTS, own, shelfWith([DEFAULT_FONT.id]));
    expect(missing).toEqual([]);
    expect(await files.get("aq-lib/fonts/1.woff2")?.text()).toBe("project");
  });

  it("are missing by family, and what there is still works", async () => {
    const without = await sceneFontFiles(FONTS, nothing, shelfWith([SMILEY.id]));
    expect(without.missing).toEqual([DEFAULT_FONT.family]);
    const css = await without.files.get("aq-lib/fonts/page.css")?.text();
    expect(css?.split("\n")).toHaveLength(1);
    const none = await sceneFontFiles(FONTS, nothing, shelfWith([]));
    expect(none.files.size).toBe(0);
    expect(none.missing).toHaveLength(2);
  });

  it("are nothing for a scene that names none", async () => {
    expect((await sceneFontFiles([], nothing, shelfWith([]))).files.size).toBe(0);
  });
});
