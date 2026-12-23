import { orderedTracks, type ClipState } from "@animaquill/core";
import type { TFunction } from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MenuItem } from "../parts/Menu.tsx";
import { MemoryLibrary, memoryAddress, memoryWindow } from "../workbench/memory-library.ts";
import { ProjectSession } from "../workbench/session.ts";
import { RULER_HEIGHT, TimelineEditor } from "./editor.ts";
import { fixLength } from "./length-support.ts";
import {
  clipMenu,
  emptyMenu,
  joinMenu,
  markerMenu,
  rulerMenu,
  sectionMenu,
  trackMenu,
  transitionMenu,
  type MenuGroups,
  type MenuSite,
} from "./menus.ts";

/** The keys of the texts, which say what the items are without depending on how they read. */
const t = ((key: string) => key) as unknown as TFunction;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

async function setup() {
  const session = new ProjectSession(new MemoryLibrary(), memoryAddress(), {
    createFailed: vi.fn(),
    notFound: vi.fn(),
    openFailed: vi.fn(),
    tooNew: vi.fn(),
    damaged: vi.fn(),
    saveFailed: vi.fn(),
    saveRecovered: vi.fn(),
  });
  await session.create("菜单");
  const { store } = session;
  if (!store) throw new Error("no project");
  fixLength(store);
  const commandFailed = vi.fn();
  const editor = new TimelineEditor(
    session,
    memoryWindow(),
    { load: async () => undefined, save: async () => {}, listen: () => () => {} },
    { commandFailed },
    { now: () => 0, nextFrame: () => () => {} },
  );
  await editor.load();
  editor.setViewport(1000, 400);
  const run = (type: string, params: object) => {
    const result = store.execute({ type, params: { timeline: "main", ...params } });
    if (!result.ok) throw new Error(`${result.error.code}: ${JSON.stringify(result.error.params)}`);
  };
  const main = () => store.getState().timelines["main"]!;
  const trackOf = (kind: string) =>
    orderedTracks(main()).find((track) => track.kind === kind)?.id as string;
  const [video, audio] = [trackOf("video"), trackOf("audio")];
  const add = (id: string, start: number, duration: number, extra: object = {}) =>
    run("clip.add", {
      track: video,
      id,
      start: String(start),
      duration: String(duration),
      source: { kind: "color", color: "#112233" },
      ...extra,
    });
  const site = {
    editor,
    t,
    keyOf: vi.fn((action: string) => (action === "copy" ? "Ctrl+C" : undefined)),
    hasCode: vi.fn<(clip: ClipState) => boolean>(() => false),
    openCode: vi.fn(),
    isInAssets: vi.fn<(clip: ClipState) => boolean>(() => false),
    showInAssets: vi.fn(),
    openProperties: vi.fn(),
    addCaption: vi.fn(),
    style: { copyable: undefined, canPasteStyle: false, copyStyle: vi.fn(), pasteStyle: vi.fn() },
    soundFailed: vi.fn<(clip: ClipState) => boolean>(() => false),
    retrySound: vi.fn(),
    pickColor: vi.fn(),
    newScene: vi.fn(),
  } satisfies MenuSite;
  const row = (id = video) => editor.model!.rows.find((each) => each.id === id)!;
  const box = (id: string) => editor.model!.boxes.get(id)!;
  const menuOf = (id: string, frame = 0) => {
    if (!editor.getSnapshot().selection.has(id)) editor.selectOnly(id);
    return clipMenu(site, box(id), row(box(id).clip.track), frame);
  };
  return { store, editor, site, run, main, video, audio, add, row, box, menuOf, commandFailed };
}

const ids = (groups: MenuGroups) => groups.map((group) => group.map(({ id }) => id));
const find = (groups: MenuGroups, id: string): MenuItem => {
  const all = groups.flat();
  const item = [...all, ...all.flatMap(({ items }) => items?.flat() ?? [])].find(
    (each) => each.id === id,
  );
  if (!item) throw new Error(`no ${id} in ${JSON.stringify(ids(groups))}`);
  return item;
};
const choose = (groups: MenuGroups, id: string) => find(groups, id).run();

describe("the menu of a clip", () => {
  it("has speed, standing still and starting over for what goes along a time of its own", async () => {
    const { add, menuOf, editor, main, audio, store } = await setup();
    const film = { kind: "video", media: { asset: "v" } };
    add("film", 0, 4, { source: film });
    add("voice", 4, 4, { track: audio, source: { kind: "audio", media: { asset: "a" } } });
    add("still", 8, 2);
    // Where people pointed, as the playhead is not on it: nobody knows how long the file is.
    editor.goTo(150);
    const pointed = menuOf("film", 30);
    expect(ids(pointed)).toContainEqual(["speed", "freezeHere", "freezeRestHere"]);
    editor.goTo(60);
    expect(ids(menuOf("film", 30))).toContainEqual(["speed", "freeze", "freezeRest"]);
    editor.selectOnly("voice");
    expect(ids(menuOf("voice", 150)).flat()).toContain("speed");
    expect(ids(menuOf("voice", 150)).flat()).not.toContain("freezeHere");
    editor.selectOnly("still");
    expect(ids(menuOf("still", 270)).flat()).not.toContain("speed");

    editor.selectOnly("voice");
    const { items = [] } = find(menuOf("voice"), "speed");
    expect(ids(items)).toEqual([
      ["speed-0.5", "speed-0.75", "speed-1.25", "speed-1.5", "speed-2", "speed-4"],
      ["changeSpeed"],
      ["reverse"],
    ]);
    choose(menuOf("voice"), "speed-2");
    expect(main().clips["voice"]).toMatchObject({ duration: "2", time: { speed: 2 } });
    expect(find(menuOf("voice"), "speed-2").selected).toBe(true);
    choose(menuOf("voice"), "resetSpeed");
    expect(main().clips["voice"]?.time).toBeUndefined();
    store.undo();
    expect(main().clips["voice"]?.time).toMatchObject({ speed: 2 });
  });

  it("has what can be done with it and nothing greyed out", async () => {
    const { add, menuOf, editor } = await setup();
    add("a", 0, 6);
    editor.goTo(180);
    const menu = menuOf("a", 90);
    expect(ids(menu)).toEqual([
      ["cut", "copy", "delete", "rippleDelete"],
      ["splitHere"],
      ["renameClip", "color", "toggleEnabled"],
      ["properties"],
    ]);
    expect(menu.flat().every(({ disabled }) => disabled === undefined)).toBe(true);
    expect(find(menu, "copy").shortcut).toBe("Ctrl+C");
  });

  it("copies, and pastes once there is something to paste", async () => {
    const { add, menuOf, main, editor } = await setup();
    add("a", 0, 2);
    choose(menuOf("a"), "copy");
    editor.goTo(150);
    choose(menuOf("a"), "paste");
    expect(Object.values(main().clips).map(({ start }) => start)).toEqual(["0", "5"]);
    choose(menuOf("a"), "cut");
    editor.goTo(210);
    choose(menuOf("a"), "paste");
    expect(Object.values(main().clips).map(({ start }) => start)).toEqual(["5", "7"]);
  });

  it("splits at the playhead where that is in the clip, and else where people pointed", async () => {
    const { add, menuOf, main, editor } = await setup();
    add("a", 0, 4);
    choose(menuOf("a", 60), "splitHere");
    expect(main().clips["a"]?.duration).toBe("2");
    editor.goTo(30);
    choose(menuOf("a", 45), "split");
    expect(main().clips["a"]?.duration).toBe("1");
    // The playhead is in another clip, which this menu is not about.
    add("b", 10, 4);
    editor.goTo(15);
    choose(menuOf("b", 360), "splitHere");
    expect([main().clips["a"]?.duration, main().clips["b"]?.duration]).toEqual(["1", "2"]);
  });

  it("trims to the playhead, from a menu of its own", async () => {
    const { add, menuOf, main, editor } = await setup();
    add("a", 0, 4);
    editor.goTo(60);
    choose(menuOf("a"), "rippleTrimEnd");
    expect(main().clips["a"]?.duration).toBe("2");
    editor.goTo(30);
    choose(menuOf("a"), "rippleTrimStart");
    expect(main().clips["a"]?.duration).toBe("1");
  });

  it("deletes, also closing the gap", async () => {
    const { add, menuOf, main } = await setup();
    add("a", 0, 2);
    add("b", 2, 2);
    add("c", 4, 2);
    choose(menuOf("a"), "rippleDelete");
    expect(main().clips["b"]?.start).toBe("0");
    choose(menuOf("b"), "delete");
    expect(main().clips["c"]?.start).toBe("2");
  });

  it("has the color of clips that are only a color", async () => {
    const { add, menuOf, editor, site } = await setup();
    add("a", 0, 2);
    add("b", 2, 2);
    editor.selectAll();
    choose(menuOf("a"), "color");
    expect(site.pickColor).toHaveBeenCalledExactlyOnceWith(["a", "b"]);
  });

  it("turns clips off, and on again", async () => {
    const { add, menuOf, main, editor } = await setup();
    add("a", 0, 2);
    add("b", 2, 2);
    editor.selectAll();
    const off = menuOf("a");
    expect(find(off, "toggleEnabled").label).toBe("timeline.menu.disable");
    choose(off, "toggleEnabled");
    expect(main().clips["a"]?.hidden).toBe(true);
    expect(main().clips["b"]?.hidden).toBe(true);
    const on = menuOf("a");
    expect(find(on, "toggleEnabled").label).toBe("timeline.menu.enable");
    choose(on, "toggleEnabled");
    expect(main().clips["a"]?.hidden).toBeUndefined();
  });

  it("opens the name of one clip, and has nothing about one where several are selected", async () => {
    const { add, menuOf, editor, site } = await setup();
    site.hasCode.mockReturnValue(true);
    site.isInAssets.mockReturnValue(true);
    add("a", 0, 2);
    add("b", 2, 2);
    choose(menuOf("a"), "renameClip");
    expect(editor.getSnapshot().renaming).toBe("a");
    choose(menuOf("a"), "openCode");
    choose(menuOf("a"), "reveal");
    choose(menuOf("a"), "properties");
    expect(site.openCode).toHaveBeenCalledOnce();
    expect(site.showInAssets).toHaveBeenCalledOnce();
    expect(site.openProperties).toHaveBeenCalledOnce();
    editor.selectAll();
    const several = menuOf("a")
      .flat()
      .map(({ id }) => id);
    expect(several).not.toContain("renameClip");
    expect(several).not.toContain("openCode");
    expect(several).not.toContain("reveal");
    expect(several).toContain("toggleLink");
  });

  it("links what is selected, and takes it apart", async () => {
    const { add, menuOf, main, editor } = await setup();
    add("a", 0, 2);
    add("b", 2, 2);
    editor.selectAll();
    choose(menuOf("a"), "toggleLink");
    expect(main().clips["a"]?.link).toBeDefined();
    choose(menuOf("a"), "toggleLink");
    expect(main().clips["a"]?.link).toBeUndefined();
  });

  it("tries a sound again that could not be made", async () => {
    const { add, menuOf, site } = await setup();
    add("a", 0, 2);
    site.soundFailed.mockReturnValue(true);
    choose(menuOf("a"), "retry");
    expect(site.retrySound).toHaveBeenCalledOnce();
  });

  it("only looks at a clip of a locked track, and can unlock it", async () => {
    const { add, menuOf, run, video, main } = await setup();
    add("a", 0, 2);
    run("track.update", { track: video, changes: { locked: true } });
    const menu = menuOf("a");
    expect(ids(menu)).toEqual([["copy"], ["unlock"], ["properties"]]);
    choose(menu, "unlock");
    expect(main().tracks[video]?.locked).not.toBe(true);
  });
});

describe("the menus of what is on and between clips", () => {
  it("takes a transition away", async () => {
    const { add, site, box, row, main, editor, run, video } = await setup();
    add("a", 0, 4, { enter: { type: "fade", duration: "1" } });
    const menu = () => transitionMenu(site, box("a"), row(), "enter");
    expect(ids(menu())).toEqual([["delete"], ["properties"]]);
    run("track.update", { track: video, changes: { locked: true } });
    expect(ids(menu())).toEqual([["properties"]]);
    run("track.update", { track: video, changes: { locked: false } });
    choose(menu(), "delete");
    expect(main().clips["a"]?.enter).toBeUndefined();
    expect(editor.model).toBeDefined();
  });

  it("moves a join around its cut, and takes it away", async () => {
    const { add, site, row, main, editor, run } = await setup();
    add("a", 0, 4);
    add("b", 4, 4);
    run("join.add", { from: "a", to: "b", id: "j", type: "fade", duration: "1" });
    const menu = () => joinMenu(site, editor.model!.joins.get("j")!, row());
    choose(menu(), "align-before");
    expect(main().joins?.["j"]?.transition?.align).toBe("before");
    expect(find(menu(), "align-before").selected).toBe(true);
    choose(menu(), "delete");
    expect(main().joins?.["j"]).toBeUndefined();
  });
});

describe("the menus of places", () => {
  it("sets in, out, a marker, a section and the end where people pointed", async () => {
    const { site, editor, main } = await setup();
    expect(
      rulerMenu(site, 60)
        .flat()
        .map(({ id }) => id),
    ).not.toContain("clearMarks");
    choose(rulerMenu(site, 60), "markIn");
    choose(rulerMenu(site, 120), "markOut");
    expect(editor.getSnapshot().marks).toMatchObject({ in: 60, out: 120 });
    choose(rulerMenu(site, 90), "clearMarks");
    expect(editor.hasMarks).toBe(false);
    choose(rulerMenu(site, 90), "addMarker");
    expect(Object.values(main().markers).map(({ time }) => time)).toEqual(["3"]);
    choose(rulerMenu(site, 150), "splitSection");
    expect(editor.model?.sections.map(({ end }) => end)).toEqual([5, 10]);
    choose(rulerMenu(site, 180), "endHere");
    expect(editor.model?.duration).toBe(6);
  });

  it("does not offer to end the timeline in front of what is on it", async () => {
    const { site, add } = await setup();
    add("a", 0, 4);
    const has = (frame: number) =>
      rulerMenu(site, frame)
        .flat()
        .some(({ id }) => id === "endHere");
    expect(has(90)).toBe(false);
    expect(has(120)).toBe(true);
    // Where it ends already.
    expect(has(300)).toBe(false);
  });

  it("lets the timeline end with its last clip, or keep its length", async () => {
    const { site, add, editor } = await setup();
    add("a", 0, 4);
    expect(find(rulerMenu(site, 60), "followContent").checked).toBe(false);
    choose(rulerMenu(site, 60), "followContent");
    expect(editor.model?.duration).toBe(4);
    expect(find(rulerMenu(site, 60), "followContent").checked).toBe(true);
    choose(rulerMenu(site, 60), "followContent");
    expect([editor.followsContent, editor.model?.duration]).toEqual([false, 4]);
    // An empty one has no length to keep.
    choose(rulerMenu(site, 60), "followContent");
    editor.selectOnly("a");
    editor.deleteSelection();
    expect(ids(rulerMenu(site, 60)).flat()).not.toContain("followContent");
  });

  it("closes a gap, and puts things in there", async () => {
    const { site, add, editor, row, main } = await setup();
    add("a", 0, 2);
    add("b", 4, 2);
    const pointer = {
      x: editor.xAt(3),
      y: RULER_HEIGHT + row().top + 5,
      shift: false,
      alt: false,
      mod: false,
    };
    const gap = editor.selectGapAt(pointer);
    expect(gap).toBe(true);
    const place = { row: row(), seconds: 3, frame: 90, gap };
    expect(ids(emptyMenu(site, place))).toEqual([
      ["rippleDelete"],
      ["addScene", "addColor", "addMarker"],
    ]);
    choose(emptyMenu(site, place), "rippleDelete");
    expect(main().clips["b"]?.start).toBe("2");
    choose(emptyMenu(site, { ...place, seconds: 7, frame: 210, gap: false }), "addColor");
    expect(Object.values(main().clips).some(({ start }) => start === "7")).toBe(true);
    choose(emptyMenu(site, { ...place, seconds: 8, frame: 240, gap: false }), "addMarker");
    expect(Object.keys(main().markers)).toHaveLength(1);
  });

  it("pastes where people pointed, on the track there", async () => {
    const { site, add, editor, main, video } = await setup();
    add("a", 0, 2);
    editor.selectOnly("a");
    editor.copySelection();
    editor.addTrackBeside(video, "above");
    const above = editor.model!.rows[0]!;
    expect(above.id).not.toBe(video);
    choose(emptyMenu(site, { row: above, seconds: 5, frame: 150, gap: false }), "pasteHere");
    const pasted = Object.values(main().clips).find(({ id }) => id !== "a");
    expect(pasted).toMatchObject({ start: "5", track: above.id });
  });

  it("has a caption or a sound for a track of those, new tracks under them, and only markers on a locked one", async () => {
    const { site, row, audio, video, run, main, editor } = await setup();
    const place = { seconds: 1, frame: 30, gap: false };
    const sound = emptyMenu(site, { ...place, row: row(audio) });
    expect(ids(sound)).toEqual([["addSound", "addMarker"]]);
    choose(sound, "addSound");
    expect(Object.keys(main().clips)).toHaveLength(1);
    editor.addTrack("caption");
    const captions = editor.model!.rows.find(({ track }) => track.kind === "caption")!;
    const caption = emptyMenu(site, { ...place, row: captions });
    expect(ids(caption)).toEqual([["addCaption", "addMarker"]]);
    choose(caption, "addCaption");
    expect(site.addCaption).toHaveBeenCalledWith({ row: captions, seconds: 1 });
    const under = emptyMenu(site, { ...place, row: undefined });
    expect(ids(under)).toEqual([["addMarker"], ["track-video", "track-audio", "track-caption"]]);
    const before = Object.keys(main().tracks).length;
    for (const id of ["track-video", "track-audio", "track-caption"]) choose(under, id);
    expect(Object.keys(main().tracks)).toHaveLength(before + 3);
    run("track.update", { track: video, changes: { locked: true } });
    expect(ids(emptyMenu(site, { ...place, row: row() }))).toEqual([["addMarker"]]);
  });

  it("opens the panel for a scene on the track people pointed at", async () => {
    const { site, row } = await setup();
    choose(emptyMenu(site, { row: row(), seconds: 2, frame: 60, gap: false }), "addScene");
    expect(site.newScene).toHaveBeenCalledWith({ lane: row().top + 1, seconds: 2 });
  });
});

describe("the menus of markers, sections and tracks", () => {
  it("edits, goes to and removes a marker", async () => {
    const { site, editor, run, main } = await setup();
    run("marker.add", { id: "m", time: "3" });
    const box = () => editor.model!.markers[0]!;
    choose(markerMenu(site, box()), "goToMarker");
    expect(editor.frame).toBe(90);
    expect(ids(markerMenu(site, box()))).toEqual([["editMarker"], ["delete"]]);
    choose(markerMenu(site, box()), "editMarker");
    expect(editor.getSnapshot().editingMarker).toBe("m");
    choose(markerMenu(site, box()), "delete");
    expect(main().markers["m"]).toBeUndefined();
  });

  it("splits and merges sections where that is possible", async () => {
    const { site, editor } = await setup();
    const rename = vi.fn();
    expect(ids(sectionMenu(site, 0, rename))).toEqual([["renameSection"]]);
    editor.goTo(90);
    choose(sectionMenu(site, 0, rename), "splitSection");
    expect(editor.model?.sections).toHaveLength(2);
    choose(sectionMenu(site, 1, rename), "renameSection");
    expect(rename).toHaveBeenCalledOnce();
    choose(sectionMenu(site, 1, rename), "mergeSection");
    expect(editor.model?.sections).toHaveLength(1);
  });

  it("has the switches of a track, its place and new ones next to it", async () => {
    const { site, row, video, audio, main, editor } = await setup();
    const own = { rename: vi.fn(), remove: vi.fn() };
    const menu = (id = video) => trackMenu(site, row(id), own);
    expect(ids(menu())).toEqual([
      ["rename"],
      ["lock", "hide"],
      ["addAbove", "addBelow"],
      ["remove"],
    ]);
    expect(ids(menu(audio))[1]).toEqual(["lock", "mute", "solo"]);
    choose(menu(), "rename");
    choose(menu(), "remove");
    expect(own.rename).toHaveBeenCalledOnce();
    expect(own.remove).toHaveBeenCalledOnce();
    choose(menu(), "hide");
    expect(main().tracks[video]).toMatchObject({ hidden: true });
    expect(find(menu(), "hide").checked).toBe(true);
    choose(menu(audio), "mute");
    choose(menu(audio), "solo");
    expect(main().tracks[audio]).toMatchObject({ muted: true, solo: true });
    choose(menu(), "addAbove");
    const above = () => editor.model!.rows.map(({ id }) => id);
    expect(above().indexOf(video)).toBe(1);
    choose(menu(), "addBelow");
    expect(above().indexOf(video)).toBe(1);
    expect(above()).toHaveLength(4);
    choose(menu(), "up");
    expect(above().indexOf(video)).toBe(0);
    choose(menu(), "down");
    expect(above().indexOf(video)).toBe(1);
    choose(menu(), "lock");
    expect(main().tracks[video]?.locked).toBe(true);
    expect(ids(menu()).flat()).not.toContain("remove");
  });
});
