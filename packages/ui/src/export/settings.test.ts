import type { SettingsStore } from "@animaquill/host";
import { describe, expect, it } from "vitest";
import { firstChoice, type ExportChoice, type Format } from "./choice.ts";
import { ExportSettings } from "./settings.ts";

const WIDE = { id: "wide", name: "横屏", width: 1920, height: 1080, fps: "30" } as Format;

function setUp(before: Record<string, unknown> = {}) {
  const values = new Map<string, unknown>(Object.entries(before));
  const store: SettingsStore = {
    load: async (key) => values.get(key),
    save: async (key, value) => void values.set(key, JSON.parse(JSON.stringify(value))),
    listen: () => () => {},
  };
  return { values, settings: new ExportSettings(store) };
}

const chosen: ExportChoice = {
  ...(firstChoice([WIDE]) as ExportChoice),
  width: 1080,
  height: 1920,
  fit: "blur",
  quality: "high",
  loudness: false,
};

describe("what is remembered of exports", () => {
  it("is what was chosen for each project", async () => {
    const { settings } = setUp();
    await settings.keep("a", { ...chosen, place: "download" });
    expect(await settings.choiceFor("a", [WIDE])).toEqual({ ...chosen, place: "download" });
  });

  it("has what becomes of the captions, for that project", async () => {
    const { settings } = setUp();
    const captions = { inPicture: false, file: true };
    await settings.keep("a", { ...chosen, captions });
    expect((await settings.choiceFor("a", [WIDE]))?.captions).toEqual(captions);
    expect((await settings.choiceFor("b", [WIDE]))?.captions).toBeUndefined();
  });

  it("starts another project as it is, with the quality and the place of the last one", async () => {
    const { settings } = setUp();
    await settings.keep("a", { ...chosen, place: "folder" });
    expect(await settings.choiceFor("b", [WIDE])).toEqual({
      ...firstChoice([WIDE]),
      quality: "high",
      loudness: false,
      place: "folder",
    });
  });

  it("starts anew when the version it was of is gone", async () => {
    const { settings } = setUp();
    await settings.keep("a", { ...chosen, format: "gone" });
    expect(await settings.choiceFor("a", [WIDE])).toMatchObject({ width: 1920, height: 1080 });
  });

  it("takes the quality kept before choices were, and nothing that is broken", async () => {
    expect(
      await setUp({ "export.video": { quality: "small" } }).settings.choiceFor("a", [WIDE]),
    ).toMatchObject({ quality: "small" });
    const broken = { projects: [{ project: "a", choice: { width: "x" } }, 3], presets: [null, {}] };
    const { settings } = setUp({ "export.choices": broken });
    expect(await settings.choiceFor("a", [WIDE])).toEqual(firstChoice([WIDE]));
    expect(await settings.presets()).toEqual([]);
  });

  it("has the presets people made, one of a name, until they take them out", async () => {
    const { settings } = setUp();
    const { width, height, fit, quality, loudness } = chosen;
    const preset = { name: "抖音", width, height, fit, quality, loudness };
    await settings.addPreset(preset);
    const [own] = await settings.addPreset({ ...preset, quality: "small" });
    expect(await settings.presets()).toMatchObject([{ name: "抖音", quality: "small" }]);
    expect(await settings.removePreset(own?.id ?? "")).toEqual([]);
  });
});
