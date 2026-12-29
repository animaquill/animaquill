import { buildRenderPlan, ProjectStore } from "@animaquill/core";
import {
  hungKey,
  sceneKey,
  type FromCompositor,
  type SceneSetup,
  type SceneStatus,
  type SceneVersion,
  type ToCompositor,
} from "@animaquill/render";
import { createProject } from "@animaquill/schema";
import { afterEach, expect, it, vi } from "vitest";
import { freshPageGraphics } from "../graphics/page-graphics-support.ts";
import { auditionPlan, type AuditionPlan, type AuditionTarget } from "./plan.ts";
import { ScreenLink, type ScreenLinkOptions } from "./screen-link.ts";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("has scenes send pictures from memory after compositors were cut off twice", () => {
  const { pass } = freshPageGraphics();
  const listeners = new Set<(event: unknown) => void>();
  vi.stubGlobal("addEventListener", (_: string, listener: () => void) => listeners.add(listener));
  vi.stubGlobal("removeEventListener", (_: string, listener: () => void) =>
    listeners.delete(listener),
  );
  vi.stubGlobal("document", { addEventListener: () => {}, removeEventListener: () => {} });
  const store = ProjectStore.create(createProject({ name: "试播" }));
  store.execute({
    type: "scene.add",
    params: {
      id: "title",
      manifest: { name: "标题", entry: "index.html", runtime: 1 },
      files: { "index.html": "<h1>标题</h1>" },
    },
  });
  const plan = auditionPlan(store.getState(), { kind: "scene", id: "title" }) as AuditionPlan;
  /** The setup that a new frame gets, which then loses what it had on the card. */
  const next = () => {
    const sent: ToCompositor[] = [];
    const source = { postMessage: (message: ToCompositor) => sent.push(message) };
    const onLost = vi.fn();
    const link = new ScreenLink({
      frame: { contentWindow: source } as unknown as HTMLIFrameElement,
      setup: { origins: [], last: undefined, compositor: "https://box.example", run: true },
      plan,
      media: async () => undefined,
      standIn: () => undefined,
      preview: fakePreview(),
      onScene: () => {},
      onShown: () => {},
      onLost,
      onLateFocus: () => {},
    });
    const say = (data: FromCompositor) => {
      for (const listener of listeners) listener({ source, data });
    };
    say({ type: "ready" });
    say({ type: "graphics-lost" });
    expect(onLost).toHaveBeenCalledTimes(1);
    link.dispose();
    pass(5000);
    return sent.find(({ type }) => type === "setup");
  };
  expect(next()).not.toHaveProperty("picturesInMemory");
  expect(next()).not.toHaveProperty("picturesInMemory");
  expect(next()).toMatchObject({ picturesInMemory: true });
});

/** What the page knows of scenes, as far as a compositor on its own has to do with it. */
const fakePreview = () => ({
  noteStarting: vi.fn<(scenes: Iterable<string>) => void>(),
  noteOutcome: vi.fn<(scene: SceneVersion, status: SceneStatus) => void>(),
  noteRetired: vi.fn<(origin: string) => void>(),
  retryHung: vi.fn<(scene: SceneVersion) => void>(),
});

function planOf(target: AuditionTarget): AuditionPlan {
  const store = ProjectStore.create(createProject({ name: "试播" }));
  const manifest = { name: "标题", entry: "index.html", runtime: 1 } as const;
  const files = { "index.html": "<h1>标题</h1>" };
  store.execute({ type: "scene.add", params: { id: "title", manifest, files } });
  const hash = `sha256-${"a".repeat(64)}`;
  for (const [id, kind, info] of [
    ["film", "video", { duration: "4", width: 640, height: 360 }],
    ["photo", "image", { width: 640, height: 360 }],
  ] as const) {
    const asset = { kind, path: `assets/${id}`, hash, info };
    const added = store.execute({ type: "asset.add", params: { id, asset } });
    if (!added.ok) throw new Error(JSON.stringify(added.error));
  }
  return auditionPlan(store.getState(), target) as AuditionPlan;
}

const SCENE: AuditionTarget = { kind: "scene", id: "title" };

/** The one thing a plan of a scene has in it. */
function sceneOf(plan: AuditionPlan) {
  const [layer] = buildRenderPlan(plan.state, plan.timeline)?.layers ?? [];
  if (layer?.source.kind !== "scene") throw new Error("No scene");
  const { scene, revision } = layer.source;
  return { layer: layer.id, source: layer.source, key: sceneKey(scene, revision) };
}

const STOPPED: SceneStatus = { state: "stopped", reason: "flood" };

type OnItsOwn = Partial<SceneSetup> &
  Pick<ScreenLinkOptions, "heldBack"> & { readonly target?: AuditionTarget };

function onItsOwn({ target = SCENE, heldBack, ...setup }: OnItsOwn = {}) {
  const listeners = new Set<(event: unknown) => void>();
  vi.stubGlobal("addEventListener", (_: string, listener: () => void) => listeners.add(listener));
  vi.stubGlobal("removeEventListener", (_: string, listener: () => void) =>
    listeners.delete(listener),
  );
  vi.stubGlobal("document", { addEventListener: () => {}, removeEventListener: () => {} });
  const sent: ToCompositor[] = [];
  const source = { postMessage: (message: ToCompositor) => sent.push(message) };
  const preview = fakePreview();
  const onScene = vi.fn<(status: SceneStatus) => void>();
  const plan = planOf(target);
  const link = new ScreenLink({
    frame: { contentWindow: source } as unknown as HTMLIFrameElement,
    setup: {
      origins: [],
      last: undefined,
      compositor: "https://box.example",
      run: true,
      ...setup,
    },
    ...(heldBack && { heldBack }),
    plan,
    media: async () => undefined,
    standIn: () => undefined,
    preview,
    onScene,
    onShown: () => {},
    onLost: () => {},
    onLateFocus: () => {},
  });
  const say = (data: FromCompositor) => {
    for (const listener of listeners) listener({ source, data });
  };
  const hear = (event: unknown) => {
    for (const listener of listeners) listener(event);
  };
  const types = () => sent.map(({ type }) => type);
  return { link, plan, preview, onScene, sent, source, say, hear, types };
}

it("has a scene that floods the page taken away, without reading what it writes", () => {
  const { say, hear, source, sent, preview, plan, onScene } = onItsOwn();
  say({ type: "ready" });
  const scene = { parent: source };
  Object.assign(source, { 0: scene, length: 1 });
  let reads = 0;
  const event = {
    source: scene,
    get data() {
      reads += 1;
      return { type: "ready" };
    },
  };
  for (let message = 0; message < 40; message += 1) hear(event);
  expect(reads).toBe(0);
  expect(sent.filter(({ type }) => type === "evict")).toEqual([
    { type: "evict", index: 0, frames: 1, sender: 1 },
  ]);
  // Not only once the compositor gets to say so, which is behind all of that.
  expect(preview.noteOutcome.mock.calls).toEqual([[sceneOf(plan).source, STOPPED]]);
  expect(onScene.mock.calls).toEqual([[STOPPED]]);
});

it("tells the page how its scene is doing, and whoever plays it", () => {
  const { say, preview, plan, onScene } = onItsOwn();
  const { layer, source } = sceneOf(plan);
  say({ type: "ready" });
  for (const status of [{ state: "ready" }, STOPPED] as const)
    say({ type: "scene-status", layer, status, ran: source });
  expect(preview.noteOutcome.mock.calls).toEqual([
    [source, { state: "ready" }],
    [source, STOPPED],
  ]);
  expect(onScene.mock.calls).toEqual([[{ state: "ready" }], [STOPPED]]);
});

it("is in doubt about where its scene runs until that said something", () => {
  const { link, say, plan } = onItsOwn();
  const { layer } = sceneOf(plan);
  expect(link.isInDoubt).toBe(false);
  say({ type: "ready" });
  say({ type: "scene-status", layer, status: { state: "opening" } });
  expect(link.isInDoubt).toBe(true);
  say({ type: "scene-status", layer, status: { state: "ready" } });
  expect(link.isInDoubt).toBe(false);
});

it("passes on that a scene stopped in the page before, and does not write it down as starting", () => {
  const { source, layer } = sceneOf(planOf(SCENE));
  const hung = new Map([[hungKey(source), STOPPED]]);
  const { say, sent, preview, onScene } = onItsOwn({ hung });
  say({ type: "ready" });
  expect(sent[0]).toMatchObject({ type: "setup", hung });
  expect(preview.noteStarting).not.toHaveBeenCalled();
  // What comes of that is for whoever plays it, and no news to the page.
  say({ type: "scene-status", layer, status: STOPPED });
  expect(onScene.mock.calls).toEqual([[STOPPED]]);
  expect(preview.noteOutcome).not.toHaveBeenCalled();
});

it("tells a scene which moment is the last that shows, for it to go no further by itself", () => {
  const { link, plan, say, sent } = onItsOwn();
  say({ type: "ready" });
  link.show(0, true, true);
  const play = sent.find((message) => message.type === "play");
  expect(play).toMatchObject({ seconds: 0, jump: true, until: plan.seconds - 1 / 60 });
});

it("runs such a scene when people play it before the compositor said hello", () => {
  const { source, key } = sceneOf(planOf(SCENE));
  const hung = new Map([[hungKey(source), STOPPED]]);
  const { link, say, sent, preview, types } = onItsOwn({ hung });
  expect(link.retry()).toBe(true);
  expect(preview.retryHung.mock.calls).toEqual([[source]]);
  expect(sent).toEqual([]);
  say({ type: "ready" });
  expect(sent[0]?.type).toBe("setup");
  expect(sent[0]).not.toHaveProperty("hung");
  expect(preview.noteStarting.mock.calls[0]).toEqual([[key]]);
  expect(types()).not.toContain("scene-retry");
});

it("runs one that waits because it took the page down when people play it, and no other", () => {
  const { key, layer } = sceneOf(planOf(SCENE));
  const skip = ["other@1", key];
  const early = onItsOwn({ skip, heldBack: "held" });
  expect(early.link.retry()).toBe(true);
  early.say({ type: "ready" });
  expect(early.sent[0]).toMatchObject({ type: "setup", skip: ["other@1"] });
  expect(early.preview.noteStarting).toHaveBeenCalled();

  const late = onItsOwn({ skip, heldBack: "held" });
  late.say({ type: "ready" });
  late.say({ type: "scene-status", layer, status: { state: "off", skipped: true } });
  expect(late.sent[0]).toMatchObject({ type: "setup", skip });
  expect(late.preview.noteStarting).not.toHaveBeenCalled();
  expect(late.link.retry()).toBe(true);
  expect(late.sent.at(-1)).toEqual({ type: "skip", scenes: ["other@1"] });
  expect(late.preview.noteStarting.mock.calls).toEqual([[[key]]]);
  // It is no scene that hung, and nothing else runs it for that.
  expect(late.preview.retryHung).not.toHaveBeenCalled();
});

it("says where playing is no use: no scene runs, or this one cannot", () => {
  const off = onItsOwn({ run: false, heldBack: "off" });
  off.say({ type: "ready" });
  const before = off.sent.length;
  expect(off.link.retry()).toBe(false);
  expect(off.sent).toHaveLength(before);
  for (const state of ["too-new", "unsupported"] as const) {
    const { link, say, plan } = onItsOwn();
    say({ type: "ready" });
    say({ type: "scene-status", layer: sceneOf(plan).layer, status: { state } });
    expect(link.retry()).toBe(false);
  }
});

it("runs a scene that stopped again when people play it, written down as starting first", () => {
  const { link, say, sent, preview, plan, types } = onItsOwn();
  const { layer, source, key } = sceneOf(plan);
  say({ type: "ready" });
  say({ type: "scene-status", layer, status: STOPPED });
  preview.noteStarting.mockClear();
  let heard: string[] = [];
  preview.noteStarting.mockImplementation(() => {
    heard = types();
  });
  link.retry();
  expect(sent.at(-1)).toEqual({ type: "scene-retry", layer });
  expect(preview.retryHung.mock.calls).toEqual([[source]]);
  expect(preview.noteStarting.mock.calls).toEqual([[[key]]]);
  expect(heard).not.toContain("scene-retry");
  // Once: it is on its way now.
  link.retry();
  expect(types().filter((type) => type === "scene-retry")).toHaveLength(1);
});

it("leaves a scene that is fine alone when people play it", () => {
  const { link, say, sent, preview, plan } = onItsOwn();
  say({ type: "ready" });
  say({ type: "scene-status", layer: sceneOf(plan).layer, status: { state: "ready" } });
  const before = sent.length;
  link.retry();
  expect(sent).toHaveLength(before);
  expect(preview.retryHung).not.toHaveBeenCalled();
});

it("writes a scene down as starting before the compositor gets the plan with it", () => {
  const { say, preview, plan, types } = onItsOwn();
  let first: string[] | undefined;
  preview.noteStarting.mockImplementation(() => {
    first ??= types();
  });
  say({ type: "ready" });
  expect(preview.noteStarting).toHaveBeenCalledWith([sceneOf(plan).key]);
  expect(first).toEqual(["setup"]);
  expect(types()).toContain("plan");
});

it("writes it down again with every moment it goes to, for one that only goes wrong there", () => {
  const { link, say, preview, plan, types } = onItsOwn();
  say({ type: "ready" });
  preview.noteStarting.mockClear();
  let seeks = 0;
  preview.noteStarting.mockImplementation(() => {
    seeks = types().filter((type) => type === "seek").length;
  });
  const before = types().filter((type) => type === "seek").length;
  link.show(3, false, true);
  expect(preview.noteStarting.mock.calls).toEqual([[[sceneOf(plan).key]]]);
  expect(seeks).toBe(before);
});

it("writes down nothing that does not run", () => {
  const skip = [sceneOf(planOf(SCENE)).key];
  for (const setup of [
    { skip, heldBack: "held" },
    { run: false, heldBack: "off" },
  ] as const) {
    const { say, preview, types } = onItsOwn(setup);
    say({ type: "ready" });
    expect(types()).toContain("plan");
    expect(preview.noteStarting).not.toHaveBeenCalled();
  }
});

it("writes nothing down for a video or a picture, which run no code", () => {
  for (const id of ["film", "photo"]) {
    const { link, say, preview, types } = onItsOwn({ target: { kind: "asset", id } });
    say({ type: "ready" });
    link.retry();
    expect(types()).toContain("plan");
    expect(preview.noteStarting).not.toHaveBeenCalled();
    expect(preview.retryHung).not.toHaveBeenCalled();
  }
});
