import {
  ProjectStore,
  buildRenderPlan,
  type ProjectState,
  type RenderPlan,
} from "@animaquill/core";
import { sceneKey, StillFailed, type LookSpec, type SceneStatus } from "@animaquill/render";
import { createProject } from "@animaquill/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CLIP_PICTURE_TIMING,
  ClipPictures,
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

const clipOf = (store: ProjectStore, id: string) => store.getState().timelines["main"]!.clips[id]!;

const pictureOf = (name: string) =>
  ({ name, width: 344, height: PICTURE_HEIGHT, close: vi.fn() }) as unknown as ImageBitmap;

function setup(store: ProjectStore, files = new Map<string, Blob>()) {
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
    /** What happens while a picture gets made. */
    during: undefined as (() => void) | undefined,
  };
  const starting: string[] = [];
  const plans: RenderPlan[] = [];
  const looks: LookSpec[] = [];
  const disposed = vi.fn();
  const pictures = new ClipPictures({
    session,
    timeline: () => "main",
    media: () => ({
      get: async (key) => files.get(key),
      put: async (key, data) => void files.set(key, data as Blob),
    }),
    compositor: (_: ProjectState, plan, hung) => {
      if (state.noOrigin) return undefined;
      plans.push(plan);
      return {
        async look(spec) {
          looks.push(spec);
          state.during?.();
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
          return { image: new Blob([`picture ${layer?.id}`]), texts: [] } as never;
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
    decode: async (file) => pictureOf(await file.text()),
    losses: () => state.losses,
  });
  return { pictures, state, starting, plans, looks, files, session, listeners, disposed };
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
