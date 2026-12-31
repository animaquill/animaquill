import {
  ProjectStore,
  buildRenderPlan,
  type ProjectState,
  type RenderPlan,
  type SceneSource,
} from "@animaquill/core";
import type { LocalFolder } from "@animaquill/host";
import { MemoryDisk, memoryFolders } from "@animaquill/host/memory";
import { hashFile } from "@animaquill/media";
import { sceneKey, StillFailed, type LookSpec, type SceneStatus } from "@animaquill/render";
import { createProject } from "@animaquill/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FolderAssets } from "../folder/assets.ts";
import {
  CLIP_PICTURE_TIMING,
  ClipPictures,
  type ClipPicturesOptions,
  PICTURE_HEIGHT,
  pictureCount,
  sheetOf,
} from "./clip-pictures.ts";

const realTimeout = globalThis.setTimeout;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const settle = () => new Promise((resolve) => realTimeout(resolve, 10));

async function wait(ms: number = CLIP_PICTURE_TIMING.settleMs): Promise<void> {
  vi.advanceTimersByTime(ms);
  await settle();
}

/** For what takes as long as the computer takes, such as working out a hash. */
async function waitUntil(isSo: () => boolean): Promise<void> {
  for (let round = 0; round < 300 && !isSo(); round++) await wait();
}

/** The clips whose pictures the browser keeps, by their names there. */
const keptOf = (files: Map<string, Blob>) =>
  [...files.keys()].filter((key) => key.startsWith("scene-strip-1:")).toSorted();

function runOn(store: ProjectStore, type: string, params: object): void {
  const result = store.execute({ type, params });
  if (!result.ok) throw new Error(`${result.error.code} ${JSON.stringify(result.error.params)}`);
}

const videoTrackOf = (store: ProjectStore) =>
  Object.values(store.getState().timelines["main"]!.tracks).find(({ kind }) => kind === "video")!
    .id;

/** More clips of the first scene, each of another part of it, after all others. */
function addPieces(store: ProjectStore, count: number): readonly string[] {
  return Array.from({ length: count }, (_, index) => {
    runOn(store, "clip.add", {
      timeline: "main",
      track: videoTrackOf(store),
      id: `p${index}`,
      start: String(100 + index),
      duration: "1",
      offset: String(index),
      source: { kind: "scene", scene: "s0" },
    });
    return `p${index}`;
  });
}

function projectWithScenes(count = 2): ProjectStore {
  const store = ProjectStore.create(createProject({ name: "缩略图" }));
  const run = (type: string, params: object) => runOn(store, type, params);
  const track = videoTrackOf(store);
  for (let index = 0; index < count; index++) {
    run("scene.add", {
      id: `s${index}`,
      manifest: { name: `场景 ${index}`, entry: "index.html", runtime: 1 },
      files: { "index.html": `<h1>${index}</h1>` },
    });
    run("clip.add", {
      timeline: "main",
      track,
      id: `c${index}`,
      start: String(index * 4),
      duration: "4",
      source: { kind: "scene", scene: `s${index}` },
    });
  }
  return store;
}

/** Two scenes, of which the first one is drawn with an image and the second one without. */
function projectWithLogo(): ProjectStore {
  const store = projectWithScenes(2);
  const asset = { kind: "image", path: "assets/logo.png", hash: LOGO };
  runOn(store, "asset.add", { id: "logo", asset });
  const text = `<script>aq.asset("logo")</script>`;
  runOn(store, "file.write", { path: "scenes/s0/index.html", text });
  return store;
}
const LOGO = "sha256-logo";

/** The same, with a clip of that image by itself. */
function projectWithImage(): ProjectStore {
  const store = projectWithLogo();
  runOn(store, "clip.add", {
    timeline: "main",
    track: videoTrackOf(store),
    id: "still",
    start: "20",
    duration: "4",
    source: { kind: "image", media: { asset: "logo" } },
  });
  return store;
}

/** One scene, with a font of the project. */
function projectWithFont(): ProjectStore {
  const store = projectWithScenes(1);
  const font = { family: "Brand", weight: [400, 400], style: "normal" };
  const asset = { kind: "font", path: "assets/brand.woff2", hash: FONT, font };
  runOn(store, "asset.add", { id: "brand", asset });
  const text = `<style>body { font-family: "Brand" }</style>`;
  runOn(store, "file.write", { path: "scenes/s0/index.html", text });
  return store;
}
const FONT = "sha256-font";

/** A file on the disk, which nobody who has it can read any more once it is written again. */
function fileOnDisk() {
  const file = new Blob(["on the disk"]);
  let isWrittenAgain = false;
  const slice = file.slice.bind(file);
  file.slice = (...range) => {
    const piece = slice(...range);
    if (isWrittenAgain)
      piece.arrayBuffer = () => Promise.reject(new DOMException("It changed", "NotReadableError"));
    return piece;
  };
  return { file, writeAgain: () => void (isWrittenAgain = true) };
}

const clipOf = (store: ProjectStore, id: string) => store.getState().timelines["main"]!.clips[id]!;

const pictureOf = (name: string) =>
  ({ name, width: 344, height: PICTURE_HEIGHT, close: vi.fn() }) as unknown as ImageBitmap;

type Files = Parameters<ClipPicturesOptions["compositor"]>[2];

function setup(
  store: ProjectStore,
  files = new Map<string, Blob>(),
  mediaOf?: ClipPicturesOptions["media"],
) {
  const listeners = new Set<() => void>();
  const session = {
    store: store as ProjectStore | undefined,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const state = {
    busy: false,
    fail: new Set<string>(),
    /** The graphics card goes away each time. */
    lose: new Set<string>(),
    /** The browser holds WebGL back after a loss, which looks the same from here. */
    held: new Set<string>(),
    losses: 0,
    hang: new Set<string>(),
    noOrigin: false,
    /** By `sceneKey`: what does not run without people asking for it. */
    waits: [] as readonly string[],
    preview: new Map<string, SceneStatus>() as ReadonlyMap<string, SceneStatus>,
    /** The preview has yet to show its first picture. */
    comingUp: false,
    /** What happens while a picture gets made, with where its compositor has files from. */
    during: undefined as ((files: Files) => void | Promise<void>) | undefined,
    /** What happens while something kept, or the file of an asset, is read. */
    reading: undefined as ((key: string) => void | Promise<void>) | undefined,
    /** What tells the pictures that are drawn now from others of the same clip. */
    drawn: "",
  };
  const starting: string[] = [];
  const plans: RenderPlan[] = [];
  const looks: LookSpec[] = [];
  const disposed = vi.fn();
  /** What was read, and in which state of the project, where that was said. */
  const reads: { readonly key: string; readonly of: ProjectState | undefined }[] = [];
  const states: ProjectState[] = [];
  const decoded: ImageBitmap[] = [];
  const pictures = new ClipPictures({
    session,
    timeline: () => "main",
    media:
      mediaOf ??
      ((_, of) => ({
        get: async (key) => {
          reads.push({ key, of });
          await state.reading?.(key);
          return files.get(key);
        },
        put: async (key, data) => void files.set(key, data as Blob),
      })),
    compositor: (of, plan, given, hung) => {
      if (state.noOrigin) return undefined;
      plans.push(plan);
      states.push(of);
      return {
        async look(spec) {
          looks.push(spec);
          await state.during?.(given);
          const at = spec.cells[0]?.seconds ?? 0;
          const layer = plan.layers.find(({ start, end }) => start <= at && at < end);
          if (layer && state.fail.has(layer.id)) throw new Error("broken");
          if (layer && state.lose.has(layer.id)) state.losses += 1;
          if (layer && (state.lose.has(layer.id) || state.held.has(layer.id)))
            throw new StillFailed({ reason: "graphics-lost" });
          if (layer && state.hang.has(layer.id)) {
            hung();
            throw new StillFailed({
              reason: "scene",
              layer: layer.id,
              status: { state: "stopped", reason: "no-origin" },
            });
          }
          return { image: new Blob([`picture ${layer?.id}${state.drawn}`]), texts: [] } as never;
        },
        dispose: disposed,
      };
    },
    isBusy: () => state.busy,
    isComingUp: () => state.comingUp,
    scenes: () => state.preview,
    runsByItself: ({ scene, revision }) => !state.waits.includes(sceneKey(scene, revision)),
    starting: (scene) => starting.push(scene),
    shrink: async () => pictureOf("image"),
    decode: async (file) => {
      const picture = pictureOf(await file.text());
      decoded.push(picture);
      return picture;
    },
    losses: () => state.losses,
  });
  const goTo = (other: ProjectStore | undefined) => {
    session.store = other;
    for (const listener of listeners) listener();
  };
  return {
    pictures,
    state,
    starting,
    plans,
    looks,
    files,
    session,
    listeners,
    disposed,
    reads,
    states,
    decoded,
    goTo,
  };
}

describe("how many moments show", () => {
  it.each([
    [0.5, 1],
    [2.5, 1],
    [4, 2],
    [10, 4],
    [600, 8],
  ])("%s seconds have %d", (seconds, count) => {
    expect(pictureCount(seconds)).toBe(count);
  });
});

describe("the sheet of a clip", () => {
  it("has it by itself, small, without what is done to it", () => {
    const store = projectWithScenes(2);
    runOn(store, "clip.update", {
      timeline: "main",
      clip: "c1",
      changes: { offset: "2" },
    });
    runOn(store, "clip.setTransition", {
      timeline: "main",
      clip: "c1",
      enter: { type: "fade", duration: "1" },
    });
    const plan = buildRenderPlan(store.getState(), "main")!;
    expect(plan.layers[1]?.enter).toBeDefined();
    const sheet = sheetOf(plan, plan.layers[1]!);
    expect(sheet.plan.height).toBe(PICTURE_HEIGHT);
    // Nothing next to it: what runs on one origin hangs together.
    expect(sheet.plan.layers).toHaveLength(1);
    expect(sheet.plan.layers[0]).toMatchObject({ id: "c1", start: 0, end: 4, offset: 2 });
    expect(sheet.plan.layers[0]?.enter).toBeUndefined();
    expect(sheet.moments).toEqual([1, 3]);
  });
});

describe("the pictures of scenes", () => {
  it("come once people leave the project alone, each in a compositor of its own", async () => {
    const store = projectWithScenes(2);
    const { pictures, plans, looks, disposed } = setup(store);
    const heard = vi.fn();
    pictures.subscribe(heard);
    expect(pictures.stripOf(clipOf(store, "c0"))).toBeUndefined();
    expect(pictures.stripOf(clipOf(store, "c1"))).toBeUndefined();
    await wait(CLIP_PICTURE_TIMING.settleMs - 100);
    expect(plans).toHaveLength(0);
    await wait(100);
    expect(plans.map(({ layers }) => layers.length)).toEqual([1, 1]);
    expect(looks).toHaveLength(2);
    expect(looks[0]).toMatchObject({ columns: 2, texts: false });
    expect(disposed).toHaveBeenCalledTimes(2);
    expect(heard).toHaveBeenCalled();
    expect(pictures.stripOf(clipOf(store, "c0"))).toMatchObject({ count: 2, duration: 4, from: 0 });
  });

  it("show a scene by itself too, on the timeline or not, and another one for other code", async () => {
    const store = projectWithScenes(1);
    runOn(store, "clip.remove", { timeline: "main", clips: ["c0"] });
    const { pictures, plans, looks, files } = setup(store);
    const ask = () => pictures.stripOfScene("s0");
    expect(ask()).toBeUndefined();
    expect(pictures.stripOfScene("gone")).toBeUndefined();
    await wait();
    expect(looks).toHaveLength(1);
    expect(plans[0]?.layers).toMatchObject([{ source: { kind: "scene", scene: "s0" } }]);
    const before = ask();
    expect(before).toMatchObject({ count: 2, duration: 5, from: 0 });
    // Something else of the project says nothing about it.
    runOn(store, "track.add", { timeline: "main", kind: "video" });
    ask();
    await wait();
    expect(looks).toHaveLength(1);
    runOn(store, "file.write", { path: "scenes/s0/index.html", text: "<h1>new</h1>" });
    expect(ask()).toBe(before);
    await wait();
    expect(looks).toHaveLength(2);
    expect(ask()).not.toBe(before);
    // The next opening has it without running the scene.
    const later = setup(store, files);
    later.pictures.stripOfScene("s0");
    await wait();
    expect(later.looks).toHaveLength(0);
    expect(later.pictures.stripOfScene("s0")).toBeDefined();
  });

  it("stay until the ones of a change are there, and only what changed is made again", async () => {
    const store = projectWithScenes(2);
    const { pictures, looks } = setup(store);
    const ask = () => ["c0", "c1"].map((id) => pictures.stripOf(clipOf(store, id)));
    ask();
    await wait();
    const [before] = ask();
    looks.length = 0;
    store.execute({
      type: "file.write",
      params: { path: "scenes/s0/index.html", text: "<h1>new</h1>" },
    });
    expect(ask()[0]).toBe(before);
    await wait();
    expect(looks).toHaveLength(1);
    expect(ask()[0]).not.toBe(before);
    looks.length = 0;
    // Where a clip is does not change what it shows.
    store.execute({
      type: "clip.update",
      params: { timeline: "main", clip: "c1", changes: { start: "5" } },
    });
    ask();
    await wait();
    expect(looks).toHaveLength(0);
  });

  it("are left out where the preview had to stop the scene, until it runs again", async () => {
    const store = projectWithScenes(2);
    const pieces = addPieces(store, 2);
    const { pictures, state, looks } = setup(store);
    const all = ["c0", "c1", ...pieces];
    const hear = async (preview: Record<string, SceneStatus>) => {
      state.preview = new Map(Object.entries(preview));
      pictures.giveWay();
      await wait();
    };
    state.preview = new Map([["c0", { state: "stopped", reason: "silent" }]]);
    for (const id of all) pictures.stripOf(clipOf(store, id));
    await wait();
    // Not the other pieces of that scene either, which would do the same.
    expect(looks).toHaveLength(1);
    expect(pictures.stripOf(clipOf(store, "c1"))).toBeDefined();
    // That the playhead went elsewhere says nothing new about it.
    await hear({});
    expect(looks).toHaveLength(1);
    await hear({ c0: { state: "opening" } });
    expect(looks).toHaveLength(1);
    await hear({});
    expect(looks).toHaveLength(4);
    expect(all.every((id) => pictures.stripOf(clipOf(store, id)))).toBe(true);
  });

  it("wait for a scene that the preview is starting, which finds out whether it hangs", async () => {
    const store = projectWithScenes(1);
    const { pictures, state, looks } = setup(store);
    state.preview = new Map([["c0", { state: "opening" }]]);
    pictures.stripOf(clipOf(store, "c0"));
    await wait();
    expect(looks).toHaveLength(0);
    state.preview = new Map();
    pictures.giveWay();
    await wait();
    expect(looks).toHaveLength(1);
  });

  it("wait for the preview to come up, and come once it is there", async () => {
    const store = projectWithScenes(2);
    const { pictures, state, looks, plans } = setup(store);
    state.comingUp = true;
    const ask = () => ["c0", "c1"].map((id) => pictures.stripOf(clipOf(store, id)));
    ask();
    for (let round = 0; round < 3; round++) await wait();
    pictures.giveWay();
    await wait();
    expect(plans).toHaveLength(0);
    state.comingUp = false;
    pictures.giveWay();
    await wait();
    expect(looks).toHaveLength(2);
    expect(ask().every(Boolean)).toBe(true);
  });

  it("show what this browser kept while the preview comes up, and render only the rest", async () => {
    const store = projectWithScenes(2);
    const first = setup(store);
    first.pictures.stripOf(clipOf(store, "c0"));
    await wait();
    const { pictures, state, looks } = setup(store, first.files);
    state.comingUp = true;
    const ask = () => ["c0", "c1"].map((id) => pictures.stripOf(clipOf(store, id)) !== undefined);
    ask();
    await wait();
    expect(ask()).toEqual([true, false]);
    expect(looks).toHaveLength(0);
    state.comingUp = false;
    pictures.giveWay();
    await wait();
    expect(looks).toHaveLength(1);
    expect(ask()).toEqual([true, true]);
  });

  it("still make what was asked for last first after waiting for the preview", async () => {
    const store = projectWithScenes(3);
    const order = async (waits: boolean) => {
      const { pictures, state, plans } = setup(store);
      state.comingUp = waits;
      for (const id of ["c0", "c1", "c2"]) pictures.stripOf(clipOf(store, id));
      await wait();
      if (waits) {
        expect(plans).toHaveLength(0);
        state.comingUp = false;
        pictures.giveWay();
        await wait();
      }
      return plans.map(({ layers }) => layers[0]?.id);
    };
    const without = await order(false);
    expect(without).toEqual(["c2", "c1", "c0"]);
    expect(await order(true)).toEqual(without);
  });

  it("keep those in line that were about to be made when the preview started over", async () => {
    const store = projectWithScenes(2);
    const { pictures, state, looks } = setup(store);
    state.during = () => {
      state.comingUp = true;
    };
    const ask = () => ["c0", "c1"].map((id) => pictures.stripOf(clipOf(store, id)));
    ask();
    await wait();
    await wait();
    expect(looks).toHaveLength(1);
    state.during = undefined;
    state.comingUp = false;
    pictures.giveWay();
    await wait();
    expect(looks).toHaveLength(2);
    expect(ask().every(Boolean)).toBe(true);
  });

  it("wait for the preview on the cards of scenes too", async () => {
    const store = projectWithScenes(1);
    runOn(store, "clip.remove", { timeline: "main", clips: ["c0"] });
    const { pictures, state, looks } = setup(store);
    state.comingUp = true;
    pictures.stripOfScene("s0");
    await wait();
    expect(looks).toHaveLength(0);
    state.comingUp = false;
    pictures.giveWay();
    await wait();
    expect(looks).toHaveLength(1);
    expect(pictures.stripOfScene("s0")).toBeDefined();
  });

  it("are all that waits for the preview: images show at once", async () => {
    const store = projectWithScenes(0);
    const hash = `sha256-${"a".repeat(64)}`;
    const info = { width: 16, height: 9 };
    runOn(store, "asset.add", {
      id: "photo",
      asset: { kind: "image", path: "assets/photo", hash, info },
    });
    runOn(store, "clip.add", {
      timeline: "main",
      track: videoTrackOf(store),
      id: "i",
      start: "0",
      duration: "4",
      source: { kind: "image", media: { asset: "photo" } },
    });
    const { pictures, state } = setup(store, new Map([[hash, new Blob(["pixels"])]]));
    state.comingUp = true;
    pictures.stripOf(clipOf(store, "i"));
    await settle();
    expect(pictures.stripOf(clipOf(store, "i"))).toBeDefined();
  });

  it("leave out a scene that only runs once people ask for it, and say which one runs", async () => {
    const store = projectWithScenes();
    const { pictures, looks, starting, state } = setup(store);
    const revision = (id: string) =>
      buildRenderPlan(store.getState(), "main")!.layers.flatMap(({ source }) =>
        source.kind === "scene" && source.scene === id ? [`${id}@${source.revision}`] : [],
      );
    state.waits = revision("s0");
    for (const id of ["c0", "c1"]) pictures.stripOf(clipOf(store, id));
    await wait();
    expect(looks).toHaveLength(1);
    expect(starting).toEqual(revision("s1"));

    // People ran it again.
    state.waits = [];
    pictures.giveWay();
    await wait();
    expect(starting).toEqual([...revision("s1"), ...revision("s0")]);
    expect(pictures.stripOf(clipOf(store, "c0"))).toBeDefined();
  });

  it("look once at a broken scene, however many pieces it is cut into", async () => {
    const store = projectWithScenes(2);
    const pieces = addPieces(store, 10);
    const { pictures, state, looks } = setup(store);
    for (const id of ["c0", ...pieces]) state.fail.add(id);
    const ask = () => ["c0", "c1", ...pieces].map((id) => pictures.stripOf(clipOf(store, id)));
    ask();
    for (let round = 0; round < 4; round++) await wait();
    // Once at the broken one and once at the other.
    expect(looks).toHaveLength(2);
    expect(ask().filter(Boolean)).toHaveLength(1);
    // Its files are other ones now: it gets another chance.
    state.fail.clear();
    runOn(store, "file.write", { path: "scenes/s0/index.html", text: "<h1>fixed</h1>" });
    ask();
    for (let round = 0; round < 4; round++) await wait();
    expect(ask().filter(Boolean)).toHaveLength(12);
  });

  it("come the next time it shows, where the graphics card went away, and not by themselves", async () => {
    const store = projectWithScenes(2);
    const { pictures, state, looks } = setup(store);
    state.lose.add("c0");
    const ask = () => ["c0", "c1"].map((id) => pictures.stripOf(clipOf(store, id)) !== undefined);
    ask();
    for (let round = 0; round < 5; round++) await wait();
    // Nothing tries again right away, time after time.
    expect(looks).toHaveLength(2);
    state.lose.clear();
    expect(ask()).toEqual([false, true]);
    await wait();
    expect(looks).toHaveLength(3);
    expect(ask()).toEqual([true, true]);
  });

  it("end for a scene that takes the graphics card down each time, until another project", async () => {
    const store = projectWithScenes(1);
    const { pictures, state, looks, session, listeners } = setup(store);
    state.lose.add("c0");
    const ask = async (rounds: number) => {
      for (let round = 0; round < rounds; round++) {
        pictures.stripOf(clipOf(store, "c0"));
        await wait();
      }
    };
    await ask(5);
    expect(looks).toHaveLength(2);
    session.store = undefined;
    for (const listener of listeners) listener();
    session.store = store;
    for (const listener of listeners) listener();
    await ask(5);
    expect(looks).toHaveLength(4);
  });

  it("start counting over once a picture of the scene came out", async () => {
    const store = projectWithScenes(1);
    const { pictures, state, looks } = setup(store);
    // Two clips that show other parts of it, and each time it comes out the second time.
    for (const id of addPieces(store, 2)) {
      state.lose.add(id);
      pictures.stripOf(clipOf(store, id));
      await wait();
      state.lose.clear();
      expect(pictures.stripOf(clipOf(store, id))).toBeUndefined();
      await wait();
      expect(pictures.stripOf(clipOf(store, id))).toBeDefined();
    }
    expect(looks).toHaveLength(4);
  });

  it("are not given up on while the browser holds WebGL back, however often they are asked for", async () => {
    const store = projectWithScenes(1);
    const { pictures, state, looks } = setup(store);
    // It went before that, because of something else.
    state.losses = 2;
    state.held.add("c0");
    for (let round = 0; round < 5; round++) {
      expect(pictures.stripOf(clipOf(store, "c0"))).toBeUndefined();
      await wait();
    }
    expect(looks).toHaveLength(5);
    state.held.clear();
    pictures.stripOf(clipOf(store, "c0"));
    await wait();
    expect(pictures.stripOf(clipOf(store, "c0"))).toBeDefined();
  });

  it("stop for good once a scene hung, but for what this browser kept", async () => {
    const store = projectWithScenes(3);
    const first = setup(store);
    first.pictures.stripOf(clipOf(store, "c0"));
    await wait();
    const { pictures, state, looks, session, listeners } = setup(store, first.files);
    state.hang.add("c2");
    const ask = () => ["c0", "c1", "c2"].map((id) => pictures.stripOf(clipOf(store, id)));
    ask();
    for (let round = 0; round < 3; round++) await wait();
    expect(looks).toHaveLength(1);
    expect(ask().map((strip) => strip !== undefined)).toEqual([true, false, false]);
    // Neither a change nor another project brings it back: it is about the page.
    state.hang.clear();
    runOn(store, "file.write", { path: "scenes/s2/index.html", text: "<h1>fixed</h1>" });
    ask();
    await wait();
    session.store = projectWithScenes(1);
    for (const listener of listeners) listener();
    pictures.stripOf(clipOf(session.store, "c0"));
    await wait();
    expect(looks).toHaveLength(1);
  });

  it("are not rendered where no place is left for scenes", async () => {
    const store = projectWithScenes(2);
    const { pictures, state, looks } = setup(store);
    state.noOrigin = true;
    pictures.stripOf(clipOf(store, "c0"));
    pictures.stripOf(clipOf(store, "c1"));
    await wait();
    await wait();
    expect(looks).toHaveLength(0);
    expect(console.warn).not.toHaveBeenCalled();
  });

  it("still come where the project changed while they waited", async () => {
    const store = projectWithScenes(1);
    const { pictures, looks } = setup(store);
    pictures.stripOf(clipOf(store, "c0"));
    await wait(100);
    store.execute({
      type: "clip.update",
      params: { timeline: "main", clip: "c0", changes: { start: "1" } },
    });
    pictures.stripOf(clipOf(store, "c0"));
    await wait(CLIP_PICTURE_TIMING.settleMs - 50);
    expect(looks).toHaveLength(0);
    await wait(50);
    expect(looks).toHaveLength(1);
  });

  it("wait for people to stop scrolling to others", async () => {
    const store = projectWithScenes(2);
    const { pictures, looks } = setup(store);
    pictures.stripOf(clipOf(store, "c0"));
    await wait(CLIP_PICTURE_TIMING.settleMs - 50);
    pictures.stripOf(clipOf(store, "c1"));
    await wait(100);
    expect(looks).toHaveLength(0);
    await wait(CLIP_PICTURE_TIMING.settleMs);
    expect(looks).toHaveLength(2);
  });

  it("come from what this browser kept, without rendering", async () => {
    const store = projectWithScenes(1);
    const first = setup(store);
    first.pictures.stripOf(clipOf(store, "c0"));
    await wait();
    const second = setup(store, first.files);
    second.pictures.stripOf(clipOf(store, "c0"));
    await wait();
    expect(second.looks).toHaveLength(0);
    expect(second.pictures.stripOf(clipOf(store, "c0"))).toMatchObject({ count: 2 });
  });

  it("wait while people need the computer, and come after", async () => {
    const store = projectWithScenes(1);
    const { pictures, state, looks } = setup(store);
    state.busy = true;
    pictures.stripOf(clipOf(store, "c0"));
    await wait();
    await wait();
    expect(looks).toHaveLength(0);
    state.busy = false;
    pictures.giveWay();
    await wait();
    expect(looks).toHaveLength(1);
  });

  it("are not tried again where one is broken, and the others still come", async () => {
    const store = projectWithScenes(3);
    const { pictures, state, looks } = setup(store);
    state.fail.add("c1");
    const ask = () => ["c0", "c1", "c2"].map((id) => pictures.stripOf(clipOf(store, id)));
    ask();
    await wait();
    await wait();
    await wait();
    expect(ask().map((strip) => strip !== undefined)).toEqual([true, false, true]);
    looks.length = 0;
    ask();
    await wait();
    expect(looks).toHaveLength(0);
  });

  it("come for an image as well once its file is there", async () => {
    const store = projectWithScenes(0);
    const hash = `sha256-${"A".repeat(43)}=`;
    const info = { width: 64, height: 48 };
    runOn(store, "asset.add", {
      id: "photo",
      asset: { kind: "image", path: "assets/photo", hash, info },
    });
    const track = videoTrackOf(store);
    const source = { kind: "image", media: { asset: "photo" } };
    const place = { start: "0", duration: "4" };
    runOn(store, "clip.add", { timeline: "main", track, id: "still", ...place, source });
    const { pictures, files } = setup(store);
    const ask = () => pictures.stripOf(clipOf(store, "still"));
    pictures.subscribe(ask);
    ask();
    await settle();
    expect(ask()).toBeUndefined();
    files.set(hash, new Blob(["photo"]));
    pictures.fileCame("sha256-other");
    await settle();
    expect(ask()).toBeUndefined();
    pictures.fileCame(hash);
    await settle();
    expect(ask()).toBeDefined();
  });

  it("are tried again once a file that the scene goes without is there", async () => {
    const store = projectWithScenes(2);
    const asset = { kind: "image", path: "assets/logo.png", hash: "sha256-logo" };
    runOn(store, "asset.add", { id: "logo", asset });
    runOn(store, "file.write", {
      path: "scenes/s0/index.html",
      text: `<script>aq.asset("logo")</script>`,
    });
    const { pictures, state, looks } = setup(store);
    for (const id of ["c0", "c1"]) state.fail.add(id);
    const ask = () => ["c0", "c1"].map((id) => pictures.stripOf(clipOf(store, id)));
    ask();
    await wait();
    await wait();
    expect(looks).toHaveLength(2);
    const heard = vi.fn(ask);
    pictures.subscribe(heard);
    state.fail.clear();
    pictures.fileCame("sha256-other");
    await wait();
    expect(heard).not.toHaveBeenCalled();
    // The other scene has nothing of it, and stays as it is.
    pictures.fileCame("sha256-logo");
    await wait();
    expect(ask().map((strip) => strip !== undefined)).toEqual([true, false]);
    expect(looks).toHaveLength(3);
  });

  describe("without a file that the scene is drawn with", () => {
    it("show and are not kept, and are made again once it is there", async () => {
      const store = projectWithLogo();
      const { pictures, state, plans, files } = setup(store);
      const ask = () => ["c0", "c1"].map((id) => pictures.stripOf(clipOf(store, id))?.image);
      pictures.subscribe(ask);
      state.drawn = " without";
      ask();
      await wait();
      expect(ask()).toMatchObject([{ name: "picture c0 without" }, { name: "picture c1 without" }]);
      expect(keptOf(files)).toEqual(["scene-strip-1:c1"]);
      const [before, other] = ask();

      state.drawn = " with";
      plans.length = 0;
      files.set(LOGO, new Blob(["logo"]));
      pictures.fileCame("sha256-other");
      await wait();
      expect(plans).toHaveLength(0);
      // Until there is another one it shows, also while that is drawn.
      state.during = () => expect(ask()).toEqual([before, other]);
      pictures.fileCame(LOGO);
      expect(ask()).toEqual([before, other]);
      expect(before?.close).not.toHaveBeenCalled();
      await wait();
      expect(plans.map(({ layers }) => layers[0]?.id)).toEqual(["c0"]);
      expect(ask()).toMatchObject([{ name: "picture c0 with" }, { name: "picture c1 without" }]);
      expect(before?.close).toHaveBeenCalled();
      expect(keptOf(files)).toEqual(["scene-strip-1:c0", "scene-strip-1:c1"]);

      const later = setup(store, files);
      for (const id of ["c0", "c1"]) later.pictures.stripOf(clipOf(store, id));
      await wait();
      expect(later.looks).toHaveLength(0);
      expect(later.pictures.stripOf(clipOf(store, "c0"))?.image).toMatchObject({
        name: "picture c0 with",
      });
    });

    it("are made once while it does not come, and once more by the next opening", async () => {
      const store = projectWithLogo();
      const { pictures, looks, files } = setup(store);
      const ask = () => pictures.stripOf(clipOf(store, "c0"));
      pictures.subscribe(ask);
      ask();
      for (let round = 0; round < 3; round++) await wait();
      // Something else of the project says nothing about it.
      runOn(store, "track.add", { timeline: "main", kind: "video" });
      ask();
      for (let round = 0; round < 3; round++) await wait();
      expect(ask()).toBeDefined();
      expect(looks).toHaveLength(1);
      const later = setup(store, files);
      later.pictures.stripOf(clipOf(store, "c0"));
      for (let round = 0; round < 3; round++) await wait();
      expect(later.looks).toHaveLength(1);
    });

    it("are made again for one that comes while they are drawn", async () => {
      const store = projectWithLogo();
      const { pictures, state, looks, files } = setup(store);
      const ask = () => pictures.stripOf(clipOf(store, "c0"));
      pictures.subscribe(ask);
      state.during = () => {
        state.during = undefined;
        files.set(LOGO, new Blob(["logo"]));
        pictures.fileCame(LOGO);
      };
      ask();
      await wait();
      expect(ask()).toBeUndefined();
      await wait();
      expect(ask()).toBeDefined();
      expect(looks).toHaveLength(2);
      expect(keptOf(files)).toEqual(["scene-strip-1:c0"]);
    });

    it("are not made again where one that they have comes once more", async () => {
      const store = projectWithLogo();
      const { pictures, looks, files } = setup(store);
      const ask = () => pictures.stripOf(clipOf(store, "c0"));
      pictures.subscribe(ask);
      ask();
      await wait();
      files.set(LOGO, new Blob(["logo"]));
      pictures.fileCame(LOGO);
      await wait();
      expect(looks).toHaveLength(2);
      const drawn = ask()?.image;
      pictures.fileCame(LOGO);
      for (let round = 0; round < 3; round++) await wait();
      expect(looks).toHaveLength(2);
      // Nor read again from what this browser kept.
      expect(ask()?.image).toBe(drawn);
      expect(drawn?.close).not.toHaveBeenCalled();
    });

    it("go for the one this browser kept with it, which shows as soon as they are closed", async () => {
      const store = projectWithLogo();
      runOn(store, "clip.add", {
        timeline: "main",
        track: videoTrackOf(store),
        id: "same",
        start: "10",
        duration: "4",
        source: { kind: "scene", scene: "s0" },
      });
      const first = setup(store);
      first.files.set(LOGO, new Blob(["logo"]));
      first.state.drawn = " with";
      first.pictures.stripOf(clipOf(store, "c0"));
      await wait();
      expect(keptOf(first.files)).toEqual(["scene-strip-1:c0"]);

      first.files.delete(LOGO);
      const { pictures, state, looks, files } = setup(store, first.files);
      // Nothing is kept for this one, which shows the same.
      pictures.stripOf(clipOf(store, "same"));
      await wait();
      let ids = ["same", "c0"];
      let held: (ImageBitmap | undefined)[] = [];
      const look = () => {
        held = ids.map((id) => pictures.stripOf(clipOf(store, id))?.image);
      };
      pictures.subscribe(look);
      look();
      await wait();
      const [before] = held;
      expect(held).toEqual([before, before]);
      expect(before).toMatchObject({ name: "picture same" });
      expect(looks).toHaveLength(1);

      // The other scene is looked at after them, which takes a moment.
      ids = ["c1", "same", "c0"];
      const whileReading: boolean[] = [];
      state.reading = (key) => {
        if (key !== "scene-strip-1:c1") return;
        whileReading.push(vi.mocked(before!.close).mock.calls.length > 0, held.includes(before));
      };
      files.set(LOGO, new Blob(["logo"]));
      pictures.fileCame(LOGO);
      await wait();
      expect(whileReading).toEqual([true, false]);
      expect(before?.close).toHaveBeenCalledTimes(1);
      expect(held.slice(1)).toMatchObject([
        { name: "picture c0 with" },
        { name: "picture c0 with" },
      ]);
      // Only the other scene was drawn, and nothing more is where the file comes once more.
      expect(looks).toHaveLength(2);
      pictures.fileCame(LOGO);
      for (let round = 0; round < 3; round++) await wait();
      expect(looks).toHaveLength(2);
    });

    it("are made once for one that came while another clip was drawn before them", async () => {
      const store = projectWithLogo();
      const { pictures, state, plans, files } = setup(store);
      const ask = () => ["c0", "c1"].map((id) => pictures.stripOf(clipOf(store, id)));
      pictures.subscribe(ask);
      state.during = () => {
        state.during = undefined;
        files.set(LOGO, new Blob(["logo"]));
        pictures.fileCame(LOGO);
      };
      ask();
      for (let round = 0; round < 3; round++) await wait();
      expect(ask().every(Boolean)).toBe(true);
      expect(plans.map(({ layers }) => layers[0]?.id)).toEqual(["c1", "c0"]);
    });

    it.each([
      ["an image", projectWithLogo, LOGO],
      ["a font", projectWithFont, FONT],
    ])("are made once where %s can never be read", async (_, project, hash) => {
      const store = project();
      const { pictures, looks, files } = setup(store);
      const file = fileOnDisk();
      file.writeAgain();
      files.set(hash, file.file);
      const ask = () => pictures.stripOf(clipOf(store, "c0"));
      pictures.subscribe(ask);
      ask();
      for (let round = 0; round < 4; round++) await wait();
      expect(looks).toHaveLength(1);
      expect(ask()).toBeDefined();
      expect(keptOf(files)).toEqual([]);
    });

    it("are kept where the editor has the font", async () => {
      const store = projectWithScenes(1);
      const text = `<style>body { font-family: "Noto Serif SC" }</style>`;
      runOn(store, "file.write", { path: "scenes/s0/index.html", text });
      expect(buildRenderPlan(store.getState(), "main")?.layers[0]?.source).toMatchObject({
        fonts: expect.arrayContaining([expect.objectContaining({ family: "Noto Serif SC" })]),
      });
      const { pictures, files } = setup(store);
      pictures.stripOf(clipOf(store, "c0"));
      await wait();
      expect(keptOf(files)).toEqual(["scene-strip-1:c0"]);
      const later = setup(store, files);
      later.pictures.stripOf(clipOf(store, "c0"));
      await wait();
      expect(later.looks).toHaveLength(0);
    });
  });

  describe("of a scene whose file is written again while it is drawn", () => {
    it.each(["meanwhile", "after that", "never"])(
      "are made again, and the bad one never shows, where the word of it comes %s",
      async (when) => {
        const store = projectWithFont();
        const { pictures, state, looks, files } = setup(store);
        const seen = new Set<unknown>();
        const ask = () => {
          const strip = pictures.stripOf(clipOf(store, "c0"));
          if (strip) seen.add((strip.image as unknown as { name: string }).name);
          return strip;
        };
        pictures.subscribe(ask);
        const font = fileOnDisk();
        files.set(FONT, font.file);
        state.drawn = " bad";
        state.during = () => {
          state.during = undefined;
          font.writeAgain();
          files.set(FONT, fileOnDisk().file);
          if (when === "meanwhile") pictures.fileCame(FONT);
        };
        ask();
        await wait();
        expect(looks).toHaveLength(1);
        expect(ask()).toBeUndefined();
        expect(files.has("scene-strip-1:c0")).toBe(false);
        state.drawn = " good";
        if (when === "after that") pictures.fileCame(FONT);
        for (let round = 0; round < 3; round++) await wait();
        expect(looks).toHaveLength(2);
        expect([...seen]).toEqual(["picture c0 good"]);
        expect(await files.get("scene-strip-1:c0")?.text()).toContain("picture c0 good");
      },
    );

    it("ask to be made again by themselves, and close the bad one", async () => {
      const store = projectWithFont();
      const { pictures, state, looks, files, decoded } = setup(store);
      const font = fileOnDisk();
      files.set(FONT, font.file);
      state.during = () => {
        state.during = undefined;
        font.writeAgain();
        files.set(FONT, fileOnDisk().file);
      };
      // As the timeline does: it only asks when it hears something.
      const heard = vi.fn(() => void pictures.stripOf(clipOf(store, "c0")));
      pictures.subscribe(heard);
      heard();
      await wait();
      expect(decoded).toHaveLength(1);
      expect(decoded[0]?.close).toHaveBeenCalledTimes(1);
      await wait();
      expect(looks).toHaveLength(2);
      expect(decoded[1]?.close).not.toHaveBeenCalled();
      expect(pictures.stripOf(clipOf(store, "c0"))?.image).toBe(decoded[1]);
    });

    it("keep showing the one before, and come at most once each time people leave it alone", async () => {
      const store = projectWithFont();
      const { pictures, state, looks, files } = setup(store);
      const ask = () => pictures.stripOf(clipOf(store, "c0"));
      pictures.subscribe(ask);
      let font = fileOnDisk();
      files.set(FONT, font.file);
      ask();
      await wait();
      const before = ask();
      expect(before).toBeDefined();
      const text = `<style>body { font-family: "Brand"; color: red }</style>`;
      runOn(store, "file.write", { path: "scenes/s0/index.html", text });
      state.during = () => {
        font.writeAgain();
        font = fileOnDisk();
        files.set(FONT, font.file);
        pictures.fileCame(FONT);
      };
      looks.length = 0;
      ask();
      for (let round = 1; round <= 4; round++) {
        await wait();
        await settle();
        expect(looks).toHaveLength(round);
        expect(ask()).toBe(before);
      }
      state.during = undefined;
      for (let round = 0; round < 3; round++) await wait();
      expect(looks).toHaveLength(5);
      expect(ask()).toBeDefined();
      expect(ask()).not.toBe(before);
    });

    it("are tried again where that is why it failed, and not otherwise", async () => {
      const store = projectWithFont();
      const { pictures, state, looks, files } = setup(store);
      const ask = () => pictures.stripOf(clipOf(store, "c0"));
      pictures.subscribe(ask);
      state.fail.add("c0");
      state.during = () => {
        state.during = undefined;
        files.set(FONT, fileOnDisk().file);
        pictures.fileCame(FONT);
      };
      ask();
      await wait();
      expect(ask()).toBeUndefined();
      state.fail.clear();
      await wait();
      expect(ask()).toBeDefined();
      expect(looks).toHaveLength(2);

      // Nobody says so: only the file it had tells.
      const silent = setup(store);
      const askSilent = () => silent.pictures.stripOf(clipOf(store, "c0"));
      silent.pictures.subscribe(askSilent);
      const font = fileOnDisk();
      silent.files.set(FONT, font.file);
      silent.state.fail.add("c0");
      silent.state.during = () => {
        silent.state.during = undefined;
        font.writeAgain();
        silent.files.set(FONT, fileOnDisk().file);
      };
      askSilent();
      await wait();
      silent.state.fail.clear();
      await wait();
      expect(silent.looks).toHaveLength(2);
      expect(askSilent()).toBeDefined();

      const other = setup(store);
      const askOther = () => other.pictures.stripOf(clipOf(store, "c0"));
      other.pictures.subscribe(askOther);
      other.state.fail.add("c0");
      askOther();
      for (let round = 0; round < 4; round++) await wait();
      expect(askOther()).toBeUndefined();
      expect(other.looks).toHaveLength(1);
    });
  });

  describe("have the files that were looked at", () => {
    it("the very same ones, of the project as it was when they were begun", async () => {
      const store = projectWithLogo();
      const { pictures, state, files, reads, states } = setup(store);
      const logo = new Blob(["logo"]);
      files.set(LOGO, logo);
      const had: (Blob | undefined)[] = [];
      state.during = async (given) => {
        files.set(LOGO, new Blob(["logo"]));
        // Once more, as after the graphics card went away.
        had.push(await given(LOGO), await given(LOGO));
      };
      const begun = store.getState();
      pictures.stripOf(clipOf(store, "c0"));
      await wait();
      expect(had).toHaveLength(2);
      expect(had.every((file) => file === logo)).toBe(true);
      const read = reads.filter(({ key }) => key === LOGO);
      expect(read).toHaveLength(1);
      expect(read[0]?.of).toBe(begun);
      expect(states[0]).toBe(begun);
    });

    it("and none that was not there, also when it comes while they are drawn", async () => {
      const store = projectWithLogo();
      const { pictures, state, files } = setup(store);
      const had: (Blob | undefined)[] = [];
      state.during = async (given) => {
        files.set(LOGO, new Blob(["logo"]));
        had.push(await given(LOGO));
      };
      pictures.stripOf(clipOf(store, "c0"));
      await wait();
      expect(had).toEqual([undefined]);
    });

    /** A project folder with two images, and the project in it with the first one as its logo. */
    async function logosInFolder(store: ProjectStore) {
      const disk = new MemoryDisk();
      const folders = memoryFolders(disk);
      const made = new Map<string, Blob>();
      for (const name of ["a", "b"]) disk.write(`项目/assets/${name}.png`, name);
      disk.chooseNext("项目");
      const folder = (await folders.choose()) as LocalFolder;
      const assets = new FolderAssets({
        folder: () => folder,
        key: "项目",
        bases: folders.bases,
        browser: {
          get: async (key) => made.get(key),
          put: async (key, file) => void made.set(key, file),
          listMade: async () => [],
          touchMade: async () => {},
          removeMade: async () => {},
        },
      });
      const media: ClipPicturesOptions["media"] = (of, state = of.getState()) =>
        assets.media(() => state.assets);
      const use = async (name: string) => {
        const hash = await hashFile(new Blob([name]));
        const changes = { path: `assets/${name}.png`, hash };
        runOn(store, "asset.update", { asset: "logo", changes });
        return hash;
      };
      await use("a");
      return { media, use };
    }

    it("where people undo and redo the change of a file in a project folder meanwhile", async () => {
      const store = projectWithLogo();
      const { media, use } = await logosInFolder(store);
      const { pictures, state, plans, looks, disposed } = setup(store, undefined, media);
      const ask = () => pictures.stripOf(clipOf(store, "c0"))?.image;
      const shows = (name: string) => () =>
        (ask() as { readonly name?: string } | undefined)?.name === name;
      pictures.subscribe(ask);
      let meanwhile = () => {};
      state.during = async (given) => {
        meanwhile();
        const { assets } = plans.at(-1)!.layers[0]!.source as SceneSource;
        state.drawn = ` with ${await (await given(assets[0]!.file))?.text()}`;
      };
      await waitUntil(shows("picture c0 with a"));
      expect(ask()).toMatchObject({ name: "picture c0 with a" });

      await use("b");
      meanwhile = () => {
        meanwhile = () => {};
        store.undo();
        ask();
      };
      ask();
      await waitUntil(() => disposed.mock.calls.length === 2);
      await waitUntil(shows("picture c0 with a"));
      expect(ask()).toMatchObject({ name: "picture c0 with a" });
      store.redo();
      await waitUntil(shows("picture c0 with b"));
      expect(ask()).toMatchObject({ name: "picture c0 with b" });
      expect(looks).toHaveLength(2);

      const later = setup(store, undefined, media);
      const askLater = () => later.pictures.stripOf(clipOf(store, "c0"))?.image;
      await waitUntil(() => askLater() !== undefined);
      expect(later.looks).toHaveLength(0);
      expect(askLater()).toMatchObject({ name: "picture c0 with b" });
    });

    it("and an image by itself once, also where its file comes before its turn", async () => {
      const store = projectWithImage();
      const { pictures, files, reads } = setup(store);
      const ask = () => pictures.stripOf(clipOf(store, "still"))?.image;
      const shown: (ImageBitmap | undefined)[] = [];
      pictures.subscribe(() => shown.push(ask()));
      ask();
      files.set(LOGO, new Blob(["logo"]));
      pictures.fileCame(LOGO);
      await settle();
      expect(ask()).toBeDefined();
      expect(new Set(shown.filter(Boolean)).size).toBe(1);
      expect(reads).toHaveLength(1);
    });

    it("and so has an image by itself, whose turn comes after people undid it", async () => {
      const store = projectWithImage();
      const { media, use } = await logosInFolder(store);
      await use("b");
      const { pictures } = setup(store, undefined, media);
      const ask = () => pictures.stripOf(clipOf(store, "still"));
      expect(ask()).toBeUndefined();
      store.undo();
      await settle();
      store.redo();
      await waitUntil(() => ask() !== undefined);
      expect(ask()).toBeDefined();
    });
  });

  it("are not those of before where a scene changed while the kept ones of others were read", async () => {
    const store = projectWithScenes(2);
    const first = setup(store);
    const all = () => ["c0", "c1"].map((id) => clipOf(store, id));
    for (const clip of all()) first.pictures.stripOf(clip);
    for (let round = 0; round < 2; round++) await wait();
    expect(keptOf(first.files)).toEqual(["scene-strip-1:c0", "scene-strip-1:c1"]);

    const { pictures, state, looks } = setup(store, first.files);
    // As the timeline does, when something is new and when the project changed.
    const ask = () => all().map((clip) => pictures.stripOf(clip)?.image);
    pictures.subscribe(ask);
    state.drawn = " again";
    state.reading = (key) => {
      if (key !== "scene-strip-1:c1") return;
      state.reading = undefined;
      runOn(store, "file.write", { path: "scenes/s0/index.html", text: "<h1>new</h1>" });
      ask();
    };
    ask();
    for (let round = 0; round < 4; round++) await wait();
    expect(ask()).toMatchObject([{ name: "picture c0 again" }, { name: "picture c1" }]);
    expect(looks).toHaveLength(1);
  });

  it("are closed where people open another project while a kept one is read", async () => {
    const store = projectWithScenes(1);
    const first = setup(store);
    first.pictures.stripOf(clipOf(store, "c0"));
    await wait();
    const { pictures, state, decoded, goTo } = setup(store, first.files);
    state.reading = () => goTo(projectWithScenes(1));
    pictures.stripOf(clipOf(store, "c0"));
    await wait();
    expect(decoded).toHaveLength(1);
    expect(decoded[0]?.close).toHaveBeenCalledTimes(1);
  });

  it("start nothing where people open another project while the files of a scene are read", async () => {
    const store = projectWithLogo();
    const { pictures, state, plans, goTo } = setup(store);
    state.reading = (key) => {
      if (key === LOGO) goTo(projectWithScenes(1));
    };
    pictures.stripOf(clipOf(store, "c0"));
    await wait();
    expect(plans).toHaveLength(0);
  });

  it("start with what people changed while the files of a scene were read", async () => {
    const store = projectWithLogo();
    const { pictures, state, plans, states } = setup(store);
    const ask = () => pictures.stripOf(clipOf(store, "c0"));
    state.reading = (key) => {
      if (key !== LOGO) return;
      state.reading = undefined;
      runOn(store, "track.add", { timeline: "main", kind: "video" });
      ask();
    };
    ask();
    await wait();
    expect(plans).toHaveLength(0);
    await wait();
    expect(plans).toHaveLength(1);
    expect(states[0]).toBe(store.getState());
    expect(ask()).toBeDefined();
  });

  it("are nothing to another project that people open while the files are looked at again", async () => {
    const store = projectWithFont();
    const { pictures, state, files, decoded, goTo } = setup(store);
    const other = projectWithFont();
    const font = new Blob(["font"]);
    const slice = font.slice.bind(font);
    let isDrawn = false;
    font.slice = (...range) => {
      if (isDrawn) goTo(other);
      return slice(...range);
    };
    files.set(FONT, font);
    state.during = () => void (isDrawn = true);
    pictures.stripOf(clipOf(store, "c0"));
    await wait();
    expect(decoded).toHaveLength(1);
    expect(decoded[0]?.close).toHaveBeenCalledTimes(1);
    expect(pictures.stripOf(clipOf(other, "c0"))).toBeUndefined();
    expect([...files.keys()]).toEqual([FONT]);
  });

  it.each(["drawn", "read"])(
    "do not wait for one of the project before that is still being %s",
    async (busyWith) => {
      const store = projectWithLogo();
      const { pictures, state, plans, files, goTo } = setup(store);
      files.set(LOGO, new Blob(["logo"]));
      const [slow, next] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
      if (busyWith === "drawn") state.during = () => slow.promise;
      else state.reading = (key) => (key === LOGO ? slow.promise : undefined);
      pictures.stripOf(clipOf(store, "c0"));
      await wait();

      const other = projectWithScenes(1);
      state.during = () => next.promise;
      goTo(other);
      const ask = () => pictures.stripOf(clipOf(other, "c0"));
      const before = plans.length;
      expect(ask()).toBeUndefined();
      await wait();
      expect(plans).toHaveLength(before + 1);
      // Nor does another one begin next to it once that of the project before is over.
      pictures.stripOfScene("s0");
      slow.resolve();
      for (let round = 0; round < 3; round++) await wait();
      expect(plans).toHaveLength(before + 1);
      next.resolve();
      for (let round = 0; round < 3; round++) await wait();
      expect(ask()).toBeDefined();
      expect(pictures.stripOfScene("s0")).toBeDefined();
      expect(plans).toHaveLength(before + 2);
    },
  );

  it("do not wait either for an image of the project before that is still being read", async () => {
    const store = projectWithImage();
    const { pictures, state, files, goTo } = setup(store);
    files.set(LOGO, new Blob(["logo"]));
    const slow = Promise.withResolvers<void>();
    state.reading = () => slow.promise;
    pictures.stripOf(clipOf(store, "still"));
    await settle();

    const other = projectWithImage();
    state.reading = undefined;
    goTo(other);
    const ask = () => pictures.stripOf(clipOf(other, "still"))?.image;
    expect(ask()).toBeUndefined();
    await settle();
    const shown = ask();
    expect(shown).toBeDefined();
    // Nothing of the project before takes its place later.
    slow.resolve();
    await settle();
    expect(ask()).toBe(shown);
    expect(shown?.close).not.toHaveBeenCalled();
  });

  it("forget with the project which files they were drawn without", async () => {
    const store = projectWithLogo();
    const { pictures, files, session, listeners } = setup(store);
    const ask = () => pictures.stripOf(clipOf(store, "c0"));
    ask();
    await wait();
    expect(ask()).toBeDefined();
    session.store = projectWithLogo();
    for (const listener of listeners) listener();
    const heard = vi.fn();
    pictures.subscribe(heard);
    files.set(LOGO, new Blob(["logo"]));
    pictures.fileCame(LOGO);
    expect(heard).not.toHaveBeenCalled();
  });

  it("start nothing where people begin to play while the files of a scene are read", async () => {
    const store = projectWithLogo();
    const { pictures, state, plans, files } = setup(store);
    files.set(LOGO, new Blob(["logo"]));
    const ask = () => pictures.stripOf(clipOf(store, "c0"));
    state.reading = (key) => {
      if (key === LOGO) state.busy = true;
    };
    ask();
    await wait();
    await wait();
    expect(state.busy).toBe(true);
    expect(plans).toHaveLength(0);
    state.reading = undefined;
    state.busy = false;
    pictures.giveWay();
    await wait();
    expect(plans).toHaveLength(1);
    expect(ask()).toBeDefined();
  });

  it("stop being kept for the other clips of a project that people left", async () => {
    const store = projectWithScenes(1);
    runOn(store, "clip.add", {
      timeline: "main",
      track: videoTrackOf(store),
      id: "same",
      start: "10",
      duration: "4",
      source: { kind: "scene", scene: "s0" },
    });
    const { pictures, files, session, listeners } = setup(store);
    const set = files.set.bind(files);
    const put = vi.spyOn(files, "set").mockImplementation((key, file) => {
      session.store = undefined;
      for (const listener of listeners) listener();
      return set(key, file);
    });
    for (const id of ["c0", "same"]) pictures.stripOf(clipOf(store, id));
    await wait();
    expect(put).toHaveBeenCalledTimes(1);
  });

  it("stay on a clip that is turned off", async () => {
    const store = projectWithScenes(1);
    const { pictures } = setup(store);
    pictures.stripOf(clipOf(store, "c0"));
    await wait();
    store.execute({
      type: "clip.update",
      params: { timeline: "main", clip: "c0", changes: { hidden: true } },
    });
    pictures.stripOf(clipOf(store, "c0"));
    await wait();
    expect(pictures.stripOf(clipOf(store, "c0"))).toBeDefined();
  });

  it("come for a clip and a track that were turned off before", async () => {
    const store = projectWithScenes(2);
    runOn(store, "clip.update", { timeline: "main", clip: "c0", changes: { hidden: true } });
    const { pictures, looks } = setup(store);
    const ask = () => ["c0", "c1"].map((id) => pictures.stripOf(clipOf(store, id)));
    ask();
    await wait();
    expect(ask().every(Boolean)).toBe(true);
    // Turning things on and off does not change what they show.
    runOn(store, "track.update", {
      timeline: "main",
      track: videoTrackOf(store),
      changes: { hidden: true },
    });
    ask();
    await wait();
    expect(looks).toHaveLength(2);
    const later = setup(store);
    later.pictures.stripOf(clipOf(store, "c1"));
    await wait();
    expect(later.pictures.stripOf(clipOf(store, "c1"))).toBeDefined();
  });

  it("go with the project", async () => {
    const store = projectWithScenes(1);
    const { pictures, session, listeners } = setup(store);
    pictures.stripOf(clipOf(store, "c0"));
    await wait();
    const image = pictures.stripOf(clipOf(store, "c0"))?.image;
    session.store = undefined;
    for (const listener of listeners) listener();
    expect(image?.close).toHaveBeenCalled();
    expect(pictures.stripOf(clipOf(store, "c0"))).toBeUndefined();
  });
});
