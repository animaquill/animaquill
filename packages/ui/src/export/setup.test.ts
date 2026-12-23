import type { LocalFolder, SettingsStore } from "@animaquill/host";
import { StillFailed } from "@animaquill/render";
import { describe, expect, it, vi } from "vitest";
import { project } from "./checkup-support.ts";
import { bitrateOf, firstChoice, shapeOf, type ExportChoice } from "./choice.ts";
import { chooseEncoding } from "./codecs.ts";
import type { ExportCompositor } from "./compositor.ts";
import { ExportSettings } from "./settings.ts";
import { ExportSetup, type ExportSetupOptions, type SetupIssue } from "./setup.ts";

/** What follows from what people choose in the dialog of an export, without the dialog. */

const t = ((key: string, options?: { reason?: string }) =>
  key.startsWith("export.preset.")
    ? (key.split(".").at(-1) ?? key)
    : [key, options?.reason].filter(Boolean).join(" ")) as never;

async function setUp(changes: Partial<ExportSetupOptions> = {}) {
  const values = new Map<string, unknown>();
  const store: SettingsStore = {
    load: async (key) => values.get(key),
    save: async (key, value) => void values.set(key, value),
    listen: () => () => {},
  };
  const state = project().getState();
  const goTo = vi.fn();
  const compositor = {
    still: async () => ({ width: 640, height: 360, close: () => {} }) as ImageBitmap,
    startEncoding: async () => {},
    encodeFrame: async () => undefined,
    finishEncoding: async () => {},
    dispose: () => {},
  };
  const setup = await ExportSetup.start({
    state,
    timeline: "main",
    seconds: 3,
    rate: { fps: 30, nominal: 30 } as never,
    editor: { model: undefined },
    ranges: [
      { id: "all", from: 0, to: 20 },
      { id: "selection", from: 5, to: 6 },
    ],
    choice: firstChoice(state.manifest.formats) as ExportChoice,
    taken: new Set(),
    audible: true,
    captioned: false,
    cardFailed: false,
    waiting: 0,
    windows: true,
    project: "p",
    settings: new ExportSettings(store),
    presets: [],
    encodingOf: (choice) =>
      chooseEncoding(shapeOf(choice), bitrateOf(choice), async () => true, new Set()),
    soundOf: async () => undefined,
    compositor: () => compositor as unknown as ExportCompositor,
    projectFolder: undefined,
    folder: undefined,
    places: ["folder", "download"],
    chooseFolder: async () => ({ name: "成片" }) as LocalFolder,
    chooseImage: undefined,
    issues: () => [],
    goTo,
    t,
    ...changes,
  });
  return { setup, compositor, goTo };
}

describe("the setup of an export", () => {
  it("has the captions in the picture until people say otherwise, and knows it next time", async () => {
    const without = await setUp();
    expect(without.setup.request()).not.toHaveProperty("captions");
    const { setup } = await setUp({ captioned: true });
    expect(setup.request()?.captions).toEqual({ inPicture: true, file: false });
    setup.chooseCaptions({ inPicture: false });
    setup.chooseCaptions({ file: true });
    expect(setup.request()?.captions).toEqual({ inPicture: false, file: true });
    const choice = { ...setup.getSnapshot().choice, captions: { inPicture: false, file: true } };
    const again = await setUp({ captioned: true, choice });
    expect(again.setup.request()?.captions).toEqual({ inPicture: false, file: true });
    // What was chosen when there were some says nothing of a timeline without any.
    const none = await setUp({ choice });
    expect(none.setup.getSnapshot().captions.inPicture).toBe(true);
  });

  it("is ready to go as it opens, with nothing filled in", async () => {
    const { setup } = await setUp();
    expect(setup.getSnapshot()).toMatchObject({
      card: "format:small",
      name: "片子",
      // No folder was ever chosen, so it goes where nobody has to be asked.
      place: "download",
      at: 3,
    });
    expect(setup.request()).toMatchObject({
      name: "片子",
      choice: { width: 640, height: 360, fps: "30", quality: "standard", loudness: true },
      range: { from: 0, to: 20 },
    });
    // The sound cannot be encoded here, which it says at once.
    expect(setup.getSnapshot().issue?.text).toBe("export.setup.noSound");
  });

  it("names the file by what it is for, until people name it", async () => {
    const { setup } = await setUp();
    setup.choose({ width: 1080, height: 1920 });
    expect(setup.changesShape).toBe(true);
    expect(setup.getSnapshot()).toMatchObject({ card: "preset:vertical", name: "片子-vertical" });
    setup.rename("终版");
    setup.choose({ width: 1080, height: 1080 });
    expect(setup.request()?.name).toBe("终版");
    // Nothing is no name: the suggested one is taken.
    setup.rename("  ");
    expect(setup.request()?.name).toBe("片子-square");
  });

  it("offers to keep what no card has, and knows it again", async () => {
    const { setup } = await setUp();
    expect(setup.getSnapshot().canSave).toBe(false);
    setup.choose({ fps: "24", quality: "small" });
    expect(setup.getSnapshot()).toMatchObject({ card: "format:small", canSave: true });
    await setup.addPreset("发给客户");
    const [own] = setup.getSnapshot().presets;
    expect(setup.getSnapshot()).toMatchObject({ card: own?.id, canSave: false });
    expect(setup.getSnapshot().name).toBe("片子-发给客户");
    setup.choose({ fps: "30", quality: "standard" });
    expect(setup.getSnapshot()).toMatchObject({ card: "format:small", canSave: false });
    if (own) setup.choosePreset(own);
    expect(setup.getSnapshot()).toMatchObject({ card: own?.id, choice: { fps: "24" } });
    const [first] = setup.cards;
    if (first) setup.chooseCard(first);
    expect(setup.getSnapshot()).toMatchObject({
      card: "format:small",
      choice: { fps: "30", quality: "standard" },
    });
  });

  it("works the bitrate of people out anew for another size", async () => {
    const { setup } = await setUp();
    setup.choose({ quality: 40 });
    await vi.waitFor(() => expect(setup.getSnapshot().encoding?.config.bitrate).toBe(40_000_000));
    setup.choose({ width: 1920, height: 1080 });
    expect(setup.getSnapshot().choice.quality).toBe("standard");
  });

  it("goes to a folder people chose, and keeps the preview in the part that goes out", async () => {
    const { setup } = await setUp();
    await setup.choosePlace("folder");
    expect(setup.getSnapshot()).toMatchObject({ place: "folder", folder: { name: "成片" } });
    setup.chooseRange("selection");
    expect(setup.getSnapshot().at).toBe(5);
    setup.seek(9);
    expect(setup.getSnapshot().at).toBeCloseTo(6 - 1 / 30, 6);
  });

  it("says before it starts what the export would stop at, and goes there", async () => {
    const { setup, compositor, goTo } = await setUp();
    compositor.encodeFrame = async () => {
      throw new StillFailed({ reason: "scene-frame", layer: "c", wanted: 1, got: 0 });
    };
    setup.show();
    await vi.waitFor(() => expect(setup.getSnapshot().issue).toMatchObject({ severity: "error" }));
    expect(setup.getSnapshot().issue?.text).toContain("export.setup.broken");
    setup.getSnapshot().issue?.go?.();
    expect(goTo).toHaveBeenCalledOnce();
    setup.dispose();
  });

  it("says what a scene ran into while it was drawn, where the preview did not see it", async () => {
    type Compositor = ExportSetupOptions["compositor"];
    let tell: Parameters<Compositor>[2] | undefined;
    const seen: SetupIssue[] = [];
    const { setup, compositor, goTo } = await setUp({
      issues: () => seen,
      compositor: (_, use, onTrouble) => {
        if (use === "export-preview") tell = onTrouble;
        return compositor as unknown as ExportCompositor;
      },
    });
    setup.show();
    await vi.waitFor(() => expect(tell).toBeDefined());
    tell?.("c", { kind: "error", message: "坏了" });
    expect(setup.getSnapshot().issue).toMatchObject({
      severity: "error",
      text: "export.setup.sceneTrouble",
    });
    setup.getSnapshot().issue?.go?.();
    expect(goTo).toHaveBeenCalledWith(3);
    seen.push({ severity: "error", text: "预览里看到的" });
    setup.rename("a");
    expect(setup.getSnapshot()).toMatchObject({ issue: { text: "预览里看到的" } });
    setup.dispose();
  });

  it("draws the frame of the cover, and lets go of it", async () => {
    const { setup, compositor } = await setUp();
    const still = vi.fn(compositor.still);
    compositor.still = still;
    setup.show();
    await vi.waitFor(() => expect(setup.getSnapshot().picture).toBeDefined());
    setup.coverFromFrame();
    await vi.waitFor(() => expect(setup.getSnapshot().coverPicture).toBeDefined());
    // It stays that frame while the preview goes elsewhere.
    const { coverPicture } = setup.getSnapshot();
    setup.seek(9);
    await vi.waitFor(() => expect(still).toHaveBeenLastCalledWith(9));
    expect(setup.getSnapshot()).toMatchObject({ cover: { seconds: 3 }, coverPicture });
    setup.dropCover();
    expect(setup.getSnapshot().coverPicture).toBeUndefined();
    setup.dispose();
  });

  it("cannot go where nothing encodes such a picture", async () => {
    const { setup } = await setUp({ encodingOf: async () => undefined });
    expect(setup.request()).toBeUndefined();
    expect(setup.getSnapshot().issue).toMatchObject({
      severity: "error",
      text: "export.setup.cannotEncode",
    });
  });
});
