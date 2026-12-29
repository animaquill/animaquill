import type { RenderLayer, RenderPlan, SceneSource } from "@animaquill/core";
import {
  WATCHDOG_RULES,
  type SceneFailure,
  type SceneHostOptions,
  type SceneHostState,
  type SceneProblem,
} from "@animaquill/scene";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FrameBudget } from "./frame-budget.ts";
import { hungKey, type FromCompositor, type SceneStatus, type ToCompositor } from "./index.ts";
import {
  baseFor,
  frameOf,
  HeldPicture,
  MAX_SCENE_FRAME,
  paceOf,
  PICTURE_GRACE_MS,
  SceneLayers,
  viewOf,
  type Host,
  type SceneLayersOptions,
} from "./scenes.ts";
import { StillFailed, type StillFailure } from "./still.ts";

class FakeHost implements Host {
  readonly options: SceneHostOptions;
  state: SceneHostState = "opening";
  origin: string | undefined = "https://scene-0.example";
  position: number | undefined;
  stateful = false;
  opened = 0;
  closed = false;
  seeks: number[] = [];
  plays: { frame: number; at: number; rate: number }[] = [];
  pauses = 0;
  durations: number[] = [];
  evicted: unknown[] = [];
  /** Whether what it is asked to evict is a frame of its own. */
  isIn = true;
  focusChecks = 0;
  /** What every seek answers. */
  reaching: Promise<boolean> = Promise.resolve(true);

  constructor(options: SceneHostOptions) {
    this.options = options;
  }

  open(): Promise<void> {
    this.opened += 1;
    this.state = "opening";
    return Promise.resolve();
  }

  close(): void {
    this.closed = true;
    this.state = "closed";
  }

  /** Makes every seek throw, the way a frame that is no frame would. */
  static failSeeks = false;

  /** How far past each of them it was allowed to stay. */
  nears: number[] = [];

  seek(frame: number, near = 0): Promise<boolean> {
    if (FakeHost.failSeeks) throw new RangeError(`No frame ${frame}`);
    this.seeks.push(frame);
    this.nears.push(near);
    const { position = frame } = this;
    const stays = this.stateful && position > frame && position <= frame + near;
    if (!stays) this.position = frame;
    return this.reaching;
  }

  play(base: { frame: number; at: number; rate: number }): void {
    this.plays.push(base);
  }

  duration(seconds: number): void {
    this.durations.push(seconds);
  }

  pause(): void {
    this.pauses += 1;
  }

  /** What it got of what the clip holds, in order. */
  values: Readonly<Record<string, unknown>>[] = [];

  channels(_layer: string, channels: Readonly<Record<string, unknown>>): void {
    this.values.push(channels);
  }

  /** How many pixels a unit of its pictures should take, in the order it was told. */
  resolutions: number[] = [];

  resolution(capture: number): void {
    this.resolutions.push(capture);
  }

  evict(source: unknown): boolean {
    this.evicted.push(source);
    return this.isIn;
  }

  /** The speeds it was told. */
  times: unknown[] = [];

  time(time: unknown): void {
    this.times.push(time);
  }

  focusTaken(): void {
    this.focusChecks += 1;
  }

  /** Whether it was asked to say where its objects are, in order. */
  asked: boolean[] = [];

  handles(on: boolean): void {
    this.asked.push(on);
  }

  /** The elements it was asked to say the places of, in order. */
  askedElements: (readonly string[])[] = [];

  elements(ids: readonly string[]): void {
    this.askedElements.push(ids);
  }

  /** It got as far as running. */
  ready(): void {
    this.state = "ready";
    this.options.onState?.("ready");
  }

  say(state: SceneHostState): void {
    this.state = state;
    this.options.onState?.(state);
  }

  fail(failure: Partial<SceneFailure>): void {
    const all = { reason: "silent", phase: "running", frame: 0, retrying: false, ...failure };
    if (!all.retrying) this.state = "stopped";
    this.options.onFailure?.(all as SceneFailure);
  }

  /** Its code wants WebGL and gets none. */
  goWithoutWebGl(blocked = false): void {
    this.options.onNoWebGl?.(blocked);
  }

  /** It would get some now. */
  findsWebGl(): void {
    this.options.onWebGlThere?.();
  }

  /** Its code throws. */
  throws(message = "Error: No context"): void {
    this.options.onProblem?.({ kind: "error", message, frame: 0 });
  }

  picture(frame = 0, capture = this.resolutions.at(-1) ?? this.options.load.capture): FakeImage {
    const image = new FakeImage();
    this.options.onPicture?.({ frame, image: image as unknown as ImageBitmap, capture });
    return image;
  }
}

class FakeImage {
  closed = false;
  close(): void {
    this.closed = true;
  }
}

const source = (extra: Partial<SceneSource> = {}): SceneSource => ({
  kind: "scene",
  scene: "s",
  entry: "scenes/s/index.html",
  runtime: 1,
  revision: "r1",
  libraries: [],
  fonts: [],
  assets: [],
  params: [],
  seed: 1,
  ...extra,
});

const layer = (id: string, extra: Partial<RenderLayer> = {}): RenderLayer => ({
  id,
  start: 10,
  end: 20,
  offset: 0,
  source: source(),
  fit: "fixed",
  channels: {},
  ...extra,
});

const planOf = (...layers: RenderLayer[]): RenderPlan => ({
  width: 1920,
  height: 1080,
  stage: { width: 1920, height: 1080 },
  camera: {},
  background: "#000000",
  scenes: { format: "f", language: "zh-CN", fps: { num: 30, den: 1 } },
  layers,
  joins: [],
});

const CONTENT: Extract<ToCompositor, { type: "scene-files" }> = {
  type: "scene-files",
  scene: "s",
  revision: "r1",
  files: new Map([["scenes/s/index.html", new Blob(["a"])]]),
  assets: new Map(),
};

function setup(
  setupMessage: Partial<Extract<ToCompositor, { type: "setup" }>> = {},
  more: Partial<SceneLayersOptions> = {},
) {
  const hosts: FakeHost[] = [];
  const sent: FromCompositor[] = [];
  const redraw = vi.fn();
  const timers: (() => void)[] = [];
  const graces: { readonly run: () => void; readonly ms: number }[] = [];
  const scenes = new SceneLayers({
    mount: {} as HTMLElement,
    runtime: () => new Blob(["code"]),
    send: (message) => sent.push(message),
    redraw,
    makeHost: (options) => {
      const host = new FakeHost(options);
      hosts.push(host);
      return host;
    },
    linger: (run) => {
      timers.push(run);
      return () => timers.splice(timers.indexOf(run), 1);
    },
    grace: (run, ms) => {
      const grace = { run, ms };
      graces.push(grace);
      return () => graces.splice(graces.indexOf(grace), 1);
    },
    // Only a browser can look at a picture.
    cover: () => undefined,
    ...more,
  });
  scenes.handle({
    type: "setup",
    origins: ["https://scene-0.example", "https://scene-1.example"],
    last: undefined,
    compositor: "https://box.example",
    run: true,
    ...setupMessage,
  });
  const said = (id = "a") =>
    sent.flatMap((message) =>
      message.type === "scene-status" && message.layer === id ? [message] : [],
    );
  const statuses = (id = "a") => said(id).map(({ status }) => status);
  const lastStatus = (id = "a"): SceneStatus | undefined => statuses(id).at(-1);
  /** Which code that was of, as it ran. */
  const lastRan = (id = "a"): string | undefined => said(id).at(-1)?.ran?.revision;
  const asked = () => sent.filter(({ type }) => type === "needs-scene");
  return { scenes, hosts, sent, redraw, timers, graces, statuses, lastStatus, lastRan, asked };
}

/** A scene that is showing at 12 seconds, with its content there. */
function showing(setupMessage = {}) {
  const context = setup(setupMessage);
  const plan = planOf(layer("a"));
  context.scenes.follow(plan, 12);
  context.scenes.handle(CONTENT);
  return { ...context, plan };
}

beforeEach(() => {
  vi.stubGlobal("window", {});
});

afterEach(() => vi.unstubAllGlobals());

describe("a page that goes", () => {
  it("ends all scenes in it, also one that lingers, and starts none any more", async () => {
    const { scenes, hosts, timers, plan } = showing();
    const later = planOf(...plan.layers, layer("b", { start: 30, end: 40 }));
    scenes.follow(later, 32);
    expect(timers).toHaveLength(1);
    scenes.handle({ type: "play", seconds: 32, at: 0, rate: 1, jump: true });
    const exact = scenes.exactPicture("b").catch((error: unknown) => error);
    await scenes.leave();
    expect(hosts.map(({ closed }) => closed)).toEqual([true, true]);
    expect(timers).toEqual([]);
    expect(await exact).toBeInstanceOf(StillFailed);
    scenes.handle(CONTENT);
    scenes.follow(undefined, 12);
    scenes.handle({ type: "play", seconds: 12, at: 0, rate: 1, jump: true });
    expect(hosts).toHaveLength(2);
  });
});

describe("a scene that gets no WebGL", () => {
  const FRAME = 60;
  /** Longer than anybody waits. */
  const LONG_MS = 190_000;
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  /** Scenes `a` and `b` at 12 seconds, of which `a` is the one that wants WebGL. */
  const both = (setupMessage = {}) => {
    const context = setup(setupMessage);
    context.scenes.follow(planOf(layer("a"), layer("b")), 12);
    context.scenes.handle(CONTENT);
    const [a, b] = context.hosts as [FakeHost, FakeHost];
    for (const host of [a, b]) host.ready();
    const problems = () =>
      context.sent.flatMap((message) => (message.type === "scene-problem" ? [message.layer] : []));
    const failure = (id: string) =>
      context.scenes.exactPicture(id).then(
        () => undefined,
        (error: unknown) => (error as StillFailed).failure,
      );
    return { ...context, a, b, problems, failure };
  };
  const HELD = { reason: "graphics", heldBack: true };

  describe.each([
    ["the browser says that it holds it back", {}, true],
    ["the graphics card went away just before", { isCardUnsure: true }, false],
  ] as const)("while %s", (_, setupMessage, blocked) => {
    it("gives no picture of it, before or after the picture came, and those of others", async () => {
      const { a, b, failure } = both(setupMessage);
      const waiting = failure("a");
      a.goWithoutWebGl(blocked);
      expect(await waiting).toEqual(HELD);
      a.picture(FRAME);
      expect(await failure("a")).toEqual(HELD);
      b.picture(FRAME);
      expect(await failure("b")).toBeUndefined();
    });

    it("still shows it, and starts it over once there is some, without a gap", async () => {
      const { scenes, hosts, a, failure } = both(setupMessage);
      a.goWithoutWebGl(blocked);
      a.picture(FRAME);
      expect(scenes.pictureOf("a")).toBeDefined();
      a.findsWebGl();
      expect(hosts).toHaveLength(3);
      // The old one stays until the new one has a picture, which is the one to give out.
      expect(a.closed).toBe(false);
      const waiting = failure("a");
      a.picture(FRAME);
      hosts[2]?.ready();
      hosts[2]?.picture(FRAME);
      expect(await waiting).toBeUndefined();
      expect(a.closed).toBe(true);
      hosts[2]?.findsWebGl();
      expect(hosts).toHaveLength(3);
    });

    it("does not start over again and again where that did not help", () => {
      const { hosts, a } = both(setupMessage);
      a.goWithoutWebGl(blocked);
      a.findsWebGl();
      hosts[2]?.goWithoutWebGl(blocked);
      hosts[2]?.picture(FRAME);
      hosts[2]?.findsWebGl();
      expect(hosts).toHaveLength(3);
    });

    it("keeps to itself what went wrong in it, and forgets it with the start", () => {
      const { hosts, a, b, problems } = both(setupMessage);
      a.goWithoutWebGl(blocked);
      a.throws();
      b.throws();
      expect(problems()).toEqual(["b"]);
      a.findsWebGl();
      hosts[2]?.picture(FRAME);
      vi.advanceTimersByTime(LONG_MS);
      expect(problems()).toEqual(["b"]);
      // It has WebGL now, so this is its own.
      hosts[2]?.throws();
      expect(problems()).toEqual(["b", "a"]);
    });

    it("says what went wrong once nobody waits any more, and gives out what there is", async () => {
      const { a, problems, failure } = both(setupMessage);
      a.goWithoutWebGl(blocked);
      a.throws();
      vi.advanceTimersByTime(LONG_MS);
      expect(problems()).toEqual(["a"]);
      a.throws("Error: Another");
      expect(problems()).toEqual(["a", "a"]);
      a.picture(FRAME);
      expect(await failure("a")).toBeUndefined();
    });

    it("starts anew with its clip where that left meanwhile", () => {
      const { scenes, hosts, a } = both(setupMessage);
      a.goWithoutWebGl(blocked);
      const far = planOf(layer("a"), layer("b"), layer("c", { start: 90, end: 99 }));
      scenes.follow(far, 95);
      const there = hosts.length;
      a.findsWebGl();
      expect(a.closed).toBe(true);
      expect(hosts).toHaveLength(there);
      scenes.follow(far, 12);
      expect(hosts).toHaveLength(there + 1);
    });
  });

  it("is what it is on a computer that has none", async () => {
    const { a, problems, failure } = both();
    a.goWithoutWebGl();
    a.throws();
    expect(problems()).toEqual(["a"]);
    a.picture(FRAME);
    expect(await failure("a")).toBeUndefined();
  });
});

describe("a scene that hung", () => {
  const HUNG = { reason: "silent", phase: "running" } as const;

  it("is started to run once: the host does not start it over by itself", () => {
    const { hosts } = showing();
    expect(hosts[0]?.options.onlyOnce).toBe(true);
  });

  it("starts over by itself where people wait for all of it, as in an export", () => {
    const { hosts } = showing({ startsOver: true });
    expect(hosts[0]?.options.onlyOnce).toBe(false);
  });

  it("is called so later where scenes are slow, which each of them shows for all others", () => {
    const { scenes, hosts } = setup();
    const params = [{ id: "n", type: "number", value: 2 }] as unknown as SceneSource["params"];
    scenes.follow(planOf(layer("a"), layer("b", { source: source({ params }) })), 12);
    scenes.handle(CONTENT);
    const [a, b] = hosts.map(({ options }) => options);
    expect(a?.pace).toBeDefined();
    expect(b?.pace).toBe(a?.pace);
    expect((a?.rules ?? WATCHDOG_RULES).slowLimitMs).toBeGreaterThan(
      WATCHDOG_RULES.limitMs.running,
    );
  });

  it("is called so no later than elsewhere where somebody waits for it only so long", () => {
    const { hosts } = showing({ hasDeadline: true });
    expect(hosts[0]?.options.rules).toEqual({ ...WATCHDOG_RULES, slowLimitMs: 0 });
  });

  it("does not start for another clip of it, until somebody retries", () => {
    const { scenes, hosts, lastStatus, lastRan } = showing();
    hosts[0]?.fail(HUNG);
    expect(lastRan("a")).toBe("r1");
    const plan = planOf(layer("a"), layer("b"));
    scenes.follow(plan, 12);
    expect(hosts).toHaveLength(1);
    expect(lastStatus("b")).toMatchObject({ state: "stopped", ...HUNG });
    // Nothing ran for that one, so nobody learns anything of the scene from it.
    expect(lastRan("b")).toBeUndefined();
    scenes.handle({ type: "scene-retry", layer: "b" });
    expect(hosts.length).toBeGreaterThan(1);
    expect(lastStatus("b")?.state).toBe("opening");
  });

  it.each(["flood", "focus", "oversized", "replay"] as const)(
    "does not start for another clip either after it was taken away for %s, until somebody retries",
    (reason) => {
      const { scenes, hosts, lastStatus } = showing();
      hosts[0]?.fail({ reason });
      scenes.follow(planOf(layer("a"), layer("b")), 12);
      expect(hosts).toHaveLength(1);
      expect(lastStatus("b")).toMatchObject({ state: "stopped", reason });
      scenes.handle({ type: "scene-retry", layer: "b" });
      expect(hosts).toHaveLength(2);
      expect(lastStatus("b")?.state).toBe("opening");
    },
  );

  it("says so when another clip of it runs after a retry, and goes the same way", () => {
    const { scenes, hosts, lastStatus, lastRan } = showing();
    hosts[0]?.fail(HUNG);
    const plan = planOf(layer("a"), layer("b"));
    scenes.follow(plan, 12);
    expect(lastRan("b")).toBeUndefined();
    scenes.handle({ type: "scene-retry", layer: "a" });
    scenes.follow(plan, 13);
    expect(hosts).toHaveLength(2);
    hosts[1]?.fail(HUNG);
    expect(lastStatus("b")).toMatchObject({ state: "stopped", ...HUNG });
    expect(lastRan("b")).toBe("r1");
  });

  describe("while newer code of it is on its way", () => {
    const newer = source({ revision: "r2" });
    const fixing = () => {
      const context = showing();
      context.hosts[0]?.ready();
      context.scenes.follow(planOf(layer("a", { source: newer })), 12);
      context.scenes.handle({ ...CONTENT, revision: "r2" });
      expect(context.hosts).toHaveLength(2);
      return context;
    };

    it("is held against the old code, and the new one takes over and runs elsewhere as well", () => {
      const { scenes, hosts, lastStatus, lastRan } = fixing();
      hosts[0]?.fail({ reason: "flood" });
      expect(lastStatus()).toMatchObject({ state: "stopped", reason: "flood" });
      expect(lastRan()).toBe("r1");
      hosts[1]?.picture();
      expect(lastStatus()).toEqual({ state: "ready" });
      expect(lastRan()).toBe("r2");
      scenes.follow(planOf(layer("a", { source: newer }), layer("b", { source: newer })), 12);
      expect(hosts).toHaveLength(3);
      // The old code goes on being known for it, such as when somebody takes the fix back.
      scenes.follow(planOf(layer("c")), 12);
      expect(hosts).toHaveLength(3);
      expect(lastStatus("c")).toMatchObject({ state: "stopped", reason: "flood" });
    });

    it("is held against the new code only until a retry of that goes well, whatever shows meanwhile", () => {
      const { scenes, hosts, lastStatus, lastRan } = fixing();
      hosts[1]?.fail(HUNG);
      expect(lastRan()).toBe("r2");
      scenes.handle({ type: "scene-retry", layer: "a" });
      expect(hosts).toHaveLength(3);
      hosts[0]?.picture(61);
      expect(lastRan()).toBe("r1");
      hosts[2]?.picture(60);
      expect(lastStatus()).toEqual({ state: "ready" });
      expect(lastRan()).toBe("r2");
    });

    it("is said of the new code, too, when that goes the same way", () => {
      const { hosts, statuses, lastRan } = fixing();
      hosts[0]?.fail({ reason: "flood" });
      const count = statuses().length;
      hosts[1]?.fail({ reason: "flood" });
      expect(statuses()).toHaveLength(count + 1);
      expect(lastRan()).toBe("r2");
    });
  });

  it("is tried by its other clip where its code only failed", () => {
    const { scenes, hosts, lastStatus } = showing();
    hosts[0]?.fail({ reason: "failed", phase: "running" });
    scenes.follow(planOf(layer("a"), layer("b")), 12);
    expect(hosts).toHaveLength(2);
    expect(lastStatus("b")?.state).toBe("opening");
  });

  it("starts with other parameters or other code", () => {
    const { scenes, hosts } = showing();
    hosts[0]?.fail(HUNG);
    const params = [{ id: "n", type: "number", value: 2 }] as unknown as SceneSource["params"];
    scenes.follow(planOf(layer("a", { source: source({ params }) })), 12);
    expect(hosts).toHaveLength(2);
  });

  it("before, in this page, is stopped from the start and takes no origin", () => {
    const status = { state: "stopped", ...HUNG } as const;
    const hung = new Map([[hungKey(source()), status]]);
    const { scenes, hosts, lastStatus, lastRan } = showing({ hung });
    expect(hosts).toHaveLength(0);
    // Whoever hears that knows it already, unlike what comes of running it again.
    expect(lastStatus()).toEqual(status);
    expect(lastRan()).toBeUndefined();
    scenes.handle({ type: "scene-retry", layer: "a" });
    hosts[0]?.fail(HUNG);
    expect(lastStatus()).toMatchObject(status);
    expect(lastRan()).toBe("r1");
  });

  it("that flooded before, in this page, does not start and counts as stopped that way", () => {
    const status = { state: "stopped", reason: "flood", phase: "running" } as const;
    const { hosts, lastStatus } = showing({ hung: new Map([[hungKey(source()), status]]) });
    expect(hosts).toHaveLength(0);
    expect(lastStatus()).toEqual(status);
  });

  it("is only what its code did: one that failed, or never got to run any, says nothing", () => {
    for (const failure of [
      { reason: "failed", phase: "loading" },
      { reason: "silent", phase: "hello" },
    ] as const) {
      const { scenes, hosts } = showing();
      hosts[0]?.fail(failure);
      scenes.follow(planOf(layer("a"), layer("b")), 12);
      expect(hosts).toHaveLength(2);
    }
  });
});

describe("origins that may hold on to what hung", () => {
  const [FIRST, SECOND] = ["https://scene-0.example", "https://scene-1.example"];

  it("go on to the editor, because the next compositor has to stay away from them too", () => {
    const { hosts, sent } = showing();
    hosts[0]?.options.origins.retire(FIRST as string);
    expect(sent).toContainEqual({ type: "origin-retired", origin: FIRST });
  });

  it("stay out when the editor says that a compositor before this one saw that", () => {
    const { hosts } = showing({ retired: [FIRST] });
    const { origins } = (hosts[0] as FakeHost).options;
    expect([origins.take(), origins.take()]).toEqual([SECOND, SECOND]);
  });

  it("go last where the editor says that another compositor has scenes", () => {
    const { hosts } = showing({ last: FIRST });
    const { origins } = (hosts[0] as FakeHost).options;
    expect([origins.take(), origins.take()]).toEqual([SECOND, FIRST]);
  });

  it("when none are left a scene stops, and it stays stopped without anybody trying", () => {
    const { scenes, hosts, plan, lastStatus } = showing();
    const failure = { phase: "hello", frame: 0, retrying: false } as const;
    hosts[0]?.options.onFailure?.({ ...failure, reason: "no-origin" });
    expect(lastStatus()).toMatchObject({ state: "stopped", reason: "no-origin" });
    scenes.follow(plan, 13);
    scenes.follow(plan, 14);
    expect(hosts).toHaveLength(1);
    expect(hosts[0]?.opened).toBe(1);
    expect(scenes.showsPlaceholder("a")).toBe(true);
  });
});

describe("where the objects of a scene are", () => {
  it("is only asked of the clip that wants it, and stops being asked when it does not", () => {
    const { scenes, hosts } = setup();
    scenes.follow(planOf(layer("a"), layer("b")), 12);
    scenes.handle(CONTENT);
    scenes.handle({ type: "handles", layers: ["b"] });
    expect(hosts.map(({ asked }) => asked)).toEqual([[false], [true]]);
    scenes.handle({ type: "handles", layers: [] });
    expect(hosts[1]?.asked).toEqual([true, false]);
  });

  it("is asked of several clips at a time, each on its own", () => {
    const { scenes, hosts, sent } = setup();
    scenes.follow(planOf(layer("a"), layer("b")), 12);
    scenes.handle(CONTENT);
    scenes.handle({ type: "handles", layers: ["a", "b"] });
    expect(hosts.map(({ asked }) => asked.at(-1))).toEqual([true, true]);
    hosts[0]?.options.onHandles?.(1, []);
    hosts[1]?.options.onHandles?.(1, []);
    const from = () =>
      sent.flatMap((message) => (message.type === "scene-handles" ? [message.layer] : []));
    expect(from()).toEqual(["a", "b"]);
    scenes.handle({ type: "handles", layers: ["b"] });
    expect(hosts.map(({ asked }) => asked.at(-1))).toEqual([false, true]);
    hosts[0]?.options.onHandles?.(1, []);
    expect(from()).toEqual(["a", "b"]);
  });

  it("is asked of a scene that starts after the clip wanted it", () => {
    const { scenes, hosts } = setup();
    scenes.handle({ type: "handles", layers: ["a"] });
    scenes.follow(planOf(layer("a")), 12);
    scenes.handle(CONTENT);
    expect(hosts[0]?.asked).toEqual([true]);
  });

  it("goes to the editor with the clip and the state it is of, as long as that clip wants it", () => {
    const { scenes, hosts, sent } = showing();
    scenes.handle({ type: "handles", layers: ["a"] });
    hosts[0]?.options.onHandles?.(60, [{ object: "arm" }]);
    expect(sent).toContainEqual({
      type: "scene-handles",
      layer: "a",
      revision: "r1",
      frame: 60,
      handles: [{ object: "arm" }],
    });
    scenes.handle({ type: "handles", layers: [] });
    const before = sent.length;
    hosts[0]?.options.onHandles?.(61, []);
    expect(sent).toHaveLength(before);
  });
});

describe("where the picture of a scene has something", () => {
  /** Two clips with a scene at 12 seconds, which is their frame 60, and what is said of them. */
  function asked(...layers: string[]) {
    let now = 1000;
    /** How long it takes to look at a picture. */
    let takes = 1;
    const later: { readonly run: () => void; readonly at: number }[] = [];
    const looked: unknown[] = [];
    const context = setup(
      {},
      {
        cover: (picture) => {
          looked.push(picture);
          now += takes;
          return { columns: 1, rows: 1, cells: Uint8Array.of(looked.length) };
        },
        now: () => now,
        later: (run, ms) => {
          const timer = { run, at: now + ms };
          later.push(timer);
          return () => void later.splice(later.indexOf(timer), 1);
        },
      },
    );
    const { scenes, sent } = context;
    const plan = planOf(layer("a"), layer("b"));
    scenes.follow(plan, 12);
    scenes.handle(CONTENT);
    if (layers.length > 0) scenes.handle({ type: "handles", layers });
    // That there is no picture yet is no news.
    sent.length = 0;
    return {
      ...context,
      plan,
      looked,
      setTakes: (ms: number) => (takes = ms),
      /** Time goes on, and what was to run by then runs. */
      pass: (ms: number) => {
        now += ms;
        for (const timer of later.filter(({ at }) => at <= now)) {
          later.splice(later.indexOf(timer), 1);
          timer.run();
        }
      },
      ask: (...ids: string[]) => scenes.handle({ type: "handles", layers: ids }),
      /** Which look at a picture each clip was told, with its frame. */
      covers: (id = "a") =>
        sent.flatMap((message) =>
          message.type === "scene-cover" && message.layer === id
            ? [[message.frame, message.cover?.cells[0]]]
            : [],
        ),
    };
  }

  it("is said at once of the clips that are asked, and of each picture after that", () => {
    const { hosts, ask, covers, pass, looked, sent } = asked();
    const [a, b] = hosts;
    a?.picture(60);
    b?.picture(60);
    expect(looked).toEqual([]);
    ask("a");
    expect(covers()).toEqual([[60, 1]]);
    expect(covers("b")).toEqual([]);
    expect(sent).toContainEqual(expect.objectContaining({ type: "scene-cover", revision: "r1" }));
    pass(200);
    // The same frame again, as when somebody drags something in it.
    a?.picture(60);
    expect(covers()).toEqual([
      [60, 1],
      [60, 2],
    ]);
    ask();
    pass(200);
    a?.picture(60);
    expect(covers()).toHaveLength(2);
  });

  it("does not take another look for who asks again about the same picture", () => {
    const { hosts, ask, covers, looked } = asked("a");
    hosts[0]?.picture(60);
    ask("a", "b");
    expect(covers()).toHaveLength(1);
    ask("b");
    ask("a", "b");
    expect(covers()).toEqual([
      [60, 1],
      [60, 1],
    ]);
    expect(looked).toHaveLength(1);
  });

  it("is only of the frame it is asked for, not of one from before it got there", () => {
    const { scenes, plan, hosts, covers, pass } = asked("a");
    hosts[0]?.picture(60);
    pass(200);
    scenes.follow(plan, 13);
    hosts[0]?.picture(60);
    hosts[0]?.picture(75);
    expect(covers()).toEqual([[60, 1]]);
    hosts[0]?.picture(90);
    expect(covers()).toEqual([
      [60, 1],
      [90, 2],
    ]);
  });

  it("is of what people see once it got there without a picture, as where its page is hidden", async () => {
    const { scenes, plan, hosts, covers, pass, looked } = asked("a");
    const gotThere = () => new Promise((resolve) => setTimeout(resolve));
    await gotThere();
    expect(covers()).toEqual([[60, 0]]);
    hosts[0]?.picture(60);
    expect(covers()).toEqual([
      [60, 0],
      [60, 1],
    ]);
    pass(200);
    scenes.follow(plan, 13);
    expect(covers()).toHaveLength(2);
    await gotThere();
    // The one from before stays, and needs no other look.
    expect(covers().at(-1)).toEqual([90, 1]);
    expect(looked).toHaveLength(1);
    hosts[0]?.picture(90);
    expect(covers().at(-1)).toEqual([90, 2]);
  });

  it("is of all of the frame where something stands in for a picture that never comes", async () => {
    const { scenes, sent } = setup({ stage: "plain" });
    scenes.follow(planOf(layer("a")), 12);
    scenes.handle(CONTENT);
    scenes.handle({ type: "handles", layers: ["a"] });
    await new Promise((resolve) => setTimeout(resolve));
    const cover = { columns: 1, rows: 1, cells: Uint8Array.of(255) };
    expect(sent.at(-1)).toMatchObject({ type: "scene-cover", layer: "a", frame: 60, cover });
  });

  it("comes a tenth of a second apart, each clip on its own, and the last one always comes", () => {
    const { hosts, covers, pass, looked } = asked("a", "b");
    const [a, b] = hosts;
    a?.picture(60);
    for (let step = 0; step < 9; step += 1) {
      pass(10);
      a?.picture(60);
    }
    expect(covers()).toEqual([[60, 1]]);
    b?.picture(60);
    expect(covers("b")).toEqual([[60, 2]]);
    const last = a?.picture(60);
    pass(10);
    expect(covers()).toEqual([
      [60, 1],
      [60, 3],
    ]);
    expect(looked.at(-1)).toBe(last);
    pass(1000);
    expect(covers()).toHaveLength(2);
  });

  it("comes less often where a look takes long", () => {
    const { hosts, covers, pass, setTakes } = asked("a");
    setTakes(60);
    hosts[0]?.picture(60);
    hosts[0]?.picture(60);
    pass(299);
    expect(covers()).toHaveLength(1);
    pass(1);
    expect(covers()).toHaveLength(2);
  });

  it("is not looked for while it plays, and comes once it stops", () => {
    const { scenes, plan, hosts, ask, covers, pass, looked } = asked("a");
    const [a] = hosts;
    a?.picture(60);
    a?.picture(60);
    scenes.handle({ type: "play", seconds: 12, at: 0, rate: 1, jump: true });
    // Also not the one that was to come.
    pass(200);
    a?.picture(61);
    ask("a", "b");
    a?.picture(62);
    expect(looked).toHaveLength(1);
    scenes.follow(plan, 13);
    a?.picture(90);
    scenes.handle({ type: "pause" });
    expect(covers()).toEqual([
      [60, 1],
      [90, 2],
    ]);
  });

  it("is of the picture that stayed a little ahead, as of the frame it stopped at", async () => {
    const { scenes, plan, hosts, covers, pass } = asked("a");
    const host = hosts[0] as FakeHost;
    scenes.handle({ type: "play", seconds: 12, at: 0, rate: 1, jump: true });
    host.stateful = true;
    host.position = 93;
    host.picture(93);
    pass(200);
    scenes.follow(plan, 13);
    scenes.handle({ type: "pause" });
    // Only the scene can say that it stays there.
    expect(covers()).toEqual([]);
    await Promise.resolve();
    expect(covers()).toEqual([[90, 1]]);
  });

  it("is of the code that shows, and nothing is said of a clip that is gone", () => {
    const { scenes, hosts, covers, sent, pass, timers } = asked("a");
    hosts[0]?.picture(60);
    pass(200);
    scenes.follow(planOf(layer("a", { source: source({ revision: "r2" }) })), 12);
    scenes.handle({ ...CONTENT, revision: "r2" });
    const next = hosts.at(-1) as FakeHost;
    next.picture(60);
    expect(sent.at(-1)).toMatchObject({ type: "scene-cover", revision: "r2", frame: 60 });
    next.picture(60);
    scenes.follow(planOf(), 12);
    for (const run of timers.splice(0)) run();
    const count = covers().length;
    pass(200);
    expect(covers()).toHaveLength(count);
  });

  it("is not known any more once there is no picture", async () => {
    const { hosts, covers } = asked("a");
    hosts[0]?.picture(60);
    hosts[0]?.fail({ reason: "failed", retrying: false });
    expect(covers()).toEqual([
      [60, 1],
      [60, undefined],
    ]);
    // The same once it had got there, where it is turned off.
    const off = asked("a");
    off.hosts[0]?.picture(60);
    await new Promise((resolve) => setTimeout(resolve));
    off.scenes.handle({ type: "skip", scenes: ["s@r1"] });
    expect(off.covers()).toEqual([
      [60, 1],
      [60, undefined],
    ]);
  });
});

describe("where elements of a scene are", () => {
  it("is asked of the clips it is wanted of, also of one that starts later", () => {
    const { scenes, hosts, sent } = setup();
    scenes.handle({ type: "elements", of: new Map([["b", ["title"]]]) });
    scenes.follow(planOf(layer("a"), layer("b")), 12);
    scenes.handle(CONTENT);
    expect(hosts.map(({ askedElements }) => askedElements)).toEqual([[], [["title"]]]);
    scenes.handle({ type: "elements", of: new Map([["a", ["line"]]]) });
    expect(hosts.map(({ askedElements }) => askedElements)).toEqual([[["line"]], [["title"], []]]);
    hosts[0]?.options.onElements?.(12, [{ id: "line", box: [1, 2, 3, 4] }]);
    expect(sent).toContainEqual({
      type: "scene-elements",
      layer: "a",
      revision: "r1",
      frame: 12,
      boxes: [{ id: "line", box: [1, 2, 3, 4] }],
    });
  });
});

describe("which scenes run", () => {
  it("asks for what a scene needs, once, and starts it when that came", () => {
    const { scenes, hosts, sent, asked } = setup();
    const plan = planOf(layer("a"));
    scenes.follow(plan, 12);
    scenes.follow(plan, 13);
    expect(hosts).toEqual([]);
    expect(asked()).toEqual([{ type: "needs-scene", scene: "s", revision: "r1" }]);
    expect(sent).toContainEqual({
      type: "scene-status",
      layer: "a",
      status: { state: "opening" },
    });
    scenes.handle(CONTENT);
    expect(hosts).toHaveLength(1);
    expect(hosts[0]?.opened).toBe(1);
  });

  it("asks again with the next plan when nothing came, and only then", () => {
    const { scenes, hosts, asked } = setup();
    scenes.follow(planOf(layer("a")), 12);
    scenes.follow(planOf(layer("b")), 12);
    expect(asked()).toHaveLength(2);
    scenes.handle(CONTENT);
    scenes.follow(planOf(layer("a")), 12);
    expect(asked()).toHaveLength(2);
    expect(hosts.length).toBeGreaterThan(0);
  });

  it("asks again for a scene that went and came back before anybody answered", () => {
    const { scenes, asked } = setup();
    const plan = planOf(layer("a"));
    scenes.follow(plan, 12);
    scenes.follow(planOf(), 12);
    scenes.follow(plan, 12);
    expect(asked()).toHaveLength(2);
  });

  it("gets a scene ready before its clip comes up", () => {
    const { scenes, hosts } = setup();
    scenes.handle(CONTENT);
    scenes.follow(planOf(layer("a")), 9);
    expect(hosts).toHaveLength(1);
  });

  it("leaves one alone that is far away", () => {
    const { scenes, hosts, asked } = setup();
    scenes.handle(CONTENT);
    scenes.follow(planOf(layer("a")), 5);
    scenes.follow(planOf(layer("a")), 25);
    expect(hosts).toEqual([]);
    expect(asked()).toEqual([]);
  });

  it("gives every clip a scene of its own, even of one scene", () => {
    const { scenes, hosts } = setup();
    scenes.follow(planOf(layer("a"), layer("b", { start: 11, end: 15 })), 12);
    scenes.handle(CONTENT);
    expect(hosts).toHaveLength(2);
  });

  it("sends a scene to its first frame right away, and lets it keep that", () => {
    const { scenes, hosts } = setup();
    const offset = layer("a", { offset: 2 });
    scenes.follow(planOf(offset), 9);
    scenes.handle(CONTENT);
    expect(hosts[0]?.seeks).toEqual([60]);
  });

  it("closes a scene a while after its clip went, and not on the way back", () => {
    const { scenes, hosts, timers, plan, lastStatus } = showing();
    scenes.follow(plan, 25);
    expect(timers).toHaveLength(1);
    scenes.follow(plan, 12);
    expect(timers).toHaveLength(0);
    expect(hosts[0]?.closed).toBe(false);
    scenes.follow(plan, 25);
    timers[0]?.();
    expect(hosts[0]?.closed).toBe(true);
    expect(lastStatus()).toEqual({ state: "closed" });
  });

  it("stops a scene as its clip goes, the one that is to take over as well", () => {
    const { scenes, hosts, plan } = showing();
    scenes.handle({ type: "play", seconds: 12, at: 1000, rate: 1, jump: true });
    // More of the same scene came: a new run gets ready next to the one that shows.
    scenes.handle({ ...CONTENT, more: true });
    expect(hosts).toHaveLength(2);
    expect(hosts.map(({ pauses }) => pauses)).toEqual([0, 0]);
    scenes.follow(plan, 25);
    expect(hosts.map(({ pauses }) => pauses)).toEqual([1, 1]);
    expect(hosts.map(({ closed }) => closed)).toEqual([false, false]);
  });

  it("asks nothing of a scene while its clip is away, and all of it when that comes back", () => {
    const { scenes, hosts, plan } = showing();
    const [host] = hosts;
    scenes.handle({ type: "play", seconds: 12, at: 1000, rate: 1, jump: true });
    scenes.follow(plan, 25);
    const [seeks, plays, values] = [host?.seeks.length, host?.plays.length, host?.values.length];
    const changed = planOf(layer("a", { content: { "o.x": 3 } }));
    scenes.follow(changed, 26, changed);
    scenes.handle({ type: "pause" });
    scenes.follow(changed, 27, changed);
    expect(host?.seeks).toHaveLength(seeks as number);
    expect(host?.plays).toHaveLength(plays as number);
    expect(host?.values).toHaveLength(values as number);
    scenes.handle({ type: "play", seconds: 13, at: 2000, rate: 1, jump: false });
    expect(host?.seeks.at(-1)).toBe(90);
    expect(host?.plays.at(-1)).toMatchObject({ frame: 90, at: 2000 });
    expect(host?.values.at(-1)).toEqual({ "o.x": 3 });
    expect(hosts).toHaveLength(1);
  });

  it("gets what changed while its clip was away before it goes anywhere", () => {
    const { scenes, hosts, plan } = showing();
    const [host] = hosts as [FakeHost];
    scenes.follow(plan, 25);
    const order: string[] = [];
    const note = (name: "time" | "channels" | "resolution" | "seek") => {
      const tell = host[name].bind(host) as (...given: unknown[]) => unknown;
      Object.assign(host, {
        [name]: (...given: unknown[]) => {
          order.push(name);
          return tell(...given);
        },
      });
    };
    for (const name of ["time", "channels", "resolution", "seek"] as const) note(name);
    const time = { zero: 10, direction: 1, speed: 2 } as const;
    const changed = {
      ...planOf(layer("a", { content: { "o.x": 3 }, time })),
      width: plan.width / 2,
      height: plan.height / 2,
    };
    scenes.follow(changed, 13);
    expect(order).toEqual(["time", "channels", "resolution", "seek"]);
    expect(host.values.at(-1)).toEqual({ "o.x": 3 });
  });

  it("makes no more pictures for playing it backwards once its clip went", async () => {
    const { scenes, hosts } = setup({}, { budget: () => new FrameBudget(1e9) });
    const time = { zero: 10, direction: -1, speed: 1 } as const;
    const plan = planOf(layer("a", { time }));
    scenes.follow(plan, 12);
    scenes.handle(CONTENT);
    const [host] = hosts as [FakeHost];
    host.stateful = true;
    scenes.handle({ type: "play", seconds: 12, at: 1000, rate: 1, jump: true });
    host.position = host.seeks.at(-1);
    const steps: PromiseWithResolvers<boolean>[] = [];
    host.seek = (frame) => {
      host.seeks.push(frame);
      steps.push(Promise.withResolvers<boolean>());
      return (steps.at(-1) as PromiseWithResolvers<boolean>).promise;
    };
    const step = async () => {
      steps.at(-1)?.resolve(true);
      for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
    };
    scenes.follow(plan, 12.1);
    const before = host.seeks.length;
    await step();
    expect(host.seeks.length).toBe(before + 1);
    scenes.follow(plan, 25);
    await step();
    scenes.follow(plan, 25.1);
    await step();
    expect(host.seeks.length).toBe(before + 1);
    expect(host.pauses).toBe(1);
  });

  it("goes on with both of its runs when the clip comes back", () => {
    const { scenes, hosts, plan } = showing();
    scenes.handle({ ...CONTENT, more: true });
    scenes.handle({ type: "play", seconds: 12, at: 1000, rate: 1, jump: true });
    scenes.follow(plan, 25);
    const before = hosts.map(({ plays }) => plays.length);
    scenes.follow(plan, 14);
    expect(hosts.map(({ seeks }) => seeks.at(-1))).toEqual([120, 120]);
    expect(hosts.map(({ plays }) => plays.length)).toEqual(before.map((count) => count + 1));
  });

  it("does not stack up timers while the clip stays away", () => {
    const { scenes, timers, plan } = showing();
    scenes.follow(plan, 25);
    scenes.follow(plan, 26);
    scenes.follow(plan, 27);
    expect(timers).toHaveLength(1);
  });

  it("lets go of what a clip that is gone needed", () => {
    const { scenes, asked } = showing();
    scenes.follow(planOf(), 12);
    scenes.follow(planOf(layer("a")), 12);
    // It stayed running, so nothing is needed: the second clip of it would have to ask again.
    scenes.follow(planOf(layer("a"), layer("b")), 12);
    expect(asked()).toHaveLength(2);
  });

  it("runs nothing before it knows where", () => {
    const hosts: unknown[] = [];
    const scenes = new SceneLayers({
      mount: {} as HTMLElement,
      runtime: () => new Blob([]),
      send: () => {},
      redraw: () => {},
      makeHost: (options) => {
        hosts.push(options);
        return new FakeHost(options);
      },
    });
    scenes.follow(planOf(layer("a")), 12);
    scenes.handle(CONTENT);
    expect(hosts).toEqual([]);
  });
});

describe("what a scene gets", () => {
  it("is what the editor sent, and its frame rate, seed and view", () => {
    const { hosts } = showing();
    const { load } = (hosts[0] as FakeHost).options;
    expect(load).toMatchObject({
      entry: "scenes/s/index.html",
      fps: { num: 30, den: 1 },
      seed: 1,
      view: { width: 1920, height: 1080, pixelRatio: 1, format: "f", language: "zh-CN" },
    });
    expect(load.files).toBe(CONTENT.files);
  });

  it("is a plain page for development, when somebody says so", () => {
    const { hosts } = showing({ stage: "plain" });
    expect(hosts[0]?.options.stage).toBe("plain");
  });

  it("keeps every frame on the screen, without covering the pixel of another", () => {
    const { scenes, hosts } = setup();
    scenes.follow(
      planOf(...Array.from({ length: 4 }, (_, index) => layer(`c${index}`, { start: 10 }))),
      12,
    );
    scenes.handle(CONTENT);
    const placed = hosts.map(({ options }) => {
      const frame = { style: {} } as HTMLIFrameElement;
      options.place(frame);
      return frame.style;
    });
    expect(placed[0]).toMatchObject({ position: "fixed", width: "1920px", height: "1080px" });
    const places = placed.map(({ left, top }) => `${left} ${top}`);
    expect(new Set(places).size).toBe(4);
    // On a diagonal: going right goes up, so what starts further right stays clear of the rest.
    expect(placed[0]?.left).toBe("calc(100vw - 1px)");
    expect(placed[1]?.left).toBe("calc(100vw - 2px)");
    expect(placed[0]?.top).toBe("calc(100vh - 16px)");
    expect(placed[1]?.top).toBe("calc(100vh - 15px)");
    expect(placed.map(({ opacity }) => opacity)).toEqual(placed.map(() => "0.01"));
  });
});

describe("following the time", () => {
  it("sends a paused scene to the frame of the playhead, once", () => {
    const { scenes, hosts, plan } = showing();
    scenes.follow(plan, 11);
    scenes.follow(plan, 11);
    expect(hosts[0]?.seeks).toEqual([60, 30]);
  });

  it("counts on the clock of the clip", () => {
    const { scenes, hosts } = setup();
    const plan = planOf(layer("a", { offset: 1 }));
    scenes.follow(plan, 11);
    scenes.handle(CONTENT);
    expect(hosts[0]?.seeks).toEqual([60]);
  });

  it("knows where its clip ends on that clock, and follows when that moves", () => {
    const { scenes, hosts } = setup();
    scenes.follow(planOf(layer("a", { offset: 2 })), 12);
    scenes.handle(CONTENT);
    expect(hosts[0]?.options.load.duration).toBe(12);
    scenes.follow(planOf(layer("a", { offset: 2, end: 25 })), 12);
    expect(hosts[0]?.durations.at(-1)).toBe(17);
    expect(hosts).toHaveLength(1);
  });

  it("knows the last moment of itself that a clip with a speed gets to", () => {
    const { scenes, hosts } = setup();
    const time = { zero: 2, direction: 1 as const, speed: 0.5 };
    scenes.follow(planOf(layer("a", { time })), 12);
    scenes.handle(CONTENT);
    expect(hosts[0]?.options.load.duration).toBe(7);
    scenes.follow(planOf(layer("a", { time: { ...time, zero: 9, direction: -1 } })), 12);
    expect(hosts[0]?.durations.at(-1)).toBe(9);
  });

  it("ends where it starts over, when it gets that far", () => {
    const { scenes, hosts } = setup();
    const time = { zero: 0, direction: 1 as const, speed: 1, loop: 4 };
    scenes.follow(planOf(layer("a", { time })), 12);
    scenes.handle(CONTENT);
    expect(hosts[0]?.options.load.duration).toBe(4);
    scenes.follow(planOf(layer("a", { time, end: 13 })), 12);
    expect(hosts[0]?.durations.at(-1)).toBe(3);
  });

  it("goes by where the whole clip ended, for the part before a cut", () => {
    const { scenes, hosts } = setup();
    scenes.follow(planOf(layer("a", { offset: 2 })), 12);
    scenes.handle(CONTENT);
    scenes.follow(planOf(layer("a", { offset: 2, end: 14, sourceEnd: 12 })), 12);
    expect(hosts[0]?.durations.at(-1)).toBe(12);
    expect(hosts).toHaveLength(1);
  });

  it("goes back like it goes forward", () => {
    const { scenes, hosts, plan } = showing();
    scenes.follow(plan, 15);
    scenes.follow(plan, 11);
    expect(hosts[0]?.seeks).toEqual([60, 150, 30]);
  });

  it("does not ask for every frame while it follows the time by itself", () => {
    const { scenes, hosts, plan } = showing();
    scenes.handle({ type: "play", seconds: 12, at: 1000, rate: 1, jump: true });
    const before = hosts[0]?.seeks.length;
    scenes.follow(plan, 12.5);
    scenes.follow(plan, 13);
    expect(hosts[0]?.seeks.length).toBe(before);
    expect(hosts[0]?.plays).toHaveLength(1);
  });

  it("starts over where the clip loops, and goes on by itself from there", () => {
    const { scenes, hosts } = setup();
    const time = { zero: 0, direction: 1 as const, speed: 1, loop: 2 };
    const plan = planOf(layer("a", { time }));
    scenes.handle(CONTENT);
    scenes.follow(plan, 10);
    hosts[0]?.ready();
    scenes.handle({ type: "play", seconds: 11, at: 1000, rate: 1, jump: true });
    expect(hosts[0]?.seeks.at(-1)).toBe(30);
    scenes.follow(plan, 11.9);
    expect(hosts[0]?.plays).toHaveLength(1);
    expect(hosts[0]?.plays[0]).toMatchObject({ frame: 30, time: { clock: 0, end: 2 } });
    // Its end came by: from the start again, by the same base.
    scenes.follow(plan, 12.1);
    expect(hosts[0]?.seeks.at(-1)).toBe(3);
    expect(hosts[0]?.plays).toHaveLength(2);
    expect(hosts[0]?.plays[1]).toMatchObject({
      frame: 30,
      at: 1000,
      time: { map: { zero: -2, speed: 1 }, end: 2 },
    });
    scenes.follow(plan, 13);
    expect(hosts[0]?.plays).toHaveLength(2);
    // A correction of the time is for where it is by then.
    scenes.handle({ type: "play", seconds: 13, at: 3000, rate: 1, jump: false });
    expect(hosts[0]?.plays[2]).toMatchObject({ frame: 90, at: 3000, time: { map: { zero: -2 } } });
  });

  it("a correction only corrects", () => {
    const { scenes, hosts } = showing();
    scenes.handle({ type: "play", seconds: 12, at: 1000, rate: 1, jump: true });
    const before = hosts[0]?.seeks.length;
    scenes.handle({ type: "play", seconds: 13, at: 2000, rate: 1, jump: false });
    expect(hosts[0]?.seeks.length).toBe(before);
    expect(hosts[0]?.plays).toHaveLength(2);
  });

  it("a jump back while playing goes there first: time only goes forward by itself", () => {
    const { scenes, hosts } = showing();
    scenes.handle({ type: "play", seconds: 15, at: 1000, rate: 1, jump: true });
    scenes.handle({ type: "play", seconds: 11, at: 2000, rate: 1, jump: true });
    expect(hosts[0]?.seeks.at(-1)).toBe(30);
    expect(hosts[0]?.plays.at(-1)).toMatchObject({ frame: 30, at: 2000 });
  });

  it("goes to where the playhead stopped when playing ends", () => {
    const { scenes, hosts, plan } = showing();
    scenes.handle({ type: "play", seconds: 12, at: 1000, rate: 1, jump: true });
    scenes.follow(plan, 13);
    scenes.handle({ type: "pause" });
    expect(hosts[0]?.pauses).toBe(1);
    expect(hosts[0]?.seeks.at(-1)).toBe(90);
  });

  it("goes along with playing when it was started later", () => {
    const { scenes, hosts } = setup();
    const plan = planOf(layer("a"));
    scenes.handle(CONTENT);
    // Further away than a scene gets started for.
    scenes.follow(plan, 3);
    scenes.handle({ type: "play", seconds: 3, at: 1000, rate: 1, jump: true });
    expect(hosts).toHaveLength(0);
    scenes.follow(plan, 9);
    expect(hosts[0]?.seeks).toEqual([0]);
    expect(hosts[0]?.plays[0]).toMatchObject({ frame: 0, at: 8000 });
  });

  it("goes along when the clip moves while it plays: time only goes forward by itself", () => {
    const { scenes, hosts, plan } = showing();
    scenes.handle({ type: "play", seconds: 12, at: 1000, rate: 1, jump: true });
    const later = planOf({ ...(plan.layers[0] as RenderLayer), start: 11, end: 21 });
    scenes.follow(later, 12);
    expect(hosts[0]?.seeks.at(-1)).toBe(30);
    expect(hosts[0]?.plays.at(-1)).toMatchObject({ frame: 30 });
  });

  it("leaves a scene past its clip out of playing", () => {
    const { scenes, hosts, plan } = showing();
    scenes.follow(plan, 25);
    scenes.handle({ type: "play", seconds: 25, at: 1000, rate: 1, jump: true });
    expect(hosts[0]?.plays).toEqual([]);
  });

  it("picks playing up again when the clip came back", () => {
    const { scenes, hosts, plan } = showing();
    scenes.handle({ type: "play", seconds: 25, at: 1000, rate: 1, jump: true });
    scenes.follow(plan, 25);
    const before = hosts[0]?.plays.length ?? 0;
    scenes.handle({ type: "play", seconds: 12, at: 2000, rate: 1, jump: true });
    expect(hosts[0]?.plays.length).toBeGreaterThan(before);
    expect(hosts[0]?.plays.at(-1)).toMatchObject({ frame: 60, at: 2000 });
  });
});

describe("a scene that a join has show past its clip", () => {
  /** Shown from eight seconds on, two before its clip, and two after its end. */
  const joined = (extra: Partial<RenderLayer> = {}) =>
    layer("a", { shows: { from: 8, to: 22 }, ...extra });

  it("runs from then on, on the first frame until its clock reads zero", () => {
    const { scenes, hosts } = setup();
    scenes.follow(planOf(joined()), 8.5);
    scenes.handle(CONTENT);
    expect(hosts).toHaveLength(1);
    expect(hosts[0]?.seeks).toEqual([0]);
  });

  it("goes on after its end on its own clock", () => {
    const { scenes, hosts } = setup();
    const plan = planOf(joined());
    scenes.follow(plan, 21);
    scenes.handle(CONTENT);
    expect(hosts[0]?.seeks).toEqual([330]);
    scenes.follow(plan, 21.5);
    expect(hosts[0]?.seeks).toEqual([330, 345]);
    // Past the join it stops where it is.
    scenes.follow(plan, 23);
    expect(hosts[0]?.seeks).toEqual([330, 345]);
  });

  it("is made ready before it shows, by when it shows first", () => {
    const { scenes, hosts } = setup();
    scenes.handle(CONTENT);
    scenes.follow(planOf(joined()), 7);
    expect(hosts).toHaveLength(1);
  });

  it("waits for the first frame of its clock while time goes on by itself", () => {
    const base = baseFor(joined(), planOf(), { seconds: 8, at: 1000, rate: 1, jump: false });
    // It shows from 8 seconds on, and its clock reads zero at 10: its first frame until then.
    expect(base).toMatchObject({ frame: 0, at: 3000 });
  });
});

describe("frames and time", () => {
  const fps = { num: 30, den: 1 };

  it("a moment belongs to the frame it is in", () => {
    expect(frameOf(0, fps)).toBe(0);
    expect(frameOf(0.5, fps)).toBe(15);
    expect(frameOf(0.51, fps)).toBe(15);
  });

  it("a moment that is a frame is that frame, whatever floats make of it", () => {
    for (let frame = 0; frame < 2000; frame += 1) {
      expect(frameOf(frame / 30, fps)).toBe(frame);
    }
    const ntsc = { num: 30000, den: 1001 };
    for (let frame = 0; frame < 2000; frame += 1) {
      expect(frameOf((frame * 1001) / 30000, ntsc)).toBe(frame);
    }
  });

  it("there is no frame before the first one", () => {
    expect(frameOf(-1, fps)).toBe(0);
  });

  it("a time base starts on the frame, not in between", () => {
    const base = baseFor(layer("a"), planOf(), { seconds: 12.51, at: 1000, rate: 1, jump: false });
    expect(base.frame).toBe(75);
    // 75 frames are 12.5 seconds in, so that was 10 ms before the moment it says.
    expect(base.at).toBeCloseTo(990);
  });

  it("a clip with a speed tells its scene, and the frames of the base are its own", () => {
    const time = { zero: 2, direction: 1 as const, speed: 0.5 };
    const slow = layer("a", { time, offset: 1 });
    const base = baseFor(slow, planOf(), { seconds: 12, at: 1000, rate: 1, jump: false });
    expect(base).toEqual({ frame: 60, at: 1000, rate: 1, time: { map: time, clock: 1 } });
  });

  it("a scene goes no further than the last frame that is going to show, in frames of its base", () => {
    const at = { seconds: 12, at: 1000, rate: 1, jump: false, until: 14 + 29 / 30 };
    expect(baseFor(layer("a"), planOf(), at)).toEqual({ frame: 60, at: 1000, rate: 1, last: 149 });
    const time = { zero: 2, direction: 1 as const, speed: 0.5 };
    const slow = layer("a", { time, offset: 1 });
    expect(baseFor(slow, planOf(), at)).toMatchObject({ frame: 60, last: 149, time: { clock: 1 } });
    // One that comes only after that waits for something that does not come.
    const late = baseFor(layer("b", { start: 16 }), planOf(), at);
    expect(late.last).toBeLessThanOrEqual(late.frame);
  });

  it("a clip that has not started waits for its first frame", () => {
    const base = baseFor(layer("a"), planOf(), { seconds: 8, at: 1000, rate: 1, jump: false });
    expect(base).toMatchObject({ frame: 0, at: 3000 });
  });
});

describe("the view of a scene", () => {
  it("is the clip box, in the units of the world", () => {
    const channels = { "transform.width": { kind: "still", value: 640 } } as never;
    const view = viewOf(layer("a", { channels }), planOf());
    expect(view).toMatchObject({ width: 640, height: 360, pixelRatio: 1 });
  });

  it("has as many pixels as the output, whatever the resolution", () => {
    const plan = { ...planOf(), width: 3840, height: 2160 };
    expect(viewOf(layer("a"), plan)).toMatchObject({ width: 1920, height: 1080, pixelRatio: 2 });
    const small = { ...planOf(), width: 1280, height: 720 };
    expect(viewOf(layer("a"), small).pixelRatio).toBeCloseTo(2 / 3);
  });

  it("does not ask for a canvas that cannot be, whatever a clip says", () => {
    const channels = { "transform.width": { kind: "still", value: 1e7 } } as never;
    const { width, pixelRatio } = viewOf(layer("a", { channels }), planOf());
    expect(width * pixelRatio).toBeLessThanOrEqual(8192);
  });

  it("always has a size, or a scene would wait for one for ever", () => {
    const channels = {
      "transform.width": { kind: "still", value: 0 },
      "transform.height": { kind: "still", value: 0 },
    } as never;
    expect(viewOf(layer("a", { channels }), planOf())).toMatchObject({ width: 1, height: 1 });
  });
});

it("has a scene send its pictures from memory where that was asked for, and only there", () => {
  expect(showing().hosts[0]?.options.load).not.toHaveProperty("inMemory");
  expect(showing({ picturesInMemory: true }).hosts[0]?.options.load).toHaveProperty(
    "inMemory",
    true,
  );
});

describe("how sharp a scene is captured", () => {
  const FULL = { width: 1920, height: 1080 };
  const at = (plan: RenderPlan, scale: number): RenderPlan => ({
    ...plan,
    width: 1920 * scale,
    height: 1080 * scale,
  });

  it("changes while it runs, and its code sees the size of the export all along", () => {
    const { scenes, hosts, plan } = showing();
    expect(hosts[0]?.options.load).toMatchObject({ view: { pixelRatio: 1 }, capture: 1 });
    for (const scale of [0.5, 0.25, 1]) scenes.follow(at(plan, scale), 12, undefined, FULL);
    expect(hosts).toHaveLength(1);
    expect(hosts[0]?.resolutions).toEqual([0.5, 0.25, 1]);
    scenes.follow(plan, 13, undefined, FULL);
    expect(hosts[0]?.resolutions).toHaveLength(3);
  });

  it("is what the plan has when it starts, with the ratio of the whole picture", () => {
    const { scenes, hosts } = setup();
    scenes.handle(CONTENT);
    scenes.follow(at(planOf(layer("a")), 0.25), 12, undefined, FULL);
    expect(hosts[0]?.options.load).toMatchObject({ view: { pixelRatio: 1 }, capture: 0.25 });
    expect(hosts[0]?.resolutions).toEqual([]);
  });

  it("goes by the camera of the plan, and the ratio by the one of the export", () => {
    const { scenes, hosts } = setup();
    scenes.handle(CONTENT);
    const close = { ...planOf(layer("a")), camera: { "camera.zoom": { kind: "still", value: 4 } } };
    scenes.follow(close as RenderPlan, 12, undefined, { ...FULL, camera: {} });
    expect(hosts[0]?.options.load).toMatchObject({ view: { pixelRatio: 1 }, capture: 4 });
  });

  it("does start over for an export of another size, which code can tell", () => {
    const { scenes, hosts, plan } = showing();
    scenes.follow(at(plan, 2), 12);
    expect(hosts).toHaveLength(2);
    expect(hosts[1]?.options.load).toMatchObject({ view: { pixelRatio: 2 }, capture: 2 });
  });

  it("also changes for the one that is on its way to take over", () => {
    const { scenes, hosts, plan } = showing();
    const changed = planOf(layer("a", { source: source({ revision: "r2" }) }));
    scenes.follow(changed, 12, undefined, FULL);
    scenes.handle({ ...CONTENT, revision: "r2" });
    scenes.follow(at(changed, 0.5), 12, undefined, FULL);
    expect(plan).not.toBe(changed);
    expect(hosts.map(({ resolutions }) => resolutions)).toEqual([[0.5], [0.5]]);
  });

  it("shows the picture there is until one with the new pixels comes", () => {
    const { scenes, hosts, plan } = showing();
    const old = hosts[0]?.picture(60);
    scenes.follow(at(plan, 0.5), 12, undefined, FULL);
    expect(scenes.pictureOf("a")?.image).toBe(old);
    const sharp = hosts[0]?.picture(60);
    expect(scenes.pictureOf("a")?.image).toBe(sharp);
  });

  it("does not go back to a picture with the old pixels that comes late", () => {
    const { scenes, hosts, plan } = showing();
    scenes.follow(at(plan, 0.5), 12, undefined, FULL);
    const now = hosts[0]?.picture(60, 0.5);
    const late = hosts[0]?.picture(60, 1);
    expect(late?.closed).toBe(true);
    expect(now?.closed).toBe(false);
    expect(scenes.pictureOf("a")?.image).toBe(now);
  });

  it("counts for the picture of one frame: the same frame with other pixels is not it", async () => {
    const { scenes, hosts, plan } = showing();
    hosts[0]?.picture(60);
    scenes.follow(at(plan, 0.5), 12, undefined, FULL);
    const exact = scenes.exactPicture("a");
    let done = false;
    void exact.then(() => (done = true));
    hosts[0]?.picture(60, 1);
    await Promise.resolve();
    await Promise.resolve();
    expect(done).toBe(false);
    const wanted = hosts[0]?.picture(60, 0.5);
    expect((await exact).image).toBe(wanted);
  });

  it("does not wait for another picture where the pixels come out the same", async () => {
    const { scenes, hosts, plan } = showing();
    const image = hosts[0]?.picture(60);
    scenes.follow({ ...plan, height: 1080.1 }, 12, undefined, FULL);
    expect((await scenes.exactPicture("a")).image).toBe(image);
  });
});

describe("what a scene looks like", () => {
  it("is the newest picture, and the one before it goes", () => {
    const { scenes, hosts, redraw } = showing();
    const first = hosts[0]?.picture(1);
    const second = hosts[0]?.picture(2);
    expect(first?.closed).toBe(true);
    expect(second?.closed).toBe(false);
    expect(redraw).toHaveBeenCalledTimes(2);
    expect(scenes.pictureOf("a")?.image).toBe(second);
  });

  it("a picture being drawn stays until that is done", () => {
    const { scenes, hosts } = showing();
    const first = hosts[0]?.picture(1);
    const held = scenes.pictureOf("a");
    hosts[0]?.picture(2);
    expect(first?.closed).toBe(false);
    held?.release();
    expect(first?.closed).toBe(true);
  });

  it("the same picture can be drawn again", () => {
    const { scenes, hosts } = showing();
    const image = hosts[0]?.picture(1);
    scenes.pictureOf("a")?.release();
    scenes.pictureOf("a")?.release();
    expect(image?.closed).toBe(false);
  });

  it("goes when the clip goes", () => {
    const { scenes, hosts, timers, plan } = showing();
    const image = hosts[0]?.picture(1);
    scenes.follow(plan, 25);
    timers[0]?.();
    expect(image?.closed).toBe(true);
    expect(scenes.pictureOf("a")).toBeUndefined();
  });

  it("is nothing while a scene is on its way", () => {
    const { scenes } = showing();
    expect(scenes.pictureOf("a")).toBeUndefined();
    expect(scenes.showsPlaceholder("a")).toBe(false);
  });

  it("counts as ready with the first picture, also after a hang", () => {
    const { hosts, lastStatus } = showing();
    hosts[0]?.fail({ retrying: true, reason: "silent" });
    expect(lastStatus()).toMatchObject({ state: "retrying", reason: "silent" });
    hosts[0]?.picture(1);
    expect(lastStatus()).toEqual({ state: "ready" });
  });
});

describe("a project that changed", () => {
  const newer = () => planOf(layer("a", { source: source({ revision: "r2" }) }));
  const content = { ...CONTENT, revision: "r2" };

  /** It runs, and a new state of it came. */
  function changed() {
    const context = showing();
    context.hosts[0]?.ready();
    context.hosts[0]?.picture(1);
    context.scenes.follow(newer(), 12);
    context.scenes.handle(content);
    return context;
  }

  it("starts the new one next to the old one, somewhere else", () => {
    const { hosts } = changed();
    expect(hosts).toHaveLength(2);
    expect(hosts[0]?.closed).toBe(false);
    expect(hosts[1]?.options.avoid).toBe(hosts[0]?.origin);
    expect(hosts[1]?.seeks).toEqual([60]);
  });

  it("keeps showing the old picture until the new one has a picture", () => {
    const { scenes, hosts } = changed();
    expect(scenes.pictureOf("a")).toBeDefined();
    hosts[1]?.ready();
    expect(hosts[0]?.closed).toBe(false);
    const image = hosts[1]?.picture(60);
    expect(hosts[0]?.closed).toBe(true);
    expect(scenes.pictureOf("a")?.image).toBe(image);
  });

  it("a picture that comes late from the old one is not used", () => {
    const { scenes, hosts } = changed();
    hosts[1]?.picture(60);
    const late = hosts[0]?.picture(61);
    expect(late?.closed).toBe(true);
    expect(scenes.pictureOf("a")?.image).not.toBe(late);
  });

  it("taken back while the new one starts, the new one does not take over", () => {
    const { scenes, hosts, plan } = changed();
    scenes.follow(plan, 12);
    expect(hosts[1]?.closed).toBe(true);
    hosts[1]?.picture(60);
    expect(hosts[0]?.closed).toBe(false);
    expect(hosts).toHaveLength(2);
  });

  const withLogo = { assets: new Map([["logo", new Blob(["x"])]]), more: true } as const;

  it("starts over what runs when more of the same scene comes, an asset that came back", () => {
    const { scenes, hosts } = showing();
    hosts[0]?.ready();
    hosts[0]?.picture(1);
    scenes.handle({ ...CONTENT, ...withLogo });
    expect(hosts).toHaveLength(2);
    expect(hosts[1]?.options.load.assets.has("logo")).toBe(true);
    hosts[1]?.picture(60);
    expect(hosts[0]?.closed).toBe(true);
  });

  it("starts over nothing for a second answer: a new plan asked again before the first one came", () => {
    const { scenes, hosts, asked } = setup();
    scenes.follow(planOf(layer("a")), 12);
    scenes.follow(planOf(layer("a")), 12);
    expect(asked()).toHaveLength(2);
    scenes.handle(CONTENT);
    scenes.handle({ ...CONTENT });
    expect(hosts).toHaveLength(1);
    hosts[0]?.picture(60);
    scenes.handle({ ...CONTENT });
    expect(hosts).toHaveLength(1);
  });

  it("keeps the asset that came back when an answer from before that comes behind", () => {
    const { scenes, hosts } = showing();
    scenes.handle({ ...CONTENT, ...withLogo });
    scenes.handle(CONTENT);
    expect(hosts).toHaveLength(2);
    scenes.follow(planOf(layer("a"), layer("b")), 12);
    expect(hosts).toHaveLength(3);
    expect(hosts[2]?.options.load.assets.has("logo")).toBe(true);
  });

  it("starts over what stopped for want of an asset, and that is over once it shows", () => {
    const { scenes, hosts, plan, lastStatus, statuses } = showing();
    hosts[0]?.fail({ reason: "failed", message: "No logo" });
    scenes.handle({ ...CONTENT, ...withLogo });
    expect(hosts).toHaveLength(2);
    hosts[1]?.picture(60);
    const count = statuses().length;
    scenes.follow(plan, 13);
    hosts[1]?.picture(65);
    expect(lastStatus()).toEqual({ state: "ready" });
    expect(statuses()).toHaveLength(count);
  });

  it("starts over the update that stopped for want of an asset, and not what shows meanwhile", () => {
    const { scenes, hosts, lastStatus, lastRan, statuses } = changed();
    hosts[1]?.fail({ reason: "failed", message: "No logo" });
    scenes.handle({ ...content, ...withLogo });
    expect(hosts).toHaveLength(3);
    hosts[2]?.picture(60);
    expect(hosts[0]?.closed).toBe(true);
    expect(lastStatus()).toEqual({ state: "ready" });
    expect(lastRan()).toBe("r2");
    const count = statuses().length;
    scenes.follow(newer(), 13);
    hosts[2]?.picture(65);
    expect(statuses()).toHaveLength(count);
    expect(hosts).toHaveLength(3);
  });

  it("keeps up with changes that come one after the other", () => {
    const { scenes, hosts } = changed();
    const third = planOf(layer("a", { source: source({ revision: "r3" }) }));
    scenes.follow(third, 12);
    scenes.handle({ ...CONTENT, revision: "r3" });
    expect(hosts).toHaveLength(3);
    expect(hosts[1]?.closed).toBe(true);
    expect(hosts[0]?.closed).toBe(false);
  });

  it("does not start anything new for what scenes do not see", () => {
    const { scenes, hosts, plan } = showing();
    const moved = planOf({ ...(plan.layers[0] as RenderLayer), start: 11, end: 21 });
    scenes.follow(moved, 12);
    expect(hosts).toHaveLength(1);
    expect(hosts[0]?.seeks).toEqual([60, 30]);
  });

  const box = (width: number, height: number) => ({
    channels: {
      "transform.width": { kind: "still", value: width },
      "transform.height": { kind: "still", value: height },
    },
  });

  it.each([
    ["the width of its box", box(800, 1080)],
    ["the height of its box", box(1920, 800)],
    ["the file it starts with", { source: source({ entry: "scenes/s/other.html" }) }],
  ])("starts over for %s", (_, changes) => {
    const { scenes, hosts } = setup();
    scenes.handle(CONTENT);
    scenes.follow(planOf(layer("a", box(1920, 1080) as never)), 12);
    expect(hosts).toHaveLength(1);
    scenes.follow(planOf(layer("a", changes as never)), 12);
    expect(hosts).toHaveLength(2);
  });

  it("starts over for another resolution", () => {
    const { scenes, hosts, plan } = showing();
    scenes.follow({ ...plan, width: 1280, height: 720 }, 12);
    expect(hosts).toHaveLength(2);
  });

  it("an update that fails leaves the last picture, and says so", () => {
    const { scenes, hosts, lastStatus, sent } = changed();
    const before = scenes.pictureOf("a");
    before?.release();
    hosts[1]?.fail({ reason: "failed", message: "SyntaxError" });
    expect(lastStatus()).toMatchObject({
      state: "stopped",
      reason: "failed",
      message: "SyntaxError",
    });
    expect(scenes.pictureOf("a")?.image).toBe(before?.image);
    expect(hosts[0]?.closed).toBe(false);
    const count = sent.length;
    scenes.follow(newer(), 12);
    expect(hosts).toHaveLength(2);
    expect(sent.length).toBe(count);
  });

  it("an update that fails goes on being said while the one before goes on showing", () => {
    const { scenes, hosts, lastStatus, sent } = changed();
    hosts[1]?.fail({ reason: "failed", message: "SyntaxError" });
    const count = sent.length;
    for (const second of [13, 14]) {
      scenes.follow(newer(), second);
      hosts[0]?.picture(second * 5);
    }
    expect(sent).toHaveLength(count);
    expect(lastStatus()).toMatchObject({ state: "stopped", message: "SyntaxError" });
  });

  it("an update that is known to hang goes on being said while the one before shows", () => {
    const { scenes, hosts, lastStatus, lastRan, statuses } = changed();
    const other = layer("b", { source: source({ revision: "r3" }) });
    scenes.follow(planOf(...newer().layers, other), 12);
    scenes.handle({ ...CONTENT, revision: "r3" });
    hosts[2]?.fail({ reason: "silent" });
    const both = planOf(layer("a", { source: source({ revision: "r3" }) }), other);
    scenes.follow(both, 13);
    const count = statuses().length;
    hosts[0]?.picture(65);
    scenes.follow(both, 14);
    expect(statuses()).toHaveLength(count);
    expect(lastStatus()).toMatchObject({ state: "stopped", reason: "silent" });
    // It never ran for this clip.
    expect(lastRan()).toBeUndefined();
  });

  it("an update that failed is over once it is taken back, also where nothing moves", () => {
    const { scenes, hosts, plan, lastStatus, lastRan } = changed();
    hosts[1]?.fail({ reason: "failed", message: "SyntaxError" });
    scenes.follow(plan, 12);
    expect(lastStatus()).toEqual({ state: "ready" });
    expect(lastRan()).toBe("r1");
    expect(hosts).toHaveLength(2);
  });

  it("an update that takes over says so, though all was fine before", () => {
    const { hosts, lastStatus, lastRan, statuses } = changed();
    expect(lastRan()).toBe("r1");
    const count = statuses().length;
    hosts[1]?.picture(60);
    hosts[1]?.picture(61);
    expect(statuses()).toHaveLength(count + 1);
    expect(lastStatus()).toEqual({ state: "ready" });
    expect(lastRan()).toBe("r2");
  });

  describe("with code that does not parse", () => {
    const parse: SceneProblem = {
      kind: "error",
      message: "SyntaxError: Unexpected token '}'",
      file: "scenes/s/a.js",
      line: 2,
      frame: 0,
    };

    it("stays with the picture that worked, and says why", () => {
      const { scenes, hosts, lastStatus, sent } = changed();
      const before = scenes.pictureOf("a");
      before?.release();
      hosts[1]?.options.onProblem?.(parse);
      expect(hosts[1]?.closed).toBe(true);
      expect(hosts[0]?.closed).toBe(false);
      expect(scenes.pictureOf("a")?.image).toBe(before?.image);
      expect(lastStatus()).toMatchObject({ state: "stopped", message: parse.message });
      expect(sent).toContainEqual({
        type: "scene-problem",
        layer: "a",
        revision: "r2",
        problem: parse,
      });
    });

    it("does not run it again and again as time goes by", () => {
      const { scenes, hosts } = changed();
      hosts[1]?.options.onProblem?.(parse);
      scenes.follow(newer(), 13);
      expect(hosts).toHaveLength(2);
    });

    it("gives the next try a chance", () => {
      const { scenes, hosts } = changed();
      hosts[1]?.options.onProblem?.(parse);
      const fixed = planOf(layer("a", { source: source({ revision: "r3" }) }));
      scenes.follow(fixed, 12);
      scenes.handle({ ...CONTENT, revision: "r3" });
      const image = hosts[2]?.picture(60);
      expect(hosts[0]?.closed).toBe(true);
      expect(scenes.pictureOf("a")?.image).toBe(image);
    });

    it("is over once the next one runs, though its picture is long in coming", () => {
      const { scenes, hosts, lastStatus, lastRan } = changed();
      const before = scenes.pictureOf("a");
      before?.release();
      hosts[1]?.options.onProblem?.(parse);
      scenes.follow(planOf(layer("a", { source: source({ revision: "r3" }) })), 12);
      scenes.handle({ ...CONTENT, revision: "r3" });
      expect(lastStatus()).toMatchObject({ state: "stopped" });
      hosts[2]?.ready();
      expect(lastStatus()).toEqual({ state: "ready" });
      expect(lastRan()).toBe("r3");
      // It takes over with a picture and not before.
      expect(hosts[0]?.closed).toBe(false);
      expect(scenes.pictureOf("a")?.image).toBe(before?.image);
      hosts[2]?.fail({ reason: "silent" });
      expect(lastStatus()).toMatchObject({ state: "stopped", reason: "silent" });
    });

    it("says what is wrong now, also when something else was wrong before", () => {
      const { scenes, hosts, lastStatus } = changed();
      hosts[1]?.options.onProblem?.(parse);
      const again = planOf(layer("a", { source: source({ revision: "r3" }) }));
      scenes.follow(again, 12);
      scenes.handle({ ...CONTENT, revision: "r3" });
      hosts[2]?.options.onProblem?.({ ...parse, message: "SyntaxError: something else" });
      expect(lastStatus()).toMatchObject({ message: "SyntaxError: something else" });
    });

    it("takes over from code that ran and threw, which may be most of what people want", () => {
      const { hosts } = changed();
      hosts[1]?.options.onProblem?.({ kind: "error", message: "TypeError: x", frame: 0 });
      hosts[1]?.picture(60);
      expect(hosts[0]?.closed).toBe(true);
    });

    it("has nothing to fall back on the first time, so the scene runs as far as it can", () => {
      const { hosts, lastStatus } = showing();
      hosts[0]?.options.onProblem?.(parse);
      expect(hosts[0]?.closed).toBe(false);
      expect(lastStatus()?.state).not.toBe("stopped");
    });

    it("leaves a scene alone that already took over", () => {
      const { hosts } = changed();
      hosts[1]?.picture(60);
      hosts[1]?.options.onProblem?.(parse);
      expect(hosts[1]?.closed).toBe(false);
    });
  });

  it("an update of an update that failed gets its chance", () => {
    const { scenes, hosts } = changed();
    hosts[1]?.fail({ reason: "failed" });
    const fixed = planOf(layer("a", { source: source({ revision: "r3" }) }));
    scenes.follow(fixed, 12);
    scenes.handle({ ...CONTENT, revision: "r3" });
    expect(hosts).toHaveLength(3);
  });

  it("in a browser without pictures, the new one takes over when it runs", () => {
    const context = showing({ stage: "plain" });
    context.hosts[0]?.ready();
    context.scenes.follow(newer(), 12);
    context.scenes.handle(content);
    context.hosts[1]?.ready();
    expect(context.hosts[0]?.closed).toBe(true);
    expect(context.lastRan()).toBe("r2");
  });
});

describe("a scene that fails", () => {
  it("shows a placeholder, and says why", () => {
    const { scenes, hosts, lastStatus, redraw } = showing();
    const image = hosts[0]?.picture(1);
    hosts[0]?.fail({ reason: "flood", phase: "running", frame: 5 });
    expect(lastStatus()).toEqual({ state: "stopped", reason: "flood", phase: "running", frame: 5 });
    expect(image?.closed).toBe(true);
    expect(scenes.pictureOf("a")).toBeUndefined();
    expect(scenes.showsPlaceholder("a")).toBe(true);
    expect(redraw).toHaveBeenCalled();
  });

  it("keeps its picture while it starts again by itself", () => {
    const { scenes, hosts, lastStatus } = showing();
    hosts[0]?.picture(1);
    hosts[0]?.fail({ reason: "silent", retrying: true });
    expect(lastStatus()?.state).toBe("retrying");
    expect(scenes.pictureOf("a")).toBeDefined();
    expect(scenes.showsPlaceholder("a")).toBe(false);
  });

  it("stays away until somebody retries", () => {
    const { scenes, hosts, plan, lastStatus } = showing();
    hosts[0]?.fail({ reason: "silent" });
    scenes.follow(plan, 13);
    expect(hosts).toHaveLength(1);
    expect(hosts[0]?.opened).toBe(1);
    scenes.handle({ type: "scene-retry", layer: "a" });
    expect(hosts[0]?.opened).toBe(2);
    expect(hosts[0]?.seeks.at(-1)).toBe(90);
    expect(lastStatus()?.state).toBe("opening");
  });

  it("stays away after people left it and came back", () => {
    const { scenes, hosts, plan, timers, lastStatus } = showing();
    hosts[0]?.fail({ reason: "flood" });
    scenes.follow(plan, 25);
    timers[0]?.();
    expect(lastStatus()).toEqual({ state: "closed" });
    scenes.follow(plan, 12);
    expect(hosts).toHaveLength(1);
    expect(lastStatus()).toMatchObject({ state: "stopped", reason: "flood" });
    expect(scenes.showsPlaceholder("a")).toBe(true);
    scenes.handle({ type: "scene-retry", layer: "a" });
    expect(hosts).toHaveLength(2);
  });

  it("gets a new chance when the scene changed", () => {
    const { scenes, hosts } = showing();
    hosts[0]?.fail({ reason: "failed" });
    const fixed = planOf(layer("a", { source: source({ revision: "r2" }) }));
    scenes.follow(fixed, 12);
    scenes.handle({ ...CONTENT, revision: "r2" });
    expect(hosts).toHaveLength(2);
  });

  it("a retry for what is not there does nothing", () => {
    const { scenes, hosts } = showing();
    scenes.handle({ type: "scene-retry", layer: "nope" });
    expect(hosts[0]?.opened).toBe(1);
  });

  it("passes on at once that a picture did not get painted: the scene knows if anybody could see", () => {
    // This page may have no frames of the screen by the time it hears of it, and need not ask.
    const nextFrame = vi.fn();
    vi.stubGlobal("requestAnimationFrame", nextFrame);
    const { hosts, sent } = showing();
    const problem: SceneProblem = { kind: "api", code: "capture-timeout", frame: 3 };
    hosts[0]?.options.onProblem?.(problem);
    expect(sent).toContainEqual({ type: "scene-problem", layer: "a", revision: "r1", problem });
    expect(nextFrame).not.toHaveBeenCalled();
  });

  it("tells about problems, with the clip they came from", () => {
    const { hosts, sent } = showing();
    const problem: SceneProblem = { kind: "error", message: "oops", frame: 3 };
    hosts[0]?.options.onProblem?.(problem);
    expect(sent).toContainEqual({ type: "scene-problem", layer: "a", revision: "r1", problem });
  });
});

describe("a clock no scene gets to", () => {
  const far = (extra: Partial<RenderLayer>) => planOf(layer("a", extra));

  it("is capped, and a frame is always one that can be asked for", () => {
    const fps = { num: 30, den: 1 };
    expect(frameOf(1e20, fps)).toBe(MAX_SCENE_FRAME);
    expect(frameOf(Number.NaN, fps)).toBe(0);
    expect(Number.isSafeInteger(frameOf(1e300, { num: 1e300, den: 1 }))).toBe(true);
  });

  it("stops the clip with a reason instead of running it, by its offset", () => {
    const { scenes, hosts, lastStatus } = setup();
    scenes.follow(far({ offset: 1e20 }), 12);
    scenes.handle(CONTENT);
    expect(hosts).toEqual([]);
    expect(lastStatus()).toMatchObject({ state: "stopped", message: "frame-out-of-range" });
    expect(scenes.showsPlaceholder("a")).toBe(true);
  });

  it("or by a frame rate that no project should have", () => {
    const { scenes, hosts, lastStatus } = setup();
    const plan = {
      ...far({}),
      scenes: { format: "f", language: "zh-CN", fps: { num: 1e12, den: 1 } },
    };
    scenes.follow(plan, 12);
    scenes.handle(CONTENT);
    expect(hosts).toEqual([]);
    expect(lastStatus()).toMatchObject({ state: "stopped", message: "frame-out-of-range" });
  });

  it("closes what ran when the clip gets there", () => {
    const { scenes, hosts } = showing();
    scenes.follow(far({ offset: 1e20 }), 12);
    expect(hosts[0]?.closed).toBe(true);
  });

  it("closes a scene that could not get going, instead of leaving it behind", () => {
    const { scenes, hosts } = setup();
    scenes.follow(planOf(layer("a")), 12);
    FakeHost.failSeeks = true;
    try {
      expect(() => scenes.handle(CONTENT)).toThrow();
    } finally {
      FakeHost.failSeeks = false;
    }
    expect(hosts[0]?.closed).toBe(true);
  });
});

describe("a scene that stops playing", () => {
  /** It keeps count, and got to frame 63 when somebody pauses at 60. */
  function pausedAt60() {
    const context = showing();
    const host = context.hosts[0] as FakeHost;
    host.ready();
    context.scenes.handle({ type: "play", seconds: 12, at: 1000, rate: 1, jump: true });
    expect(host.nears).toEqual([0, 0]);
    host.stateful = true;
    host.position = 63;
    host.picture(63);
    host.seeks.length = 0;
    host.nears.length = 0;
    context.scenes.follow(context.plan, 12);
    context.scenes.handle({ type: "pause" });
    return { ...context, host };
  }

  it("may stay half a second further on, and says itself where it got to by then", () => {
    const { host, scenes, plan } = pausedAt60();
    expect([host.seeks, host.nears]).toEqual([[60], [15]]);
    // Nothing to go to once more while it is there.
    scenes.follow(plan, 12);
    expect(host.seeks).toEqual([60]);
    expect(host.position).toBe(63);
  });

  it("goes to a frame that people go to after that, also right before the one they stopped at", () => {
    const { host, scenes, plan } = pausedAt60();
    scenes.follow(plan, 12 - 1 / 30);
    scenes.follow(plan, 12);
    expect([host.seeks, host.nears]).toEqual([
      [60, 59, 60],
      [15, 0, 0],
    ]);
  });

  it("goes to the very frame backwards, where a reel took it past that and not the time", async () => {
    const { scenes, hosts } = setup({}, { budget: () => new FrameBudget(1e9) });
    const time = { zero: 10, direction: -1, speed: 1 } as const;
    const plan = planOf(layer("a", { time }));
    scenes.follow(plan, 12);
    scenes.handle(CONTENT);
    const [host] = hosts as [FakeHost];
    host.ready();
    host.stateful = true;
    scenes.handle({ type: "play", seconds: 12, at: 1000, rate: 1, jump: false });
    // Each frame that it is asked for gets drawn, or the one that it stays on instead.
    const seek = host.seek.bind(host);
    host.seek = (frame, near = 0) => {
      void seek(frame, near);
      const at = host.position as number;
      queueMicrotask(() => host.picture(at));
      return Promise.resolve(true);
    };
    const turns = async () => {
      for (let turn = 0; turn < 500; turn += 1) await Promise.resolve();
    };
    for (let step = 1; step <= 6; step += 1) {
      scenes.follow(plan, 12 + step / 30);
      await turns();
    }
    // It drew up to the frame of the playhead and went back over the pictures from there.
    expect(scenes.pictureOf("a")?.frame).toBe(233);
    expect(host.position).toBeGreaterThan(233);
    scenes.handle({ type: "pause" });
    await turns();
    expect([host.seeks.at(-1), host.nears.at(-1)]).toEqual([233, 0]);
    expect(scenes.pictureOf("a")?.frame).toBe(233);
  });

  it("waits there for the time when playing goes on, and goes to where it starts from elsewhere", () => {
    const { host, scenes, plan } = pausedAt60();
    const play = (seconds: number) =>
      scenes.handle({ type: "play", seconds, at: 5000, rate: 1, jump: true });
    play(12);
    expect([host.seeks, host.nears]).toEqual([
      [60, 60],
      [15, 15],
    ]);
    expect(host.position).toBe(63);
    // Somebody moves the playhead while it plays, and then before it does.
    play(12);
    scenes.handle({ type: "pause" });
    scenes.follow(plan, 12.5);
    play(12.5);
    expect([host.seeks.slice(2), host.nears.slice(2)]).toEqual([
      [60, 60, 75, 75],
      [0, 15, 0, 0],
    ]);
  });

  it("goes back after all for somebody who takes only the picture of the frame", async () => {
    const { host, scenes, plan } = pausedAt60();
    await Promise.resolve();
    const picture = scenes.exactPicture("a");
    await Promise.resolve();
    expect([host.seeks, host.nears]).toEqual([
      [60, 60],
      [15, 0],
    ]);
    const image = host.picture(60);
    expect((await picture).image).toBe(image);
    // Once it is there, it is there like any frame it went to.
    scenes.follow(plan, 12);
    expect(host.seeks).toEqual([60, 60]);
  });

  it("does so as well for somebody who asks before it said where it stays", async () => {
    const { host, scenes } = pausedAt60();
    const picture = scenes.exactPicture("a");
    expect(host.seeks).toEqual([60]);
    await Promise.resolve();
    expect([host.seeks, host.nears]).toEqual([
      [60, 60],
      [15, 0],
    ]);
    const image = host.picture(60);
    expect((await picture).image).toBe(image);
  });
});

describe("what cannot run", () => {
  it("a browser that cannot capture shows placeholders, and starts no more frames", () => {
    const { scenes, hosts, plan, lastStatus, redraw } = showing();
    hosts[0]?.say("unsupported");
    expect(lastStatus()).toEqual({ state: "unsupported" });
    expect(scenes.showsPlaceholder("a")).toBe(true);
    expect(redraw).toHaveBeenCalled();
    const more = planOf(...plan.layers, layer("b"));
    scenes.follow(more, 12);
    expect(hosts).toHaveLength(1);
    expect(lastStatus("b")).toEqual({ state: "unsupported" });
    expect(scenes.showsPlaceholder("b")).toBe(true);
  });

  it("a scene for a newer editor stays out", () => {
    const { scenes, hosts, lastStatus, asked } = setup();
    scenes.follow(planOf(layer("a", { source: source({ runtime: 2 }) })), 12);
    expect(hosts).toEqual([]);
    expect(asked()).toEqual([]);
    expect(lastStatus()).toEqual({ state: "too-new" });
    expect(scenes.showsPlaceholder("a")).toBe(true);
  });

  it("a host without origins says so", () => {
    const { scenes, hosts, lastStatus } = setup({ origins: [] });
    scenes.follow(planOf(layer("a")), 12);
    expect(hosts).toEqual([]);
    expect(lastStatus()).toEqual({ state: "unsupported" });
  });

  it("nothing runs when somebody said so", () => {
    const { scenes, hosts, lastStatus } = setup({ run: false });
    scenes.follow(planOf(layer("a")), 12);
    expect(hosts).toEqual([]);
    expect(lastStatus()).toEqual({ state: "off" });
    expect(scenes.showsPlaceholder("a")).toBe(true);
  });

  it("one that is skipped does not run, and other code of it does", () => {
    const { scenes, hosts, lastStatus } = setup({ skip: ["s@r1"] });
    scenes.follow(planOf(layer("a")), 12);
    scenes.handle(CONTENT);
    expect(hosts).toEqual([]);
    expect(lastStatus()).toEqual({ state: "off", skipped: true });
    expect(scenes.showsPlaceholder("a")).toBe(true);
    scenes.follow(planOf(layer("a", { source: source({ revision: "r2" }) })), 12);
    scenes.handle({ ...CONTENT, revision: "r2" });
    expect(lastStatus()).toEqual({ state: "opening" });
    expect(hosts).toHaveLength(1);
  });

  it("only the one that is skipped does not run", () => {
    const { scenes, hosts, lastStatus } = setup({ skip: ["s@r1"] });
    const other = layer("b", { source: source({ scene: "s2" }) });
    scenes.follow(planOf(layer("a"), other), 12);
    scenes.handle({ ...CONTENT, scene: "s2" });
    expect(hosts).toHaveLength(1);
    expect(lastStatus("a")).toMatchObject({ state: "off" });
  });

  it("one that is not skipped any more runs right away, and the others go on", () => {
    const { scenes, hosts, lastStatus } = setup({ skip: ["s@r1"] });
    const other = layer("b", { source: source({ scene: "s2" }) });
    scenes.follow(planOf(layer("a"), other), 12);
    scenes.handle({ ...CONTENT, scene: "s2" });
    scenes.handle({ type: "skip", scenes: [] });
    scenes.handle(CONTENT);
    expect(hosts).toHaveLength(2);
    expect(hosts[0]?.state).not.toBe("closed");
    expect(lastStatus("a")).toEqual({ state: "opening" });
  });

  it("a normal page has no picture, and shows that", () => {
    const { scenes, hosts } = showing({ stage: "plain" });
    hosts[0]?.ready();
    expect(scenes.showsPlaceholder("a")).toBe(true);
  });
});

describe("what comes from the editor", () => {
  it("asks everybody who took the keyboard", () => {
    const { scenes, hosts } = showing();
    scenes.focusTaken();
    expect(hosts[0]?.focusChecks).toBe(1);
  });

  it("gets rid of the frame that writes to the editor", () => {
    const frame = {};
    vi.stubGlobal("window", { 2: frame, length: 3 });
    const { scenes, hosts } = showing();
    scenes.handle({ type: "evict", index: 2, frames: 3, sender: 1 });
    expect(hosts[0]?.evicted).toEqual([frame]);
  });

  it("an index that leads nowhere does nothing", () => {
    vi.stubGlobal("window", { length: 8 });
    const { scenes, hosts } = showing();
    scenes.handle({ type: "evict", index: 7, frames: 8, sender: 1 });
    expect(hosts[0]?.evicted).toEqual([]);
  });

  it("does not take an innocent frame for the one the editor saw: frames came or went", () => {
    const neighbour = {};
    vi.stubGlobal("window", { 0: neighbour, length: 1 });
    const { scenes, hosts } = showing();
    scenes.handle({ type: "evict", index: 0, frames: 2, sender: 1 });
    expect(hosts[0]?.evicted).toEqual([]);
  });

  it("does not take the frame in the place of one that is gone, reported for what it wrote", () => {
    const [flooding, innocent] = [{}, {}];
    const report = { type: "evict", index: 0, frames: 2, sender: 1 } as const;
    vi.stubGlobal("window", { 0: flooding, 1: innocent, length: 2 });
    const { scenes, hosts } = showing();
    scenes.handle(report);
    vi.stubGlobal("window", { 0: innocent, 1: {}, length: 2 });
    scenes.handle(report);
    expect(hosts[0]?.evicted).toEqual([flooding]);
    // Unless that one writes there as well.
    scenes.handle({ ...report, sender: 2 });
    expect(hosts[0]?.evicted).toEqual([flooding, innocent]);
  });

  it("takes one that nothing came of the first time once it gets reported again", () => {
    const flooding = {};
    const report = { type: "evict", index: 0, frames: 1, sender: 1 } as const;
    vi.stubGlobal("window", { length: 0 });
    const { scenes, hosts } = showing();
    scenes.handle(report);
    expect(hosts[0]?.evicted).toEqual([]);
    // There, and in nothing that this has: it may still be on its way.
    vi.stubGlobal("window", { 0: flooding, length: 1 });
    (hosts[0] as FakeHost).isIn = false;
    scenes.handle(report);
    (hosts[0] as FakeHost).isIn = true;
    scenes.handle(report);
    expect(hosts[0]?.evicted).toEqual([flooding, flooding]);
  });

  it("leaves everything else to the compositor", () => {
    const { scenes } = showing();
    expect(scenes.handle({ type: "seek", seconds: 1, jump: false })).toBe(false);
    expect(scenes.handle({ type: "plan", plan: planOf() })).toBe(false);
  });
});

describe("a held picture", () => {
  it("closes when it was replaced and nobody holds it", () => {
    const image = new FakeImage();
    const picture = new HeldPicture(image as unknown as ImageBitmap, 0, 1);
    picture.hold();
    picture.hold();
    picture.replace();
    picture.release();
    expect(image.closed).toBe(false);
    picture.release();
    expect(image.closed).toBe(true);
  });
});

describe("the picture of one frame", () => {
  /** At 12 seconds a clip that starts at 10 is two seconds in, at 30 frames a second. */
  const FRAME = 60;

  const reasonFor = (picture: Promise<HeldPicture>): Promise<StillFailure> =>
    picture.then(
      () => {
        throw new Error("There was a picture");
      },
      (error: unknown) => (error as StillFailed).failure,
    );

  const settled = async (work: Promise<unknown>) => {
    let done = false;
    const mark = () => {
      done = true;
    };
    work.then(mark, mark);
    await Promise.resolve();
    await Promise.resolve();
    return done;
  };

  it("is what the scene has, if that is the frame", async () => {
    const { scenes, hosts } = showing();
    const image = hosts[0]?.picture(FRAME);
    const picture = await scenes.exactPicture("a");
    expect(picture.frame).toBe(FRAME);
    expect(picture.image).toBe(image);
  });

  it("waits for the frame, and whatever comes before it does not count", async () => {
    const { scenes, hosts } = showing();
    hosts[0]?.picture(0);
    const picture = scenes.exactPicture("a");
    hosts[0]?.picture(FRAME - 1);
    hosts[0]?.picture(FRAME + 1);
    expect(await settled(picture)).toBe(false);
    const image = hosts[0]?.picture(FRAME);
    expect((await picture).image).toBe(image);
  });

  it("stays usable after a newer picture came, until it is let go of", async () => {
    const { scenes, hosts } = showing();
    const image = hosts[0]?.picture(FRAME);
    const picture = await scenes.exactPicture("a");
    hosts[0]?.picture(FRAME + 1);
    expect(image?.closed).toBe(false);
    picture.release();
    expect(image?.closed).toBe(true);
  });

  it("does not exist for a scene that stopped, and says why", async () => {
    const { scenes, hosts } = showing();
    const picture = reasonFor(scenes.exactPicture("a"));
    hosts[0]?.fail({ reason: "failed", message: "boom", retrying: false });
    expect(await picture).toMatchObject({
      reason: "scene",
      layer: "a",
      status: { state: "stopped", reason: "failed", message: "boom" },
    });
  });

  it("does not exist for a scene that stopped before anybody asked", async () => {
    const { scenes, hosts } = showing();
    hosts[0]?.fail({ reason: "stuck", retrying: false });
    expect(await reasonFor(scenes.exactPicture("a"))).toMatchObject({
      reason: "scene",
      status: { state: "stopped", reason: "stuck" },
    });
  });

  it("is not the picture the scene had before it stopped", async () => {
    const { scenes, hosts } = showing();
    hosts[0]?.picture(FRAME - 1);
    hosts[0]?.fail({ reason: "stuck", retrying: false });
    expect((await reasonFor(scenes.exactPicture("a"))).reason).toBe("scene");
  });

  it("goes on waiting while a scene that hung starts over", async () => {
    const { scenes, hosts } = showing();
    const picture = scenes.exactPicture("a");
    hosts[0]?.fail({ reason: "silent", retrying: true });
    expect(await settled(picture)).toBe(false);
    const image = hosts[0]?.picture(FRAME);
    expect((await picture).image).toBe(image);
  });

  it("does not exist in a browser that cannot capture", async () => {
    const { scenes, hosts } = showing();
    const picture = reasonFor(scenes.exactPicture("a"));
    hosts[0]?.say("unsupported");
    expect(await picture).toMatchObject({ reason: "scene", status: { state: "unsupported" } });
  });

  it("does not exist as a placeholder", async () => {
    const { scenes } = showing({ stage: "plain" });
    expect(await reasonFor(scenes.exactPicture("a"))).toMatchObject({
      reason: "scene",
      status: { state: "unsupported" },
    });
  });

  it("does not exist while scenes are off, or for a newer editor", async () => {
    const off = showing({ run: false });
    expect(await reasonFor(off.scenes.exactPicture("a"))).toMatchObject({
      status: { state: "off" },
    });
    const skipped = showing({ skip: ["s@r1"] });
    expect(await reasonFor(skipped.scenes.exactPicture("a"))).toMatchObject({
      reason: "scene",
      layer: "a",
      status: { state: "off", skipped: true },
    });
    const { scenes } = setup();
    scenes.follow(planOf(layer("a", { source: source({ runtime: 999 }) })), 12);
    expect(await reasonFor(scenes.exactPicture("a"))).toMatchObject({
      status: { state: "too-new" },
    });
  });

  it("does not exist for a clip that is not there", async () => {
    const { scenes } = showing();
    expect(await reasonFor(scenes.exactPicture("b"))).toEqual({
      reason: "scene",
      layer: "b",
      status: { state: "closed" },
    });
  });

  it("ends with the clip going away", async () => {
    const { scenes, timers } = showing();
    const picture = reasonFor(scenes.exactPicture("a"));
    scenes.follow(planOf(), 12);
    timers[0]?.();
    expect(await picture).toMatchObject({ reason: "scene", status: { state: "closed" } });
  });

  describe("when the scene says it got there", () => {
    it("gives the picture a moment, and then gives up, with both frames", async () => {
      const { scenes, hosts, graces } = showing();
      hosts[0]?.picture(FRAME - 1);
      const picture = reasonFor(scenes.exactPicture("a"));
      await vi.waitFor(() => expect(graces).toHaveLength(1));
      expect(graces[0]?.ms).toBe(PICTURE_GRACE_MS);
      graces[0]?.run();
      expect(await picture).toEqual({
        reason: "scene-frame",
        layer: "a",
        wanted: FRAME,
        got: FRAME - 1,
      });
    });

    it("gives up the same way without any picture at all", async () => {
      const { scenes, graces } = showing();
      const picture = reasonFor(scenes.exactPicture("a"));
      await vi.waitFor(() => expect(graces).toHaveLength(1));
      graces[0]?.run();
      expect(await picture).toEqual({ reason: "scene-frame", layer: "a", wanted: FRAME });
    });

    it("takes the picture when that comes in time", async () => {
      const { scenes, hosts, graces } = showing();
      const picture = scenes.exactPicture("a");
      await vi.waitFor(() => expect(graces).toHaveLength(1));
      const image = hosts[0]?.picture(FRAME);
      expect((await picture).image).toBe(image);
      expect(graces).toHaveLength(0);
    });
  });

  it("has all the time it takes on the way to the frame", async () => {
    const { scenes, hosts, graces } = setup();
    const plan = planOf(layer("a"));
    scenes.follow(plan, 12);
    const reaching = Promise.withResolvers<boolean>();
    scenes.handle(CONTENT);
    // The seek that started it went out with the fake host, so it takes another one.
    const host = hosts[0] as FakeHost;
    host.reaching = reaching.promise;
    scenes.follow(plan, 13);
    const picture = scenes.exactPicture("a");
    await Promise.resolve();
    await Promise.resolve();
    expect(graces).toHaveLength(0);
    reaching.resolve(true);
    await vi.waitFor(() => expect(graces).toHaveLength(1));
    const image = host.picture(90);
    expect((await picture).image).toBe(image);
  });
});

describe("what clips hold for their scenes", () => {
  const keyed = { keys: [{ time: "0", value: 1 }] };

  it("goes to a scene before it runs, the way it shows with what is being tried", () => {
    const { scenes, hosts } = setup();
    const saved = planOf(layer("a", { content: { "param.size": 10, "object.arm.x": keyed } }));
    const shown = planOf(layer("a", { content: { "param.size": 20, "object.arm.x": keyed } }));
    scenes.follow(saved, 12, shown);
    scenes.handle(CONTENT);
    expect(hosts[0]?.values).toEqual([{ "param.size": 20, "object.arm.x": keyed }]);
  });

  it("only sends what changed, also when every value is a new copy", () => {
    const { scenes, hosts } = setup();
    const plan = (content: object) => planOf(layer("a", { content: content as never }));
    scenes.follow(plan({ "param.size": 10, "object.arm.x": keyed }), 12);
    scenes.handle(CONTENT);
    scenes.follow(plan({ "param.size": 10, "object.arm.x": structuredClone(keyed) }), 12);
    scenes.follow(plan({ "param.size": 11 }), 12);
    expect(hosts[0]?.values).toEqual([
      { "param.size": 10, "object.arm.x": keyed },
      { "param.size": 11, "object.arm.x": null },
    ]);
  });

  it("goes to the scene that takes over in full, from the start", () => {
    const { scenes, hosts } = setup();
    const content = { "param.size": 10 };
    scenes.follow(planOf(layer("a", { content })), 12);
    scenes.handle(CONTENT);
    const newer = planOf(layer("a", { content, source: source({ revision: "r2" }) }));
    scenes.follow(newer, 12);
    scenes.handle({ ...CONTENT, revision: "r2" });
    expect(hosts).toHaveLength(2);
    expect(hosts[1]?.values).toEqual([content]);
  });

  it("and what a scene registered goes to the editor, with the state it came from", () => {
    const { hosts, sent } = showing();
    const registration = JSON.stringify({ objects: [], elements: [], complete: true });
    hosts[0]?.options.onObjects?.(registration);
    hosts[0]?.options.onObjectsUnsure?.();
    expect(sent).toContainEqual({ type: "scene-objects-unsure", layer: "a", revision: "r1" });
    expect(sent).toContainEqual({
      type: "scene-objects",
      layer: "a",
      revision: "r1",
      registration,
    });
  });
});

describe("a join that comes while a scene plays", () => {
  it("starts the scene early by as much as the join has it show", () => {
    const { scenes, hosts } = setup();
    const before = planOf(layer("a", { offset: 2 }));
    scenes.handle(CONTENT);
    scenes.follow(before, 8.6);
    scenes.handle({ type: "play", seconds: 8.6, at: 1000, rate: 1, jump: true });
    // Its clip starts at 10, where its clock reads 2 s: frame 60, 1.4 s from now.
    expect(hosts[0]?.plays).toHaveLength(1);
    expect(hosts[0]?.plays[0]?.frame).toBe(60);
    expect(hosts[0]?.plays[0]?.at).toBeCloseTo(2400, 6);
    // A join is put on its start while it plays: it shows from 9 on, on its own clock.
    const after = planOf(layer("a", { offset: 2, shows: { from: 9, to: 20 } }));
    scenes.follow(after, 8.7);
    // Its clock reads 1 s at 9 s on the timeline: frame 30, 0.4 s after the time base.
    expect(hosts[0]?.plays).toHaveLength(2);
    expect(hosts[0]?.plays[1]?.frame).toBe(30);
    expect(hosts[0]?.plays[1]?.at).toBeCloseTo(1400, 6);
    expect(hosts[0]?.plays[1]?.rate).toBe(1);
  });
});

describe("how well a scene keeps up", () => {
  const fps = { num: 30, den: 1 };
  it("is counted in frames of the picture, whatever the speed of its clip", () => {
    const fast = layer("a", { time: { zero: 0, direction: 1, speed: 4 } });
    expect(paceOf(fast, 11, 120, fps)).toEqual({ wanted: 30, shown: 30 });
    expect(paceOf(fast, 11, 112, fps)).toEqual({ wanted: 30, shown: 28 });
    expect(paceOf(layer("a"), 11, 28, fps)).toEqual({ wanted: 30, shown: 28 });
    // It just started over, and shows its last picture still.
    const loop = layer("a", { time: { zero: 0, direction: 1, speed: 1, loop: 1 } });
    expect(paceOf(loop, 12, 29, fps)).toEqual({ wanted: 60, shown: 59 });
  });
});
