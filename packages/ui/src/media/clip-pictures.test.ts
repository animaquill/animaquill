import {
  ProjectStore,
  buildRenderPlan,
  type ProjectState,
  type RenderPlan,
} from "@animaquill/core";
import type { LookSpec } from "@animaquill/render";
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

function projectWithScenes(count = 2): ProjectStore {
  const store = ProjectStore.create(createProject({ name: "缩略图" }));
  const run = (type: string, params: object) => {
    const result = store.execute({ type, params });
    if (!result.ok) throw new Error(`${result.error.code} ${JSON.stringify(result.error.params)}`);
  };
  const track = Object.values(store.getState().timelines["main"]!.tracks).find(
    ({ kind }) => kind === "video",
  )!.id;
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
  const state = { busy: false, fail: new Set<string>(), broken: new Set<string>() };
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
    compositor: (_: ProjectState, plan) => {
      plans.push(plan);
      return {
        async look(spec) {
          looks.push(spec);
          const at = spec.cells[0]?.seconds ?? 0;
          const layer = plan.layers.find(({ start, end }) => start <= at && at < end);
          if (layer && state.fail.has(layer.id)) throw new Error("broken");
          return { image: new Blob([`picture ${layer?.id}`]), texts: [] } as never;
        },
        dispose: disposed,
      };
    },
    isBusy: () => state.busy,
    isBroken: (clip) => state.broken.has(clip),
    shrink: async () => pictureOf("image"),
    decode: async (file) => pictureOf(await file.text()),
  });
  return { pictures, state, plans, looks, files, session, listeners, disposed };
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

describe("the sheet of a batch", () => {
  it("has the clips one after another, small, without what is done to them", () => {
    const store = projectWithScenes(2);
    store.execute({
      type: "clip.update",
      params: {
        timeline: "main",
        clip: "c1",
        changes: { enter: { type: "fade", duration: "1" }, offset: "2" },
      },
    });
    const plan = buildRenderPlan(store.getState(), "main")!;
    const sheet = sheetOf(plan, plan.layers.toReversed());
    expect(sheet.plan.height).toBe(PICTURE_HEIGHT);
    expect(sheet.plan.layers.map(({ start, end }) => [start, end])).toEqual([
      [0, 4],
      [4, 8],
    ]);
    expect(sheet.plan.layers.every((layer) => layer.enter === undefined)).toBe(true);
    expect(sheet.moments).toEqual([
      [1, 3],
      [5, 7],
    ]);
  });
});

describe("the pictures of scenes", () => {
  it("come once people leave the project alone, all in one compositor", async () => {
    const store = projectWithScenes(2);
    const { pictures, plans, looks, disposed } = setup(store);
    const heard = vi.fn();
    pictures.subscribe(heard);
    expect(pictures.stripOf(clipOf(store, "c0"))).toBeUndefined();
    expect(pictures.stripOf(clipOf(store, "c1"))).toBeUndefined();
    await wait(CLIP_PICTURE_TIMING.settleMs - 100);
    expect(plans).toHaveLength(0);
    await wait(100);
    expect(plans).toHaveLength(1);
    expect(looks).toHaveLength(2);
    expect(looks[0]).toMatchObject({ columns: 2, texts: false });
    expect(disposed).toHaveBeenCalled();
    expect(heard).toHaveBeenCalled();
    expect(pictures.stripOf(clipOf(store, "c0"))).toMatchObject({ count: 2, duration: 4, from: 0 });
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
    const { pictures, state, looks } = setup(store);
    state.broken.add("c0");
    pictures.stripOf(clipOf(store, "c0"));
    pictures.stripOf(clipOf(store, "c1"));
    await wait();
    expect(looks).toHaveLength(1);
    expect(pictures.stripOf(clipOf(store, "c0"))).toBeUndefined();
    await wait();
    expect(looks).toHaveLength(1);
    state.broken.clear();
    pictures.giveWay();
    await wait();
    expect(looks).toHaveLength(2);
    expect(pictures.stripOf(clipOf(store, "c0"))).toBeDefined();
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
