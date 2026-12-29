import {
  GLIMPSE_SIZE,
  type ProjectState,
  type RenderPlan,
  type SceneSource,
} from "@animaquill/core";
import {
  hungKey,
  SCENE_CORNER,
  StillFailed,
  type EncodedChunk,
  type SceneStatus,
  type ToCompositor,
} from "@animaquill/render";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COMPOSITOR_PATIENCE_MS } from "../preview/send-away.ts";
import { CompositorProcess, REST_AFTER_HANG_MS } from "../preview/process.ts";
import { PreviewStatus } from "../preview/status.ts";
import {
  ExportCompositor,
  exportCompositorOptions,
  MAX_DESCRIPTION_BYTES,
  ownChunk,
  ownGlimpse,
  withoutHung,
  WindowClosed,
  type ExportSite,
} from "./compositor.ts";
import { freshPageGraphics } from "../graphics/page-graphics-support.ts";
import { pageGraphics } from "../graphics/page-graphics.ts";
import { fakeDocument, isQuestion, type FakePage } from "./compositor-support.ts";
import { earsFor } from "./scene-troubles.ts";

type Listener = (event: unknown) => void;

const plan = (layers: RenderPlan["layers"] = []): RenderPlan => ({
  width: 1280,
  height: 720,
  stage: { width: 1280, height: 720 },
  camera: {},
  background: "#000000",
  scenes: { format: "f", language: "zh-CN", fps: { num: 30, den: 1 } },
  layers,
  joins: [],
});

const clip = (file: string): RenderPlan["layers"][number] => ({
  id: "clip",
  start: 0,
  end: 10,
  offset: 0,
  source: { kind: "image", file },
  fit: "contain",
  channels: {},
});

const sceneSource = {
  kind: "scene",
  scene: "s",
  revision: "r",
  params: [],
} as unknown as SceneSource;

/** A clip of a scene, and one of an image. */
const withScene = (): RenderPlan =>
  plan([{ ...clip("a"), id: "scene", source: sceneSource }, clip("a")]);

const noScene: ProjectState = { files: {}, scenes: {} } as unknown as ProjectState;

let frame: {
  contentWindow: { postMessage: ReturnType<typeof vi.fn>; parent: unknown };
  style: Record<string, string>;
  dataset: Record<string, string>;
  ownerDocument: Document;
  hidden: boolean;
  src: string;
  setAttribute: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
};
let listeners: Listener[];
let mount: Document;
let appended: unknown[];

/** What else the window gets told about, such as being closed. */
let others: Map<string, Listener[]>;

const view = {
  addEventListener: (type: string, listener: Listener) => {
    if (type === "message") listeners.push(listener);
    else others.set(type, [...(others.get(type) ?? []), listener]);
  },
  removeEventListener: (type: string, listener: Listener) => {
    if (type === "message") listeners = listeners.filter((known) => known !== listener);
    else
      others.set(
        type,
        (others.get(type) ?? []).filter((known) => known !== listener),
      );
  },
  focus: () => {},
};

beforeEach(() => {
  listeners = [];
  appended = [];
  frame = {
    contentWindow: { postMessage: vi.fn(), parent: view },
    style: {},
    dataset: {},
    ownerDocument: undefined as unknown as Document,
    hidden: false,
    src: "",
    setAttribute: vi.fn(),
    remove: vi.fn(),
  };
  others = new Map();
  mount = {
    defaultView: view,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    visibilityState: "visible",
    createElement: () => frame,
    body: { append: (element: unknown) => appended.push(element) },
  } as unknown as Document;
  frame.ownerDocument = mount;
  // What the keyboard keeper and the watchdog use. They are the same for the preview.
  vi.stubGlobal("document", { addEventListener: vi.fn(), removeEventListener: vi.fn() });
  vi.stubGlobal("addEventListener", vi.fn());
  vi.stubGlobal("removeEventListener", vi.fn());
});

afterEach(() => vi.unstubAllGlobals());

const say = (data: unknown, source: unknown = frame.contentWindow) => {
  for (const listener of listeners) listener({ source, data });
};

const sent = (): ToCompositor[] =>
  frame.contentWindow.postMessage.mock.calls.map(([message]) => message as ToCompositor);

/** It answers that it left. */
const sayLeft = () => {
  const told = sent().findLast((message) => message.type === "leave");
  say({ type: "left", nonce: told?.nonce });
};

const open = (options: Partial<ConstructorParameters<typeof ExportCompositor>[0]> = {}) =>
  new ExportCompositor({
    url: "/compositor.html",
    document: mount,
    setup: {
      origins: ["https://scene.example"],
      last: undefined,
      compositor: "https://box.example",
      run: true,
    },
    plan: plan(),
    state: noScene,
    media: async () => undefined,
    ...options,
  });

/** What exports take of the workbench, for a project without files. */
const exportSite = (sceneOrigins: readonly string[]): ExportSite => ({
  projects: {
    media: () => ({ get: async () => undefined }),
  } as unknown as ExportSite["projects"],
  preview: new PreviewStatus({
    problem: () => {},
    stopped: () => {},
    revisions: () => {},
    restarted: () => {},
  }),
  compositorUrl: "/compositor.html",
  sceneOrigins,
  sceneStage: undefined,
});

describe("an export compositor", () => {
  it("passes on what goes wrong in a scene, as far as it is what it says", () => {
    const onTrouble = vi.fn();
    open({ heard: earsFor(onTrouble) });
    say({ type: "ready" });
    const problem = { kind: "error", message: "坏了", stack: "at x", frame: 3 };
    say({ type: "scene-problem", layer: "clip", revision: "r", problem });
    say({ type: "scene-problem", layer: "clip", revision: "r", problem: "nonsense" });
    expect(onTrouble.mock.calls).toEqual([["clip", { kind: "error", message: "坏了" }]]);
  });

  it("goes where it is told, with the window of that document listening", () => {
    const compositor = open();
    expect(appended).toEqual([frame]);
    expect(listeners).toHaveLength(1);
    expect(frame.src).toBe("/compositor.html");
    compositor.dispose();
  });

  it("runs in a sandbox", () => {
    const compositor = open();
    expect(frame.setAttribute).toHaveBeenCalledWith("sandbox", "allow-scripts");
    compositor.dispose();
  });

  it("keeps the corner with the scenes on the screen, or they would not get drawn", () => {
    const compositor = open();
    const { style } = frame;
    expect(frame.hidden).toBe(false);
    expect(style).toMatchObject({
      position: "fixed",
      right: "0",
      bottom: "0",
      width: `${SCENE_CORNER}px`,
      height: `${SCENE_CORNER}px`,
    });
    expect(style["opacity"]).toBeUndefined();
    expect(style["visibility"]).toBeUndefined();
    expect(style["display"]).toBeUndefined();
    compositor.dispose();
  });

  it("is as good as invisible where nobody may see it, but not to the browser", () => {
    const compositor = open({ unseen: "cover" });
    const { style } = frame;
    const opacity = Number(style["opacity"]);
    // Of nothing at all the browser would draw nothing, and scenes in there get a frame a second.
    expect(opacity).toBeGreaterThan(0);
    // White on black is less than half a step of the 255 that way.
    expect(opacity).toBeLessThan(0.5 / 255);
    expect(style["visibility"]).toBeUndefined();
    expect(style["display"]).toBeUndefined();
    compositor.dispose();
  });

  it("first says what it is for, so that it never draws anything by itself", () => {
    const saved = plan();
    const compositor = open({ plan: saved });
    say({ type: "ready" });
    expect(sent().map(({ type }) => type)).toEqual(["exporting", "setup", "plan"]);
    expect(sent()[2]).toEqual({ type: "plan", plan: saved });
    compositor.dispose();
  });

  it("says what its plan is a smaller picture or a part of, where it is one", () => {
    const saved = plan();
    const full = { width: 1920, height: 1080, camera: {} };
    const compositor = open({ plan: saved, full });
    say({ type: "ready" });
    expect(sent()[2]).toEqual({ type: "plan", plan: saved, full });
    compositor.dispose();
  });

  it("writes through the port the compositor said hello with, which works from any window", () => {
    const compositor = open();
    const port = { postMessage: vi.fn(), close: vi.fn() };
    for (const listener of listeners) {
      listener({ source: frame.contentWindow, data: { type: "ready" }, ports: [port] });
    }
    expect(port.postMessage.mock.calls.map(([message]) => message.type)).toEqual([
      "exporting",
      "setup",
      "plan",
    ]);
    expect(sent()).toEqual([]);
    compositor.dispose();
    expect(port.close).toHaveBeenCalled();
  });

  it("is left by the port as well, which closes only after it was told to", () => {
    vi.useFakeTimers();
    try {
      const compositor = open();
      const port = { postMessage: vi.fn(), close: vi.fn() };
      for (const listener of listeners) {
        listener({ source: frame.contentWindow, data: { type: "ready" }, ports: [port] });
      }
      compositor.dispose();
      const leave = port.postMessage.mock.calls.findIndex(([message]) => message.type === "leave");
      expect(leave).toBeGreaterThanOrEqual(0);
      expect(port.postMessage.mock.invocationCallOrder[leave]).toBeLessThan(
        port.close.mock.invocationCallOrder[0] as number,
      );
      expect(sent()).toEqual([]);
      vi.advanceTimersByTime(COMPOSITOR_PATIENCE_MS);
    } finally {
      vi.useRealTimers();
    }
  });

  it("has a scene that writes to this page on and on taken away, told by the port", () => {
    const compositor = open();
    const port = { postMessage: vi.fn(), close: vi.fn() };
    for (const listener of listeners) {
      listener({ source: frame.contentWindow, data: { type: "ready" }, ports: [port] });
    }
    // The only frame in the compositor, which is where the scene is.
    const scene = { parent: frame.contentWindow };
    Object.assign(frame.contentWindow, { length: 1, 0: scene });
    for (let count = 0; count < 20; count += 1) say("noise", scene);
    const evicts = port.postMessage.mock.calls
      .map(([message]) => message as ToCompositor)
      .filter(({ type }) => type === "evict");
    expect(evicts).toEqual([{ type: "evict", index: 0, frames: 1, sender: 1 }]);
    expect(sent()).toEqual([]);
    compositor.dispose();
  });

  it.each(["flood", "focus", "oversized", "replay"] as const)(
    "tells which scene of the plan was taken away for %s",
    (reason) => {
      const onHarm = vi.fn();
      const status = vi.fn();
      const compositor = open({
        plan: withScene(),
        onHarm,
        heard: { problem: () => {}, status },
      });
      say({ type: "ready" });
      const stopped: SceneStatus = { state: "stopped", reason, phase: "running" };
      say({ type: "scene-status", layer: "scene", status: stopped, ran: sceneSource });
      expect(onHarm.mock.calls).toEqual([[sceneSource, stopped]]);
      expect(status).toHaveBeenCalledWith("scene", stopped, sceneSource);
      compositor.dispose();
    },
  );

  it("tells nothing of harm for a scene that failed or went silent, or that did not run now", () => {
    const onHarm = vi.fn();
    const status = vi.fn();
    const compositor = open({ plan: withScene(), onHarm, heard: { problem: () => {}, status } });
    say({ type: "ready" });
    const tell = (state: SceneStatus) =>
      say({ type: "scene-status", layer: "scene", status: state, ran: sceneSource });
    tell({ state: "stopped", reason: "failed", phase: "running" });
    tell({ state: "stopped", reason: "silent", phase: "running" });
    tell({ state: "ready" });
    // The page knew that before this was there, see `withoutHung`.
    const flood = { state: "stopped", reason: "flood", phase: "running" } as const;
    say({ type: "scene-status", layer: "scene", status: flood });
    expect(onHarm).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledTimes(4);
    compositor.dispose();
  });

  it("has the preview remember a scene that did harm, which nothing unasked runs again", () => {
    vi.stubGlobal("document", {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      baseURI: "https://box.example/",
    });
    const site = exportSite(["https://scene.example"]);
    const { preview } = site;
    const options = () => exportCompositorOptions(site, noScene, "project", withScene());
    const compositor = open({ ...options(), document: mount });
    say({ type: "ready" });
    const stopped: SceneStatus = { state: "stopped", reason: "flood", phase: "running" };
    say({ type: "scene-status", layer: "scene", status: stopped, ran: sceneSource });
    expect([...preview.hungScenes]).toEqual([[hungKey(sceneSource), stopped]]);
    expect([...(withoutHung(preview, options()).setup.hung ?? [])]).toEqual([
      [hungKey(sceneSource), stopped],
    ]);
    compositor.dispose();
  });

  it("starts at the other end than the preview, and goes last to where small pictures run", () => {
    vi.stubGlobal("document", { baseURI: "https://box.example/" });
    const origins = ["a", "b", "c", "d"].map((name) => `https://${name}.example`);
    const { setup } = exportCompositorOptions(exportSite(origins), noScene, "project", withScene());
    expect(setup.origins).toEqual(origins.toReversed());
    expect(setup.last).toBe("https://c.example");
  });

  it("gets nothing that is only being tried: there is one plan, and no way to add to it", () => {
    const compositor = open();
    say({ type: "ready" });
    const types = sent().map(({ type }) => type);
    expect(types).not.toContain("channels");
    expect(types).not.toContain("seek");
    expect(sent()[2]).not.toHaveProperty("settled");
    compositor.dispose();
  });

  it("leaves what comes from anybody else unread", () => {
    const compositor = open();
    let reads = 0;
    const trap = {
      source: {},
      get data() {
        reads += 1;
        return { type: "ready" };
      },
    };
    for (const listener of listeners) listener(trap);
    expect(reads).toBe(0);
    expect(sent()).toEqual([]);
    compositor.dispose();
  });

  it("gives the picture it gets for its request", async () => {
    const compositor = open();
    say({ type: "ready" });
    const still = compositor.still(2.5);
    await vi.waitFor(() => expect(sent().at(-1)?.type).toBe("still"));
    expect(sent().at(-1)).toEqual({ type: "still", request: 1, seconds: 2.5 });
    const image = {} as ImageBitmap;
    const nobodyAsked = { close: vi.fn() };
    say({ type: "still", request: 2, image: nobodyAsked });
    expect(nobodyAsked.close).toHaveBeenCalled();
    say({ type: "still", request: 1, image });
    await expect(still).resolves.toBe(image);
    compositor.dispose();
  });

  it("asks only after hello", async () => {
    const compositor = open();
    const still = compositor.still(1);
    await Promise.resolve();
    expect(sent()).toEqual([]);
    say({ type: "ready" });
    await vi.waitFor(() => expect(sent().at(-1)?.type).toBe("still"));
    compositor.dispose();
    await expect(still).rejects.toThrow();
  });

  it("gives the reason there is no picture", async () => {
    const compositor = open();
    say({ type: "ready" });
    const still = compositor.still(1);
    await vi.waitFor(() => expect(sent().at(-1)?.type).toBe("still"));
    const failure = { reason: "missing-file", layer: "clip", file: "a" };
    say({ type: "still", request: 1, failure });
    const error = await still.catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(StillFailed);
    expect((error as StillFailed).failure).toEqual(failure);
    compositor.dispose();
  });

  it("sends the files of the plan", async () => {
    const file = new Blob(["a"]);
    const compositor = open({ plan: plan([clip("a")]), media: async () => file });
    say({ type: "needs", id: "a" });
    await vi.waitFor(() => expect(sent()).toEqual([{ type: "file", id: "a", file }]));
    compositor.dispose();
  });

  it("says so when a file of the plan is not there, so that nobody waits for it", async () => {
    const compositor = open({ plan: plan([clip("a")]) });
    say({ type: "needs", id: "a" });
    await vi.waitFor(() => expect(sent()).toEqual([{ type: "no-file", id: "a" }]));
    compositor.dispose();
  });

  it("treats a file that cannot be read as not there", async () => {
    const compositor = open({
      plan: plan([clip("a")]),
      media: () => Promise.reject(new Error("no")),
    });
    say({ type: "needs", id: "a" });
    await vi.waitFor(() => expect(sent()).toEqual([{ type: "no-file", id: "a" }]));
    compositor.dispose();
  });

  it("sends nothing the plan does not use", async () => {
    const media = vi.fn(async () => new Blob(["a"]));
    const compositor = open({ media });
    say({ type: "needs", id: "other" });
    await vi.waitFor(() => expect(sent()).toEqual([{ type: "no-file", id: "other" }]));
    expect(media).not.toHaveBeenCalled();
    compositor.dispose();
  });

  it("passes on origins scenes have to stay away from", () => {
    const onRetired = vi.fn();
    const compositor = open({ onRetired });
    say({ type: "origin-retired", origin: "https://scene.example" });
    expect(onRetired).toHaveBeenCalledWith("https://scene.example");
    compositor.dispose();
  });

  it("does not go on after loading again, which forgot everything", async () => {
    const compositor = open();
    say({ type: "ready" });
    const still = compositor.still(1);
    await vi.waitFor(() => expect(sent().at(-1)?.type).toBe("still"));
    say({ type: "ready" });
    const error = await still.catch((reason: unknown) => reason);
    expect((error as StillFailed).failure).toEqual({ reason: "compositor" });
  });

  it("goes away with everything in it, and what was waiting ends", async () => {
    const compositor = open();
    say({ type: "ready" });
    const still = compositor.still(1);
    await vi.waitFor(() => expect(sent().at(-1)?.type).toBe("still"));
    vi.useFakeTimers();
    try {
      const stopped = expect(still).rejects.toThrow("Export stopped");
      compositor.dispose();
      // Its scenes have to go before all of it does.
      expect(sent().at(-1)?.type).toBe("leave");
      expect(frame.dataset).toEqual({ leaving: "" });
      vi.advanceTimersByTime(COMPOSITOR_PATIENCE_MS - 1000);
      expect(frame.remove).not.toHaveBeenCalled();
      sayLeft();
      expect(frame.remove).toHaveBeenCalled();
      expect(listeners).toEqual([]);
      await stopped;
    } finally {
      vi.useRealTimers();
    }
  });

  it("says when the last page of it is out of the document, and not before", async () => {
    vi.useFakeTimers();
    try {
      const { document, pages } = fakeDocument((message, page) => {
        page.lingers = true;
        if (isQuestion(message) && pages.length === 1) page.say({ type: "graphics-lost" });
      });
      const compositor = open({ document });
      const gone = vi.fn();
      void compositor.gone.then(gone);
      const still = compositor.still(1).catch(() => {});
      await vi.advanceTimersByTimeAsync(0);
      // The first page lost the graphics card, and waits for its scenes to go.
      expect(pages).toHaveLength(2);
      compositor.dispose();
      await still;
      const leave = async (page: FakePage | undefined) => {
        const told = page?.sent.findLast((message) => message.type === "leave");
        page?.say({ type: "left", nonce: (told as { nonce: number }).nonce });
        await vi.advanceTimersByTimeAsync(0);
      };
      await leave(pages[1]);
      expect(gone).not.toHaveBeenCalled();
      await leave(pages[0]);
      expect(gone).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("has nowhere to go in a window that was closed, and says that", () => {
    const closed = { ...mount, defaultView: null } as unknown as Document;
    expect(() => open({ document: closed })).toThrow(WindowClosed);
    const closing = { ...mount, defaultView: { ...view, closed: true } } as unknown as Document;
    expect(() => open({ document: closing })).toThrow(WindowClosed);
  });

  it("goes at once when it never said hello, and there is nobody to say that it left", () => {
    open().dispose();
    expect(sent()).toEqual([]);
    expect(frame.remove).toHaveBeenCalled();
  });

  it("goes without an answer in the end", () => {
    vi.useFakeTimers();
    try {
      const compositor = open();
      say({ type: "ready" });
      compositor.dispose();
      vi.advanceTimersByTime(COMPOSITOR_PATIENCE_MS - 1);
      expect(frame.remove).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(frame.remove).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("waits with a few others on their way out, and not with its process hanging", async () => {
    vi.useFakeTimers();
    try {
      const process = new CompositorProcess();
      const busy = async () => {
        frame = { ...frame, dataset: {}, remove: vi.fn() };
        const mine = frame;
        const compositor = open({ process });
        say({ type: "ready" });
        void compositor.still(1).catch(() => {});
        await vi.advanceTimersByTimeAsync(0);
        compositor.dispose();
        return mine;
      };
      const all: (typeof frame)[] = [];
      for (let index = 0; index < 5; index += 1) all.push(await busy());
      const gone = () => all.map(({ remove }) => remove.mock.calls.length > 0);
      expect(gone()).toEqual([true, false, false, false, false]);
      process.hangs();
      expect(gone()).toEqual([true, true, true, true, true]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops with what was asked of it when its window is closed", async () => {
    const compositor = open();
    say({ type: "ready" });
    const still = compositor.still(1).catch((reason: unknown) => reason);
    await vi.waitFor(() => expect(sent().at(-1)?.type).toBe("still"));
    for (const listener of others.get("pagehide") ?? []) listener({});
    expect(await still).toBeInstanceOf(WindowClosed);
    expect(listeners).toEqual([]);
  });

  it("turns what comes from a window of its own into bytes of this page", async () => {
    const compositor = open();
    say({ type: "ready" });
    const chunks: EncodedChunk[] = [];
    void compositor
      .startEncoding({ codec: "avc1.640028", width: 2, height: 2 }, (chunk) => chunks.push(chunk))
      .catch(() => {});
    await vi.waitFor(() => expect(sent().at(-1)?.type).toBe("encode-start"));
    const data = new Uint8Array([5, 6]).buffer;
    say({
      type: "encoded",
      data,
      key: true,
      timestamp: 0,
      duration: 1,
      decoderConfig: { codec: "avc1", description: new Uint8Array([1, 2]) },
    });
    expect(chunks[0]?.data).toBeInstanceOf(ArrayBuffer);
    expect(chunks[0]?.data).not.toBe(data);
    expect(chunks[0]?.decoderConfig?.description).toBeInstanceOf(Uint8Array);
    expect([...new Uint8Array(chunks[0]?.data ?? new ArrayBuffer(0))]).toEqual([5, 6]);
    compositor.dispose();
  });

  it("has no picture any more once it is gone", async () => {
    const compositor = open();
    say({ type: "ready" });
    compositor.dispose();
    await expect(compositor.still(1)).rejects.toThrow("Export stopped");
  });

  it("gives up when it stops answering", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("document", {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      visibilityState: "visible",
    });
    try {
      const compositor = open();
      say({ type: "ready" });
      const still = compositor.still(1).catch((reason: unknown) => reason);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(((await still) as StillFailed).failure).toEqual({ reason: "compositor" });
      expect(frame.remove).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("an export compositor that waits", () => {
  /** Lets time go by, answering every ping the way a compositor that is there does. */
  async function pass(ms: number, answer: boolean) {
    let answered = 0;
    for (let at = 0; at < ms; at += 100) {
      await vi.advanceTimersByTimeAsync(100);
      if (!answer) continue;
      const pings = sent().filter((message) => message.type === "ping");
      for (const ping of pings.slice(answered)) say({ type: "pong", nonce: ping.nonce });
      answered = pings.length;
    }
  }

  const visible = (state: DocumentVisibilityState) => {
    (mount as unknown as { visibilityState: string }).visibilityState = state;
  };

  it("is not taken for hung while it waits for a file that takes long to read", async () => {
    vi.useFakeTimers();
    try {
      const read = Promise.withResolvers<Blob | undefined>();
      const compositor = open({ plan: plan([clip("big")]), media: () => read.promise });
      say({ type: "ready" });
      const encoding = compositor.startEncoding(
        { codec: "avc1.64001e", width: 2, height: 2 },
        () => {},
      );
      say({ type: "needs", id: "big" });
      // Two minutes of a 4K file coming off a slow disk.
      await pass(120_000, true);
      expect(frame.remove).not.toHaveBeenCalled();
      read.resolve(new Blob(["x"]));
      await vi.advanceTimersByTimeAsync(0);
      expect(sent().some((message) => message.type === "file")).toBe(true);
      const request = sent().find((message) => message.type === "encode-start");
      say({ type: "encode-answer", request: (request as { request: number }).request });
      await encoding;
      compositor.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  describe("in the process of all others", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it("goes as soon as another one is found to hang, where it does not answer either", async () => {
      const process = new CompositorProcess();
      const compositor = open({ process });
      say({ type: "ready" });
      const still = compositor.still(1).catch((reason: unknown) => reason);
      await pass(4000, false);
      process.hangs();
      expect(frame.remove).toHaveBeenCalled();
      expect(((await still) as StillFailed).failure).toEqual({ reason: "compositor" });
    });

    it("goes where it did not come up yet, or it would keep the process", () => {
      const process = new CompositorProcess();
      open({ process });
      process.hangs();
      expect(frame.remove).toHaveBeenCalled();
    });

    it("goes on where it answers", async () => {
      const process = new CompositorProcess();
      const compositor = open({ process });
      say({ type: "ready" });
      await pass(4000, true);
      process.hangs();
      expect(frame.remove).not.toHaveBeenCalled();
      compositor.dispose();
    });

    it("says so when it is the first one found to hang, and not when it is taken away", async () => {
      const process = new CompositorProcess();
      const hangs = vi.fn();
      process.onHang(hangs);
      open({ process }).dispose();
      expect(hangs).not.toHaveBeenCalled();
      open({ process });
      say({ type: "ready" });
      await pass(10_000, false);
      expect(frame.remove).toHaveBeenCalled();
      expect(hangs).toHaveBeenCalled();
    });

    it("only starts once what hung is gone", async () => {
      const process = new CompositorProcess();
      process.hangs();
      const compositor = open({ process });
      expect(appended).toEqual([]);
      await vi.advanceTimersByTimeAsync(REST_AFTER_HANG_MS);
      expect(appended).toEqual([frame]);
      compositor.dispose();
      process.hangs();
      open({ process }).dispose();
      await vi.advanceTimersByTimeAsync(REST_AFTER_HANG_MS);
      expect(appended).toEqual([frame]);
    });
  });

  it("counts no time while its page is not on the screen, however long that is", async () => {
    vi.useFakeTimers();
    try {
      const compositor = open();
      say({ type: "ready" });
      const still = compositor.still(1).catch((reason: unknown) => reason);
      visible("hidden");
      // A browser that stops drawing a page in the background does not answer either.
      await pass(600_000, false);
      expect(frame.remove).not.toHaveBeenCalled();
      visible("visible");
      await pass(1000, true);
      expect(frame.remove).not.toHaveBeenCalled();
      compositor.dispose();
      expect(await still).toBeInstanceOf(DOMException);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("an export compositor whose graphics card goes away", () => {
  const image = {} as ImageBitmap;
  const lost = { type: "graphics-lost" } as const;
  const failureOf = (asked: Promise<unknown>) =>
    asked.then(
      () => "answered",
      (error: unknown) => (error as StillFailed).failure,
    );
  /** Lets messages and what waits for them through. */
  const settle = () => new Promise<void>((done) => setTimeout(done, 0));
  const questionsOf = (page: FakePage | undefined) => page?.sent.filter(isQuestion) ?? [];
  const opened = (options: Partial<ConstructorParameters<typeof ExportCompositor>[0]> = {}) => {
    const { document: place, pages } = fakeDocument(() => {});
    return { pages, compositor: open({ ...options, document: place }) };
  };

  it("has the page leave, and opens the next one without waiting for that", async () => {
    vi.useFakeTimers();
    try {
      const { compositor, pages } = opened();
      const still = compositor.still(1);
      await vi.advanceTimersByTimeAsync(0);
      const [first] = pages as [FakePage];
      first.lingers = true;
      first.say(lost);
      expect(first.sent.at(-1)?.type).toBe("leave");
      await vi.advanceTimersByTimeAsync(1000);
      // Its scenes still draw: it is there, and the next one works.
      expect(first.removed).toBe(false);
      expect(questionsOf(pages[1])).toHaveLength(1);
      // What it still says is not for the next one.
      first.say({ type: "still", request: 1, image: { close: () => {} } as ImageBitmap });
      pages[1]?.say({ type: "still", request: 1, image });
      expect(await still).toBe(image);
      const told = first.sent.findLast((message) => message.type === "leave");
      first.say({ type: "left", nonce: told?.nonce ?? 0 });
      expect(first.removed).toBe(true);
      compositor.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("has scenes send pictures from memory after the second time", async () => {
    const { pass } = freshPageGraphics();
    try {
      const { compositor, pages } = opened();
      const still = compositor.still(1);
      await settle();
      for (const index of [0, 1]) {
        pages[index]?.say(lost);
        pass(5000);
        // oxlint-disable-next-line no-await-in-loop -- one after the other
        await settle();
      }
      pages[2]?.say({ type: "still", request: 1, image });
      expect(await still).toBe(image);
      const setups = pages.map(({ sent: told }) => told.find(({ type }) => type === "setup"));
      expect(setups).toHaveLength(3);
      expect(setups[0]).not.toHaveProperty("picturesInMemory");
      expect(setups[1]).not.toHaveProperty("picturesInMemory");
      expect(setups[2]).toMatchObject({ picturesInMemory: true });
      compositor.dispose();
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("has the page of an encoder leave as well", async () => {
    const { compositor, pages } = opened();
    const started = failureOf(
      compositor.startEncoding({ codec: "avc1", width: 2, height: 2 }, () => {}),
    );
    await settle();
    pages[0]?.say(lost);
    expect(pages[0]?.removed).toBe(false);
    await started;
    await settle();
    expect(pages[0]?.removed).toBe(true);
  });

  it("asks again, too, when the next page hangs while the card starts anew", async () => {
    vi.useFakeTimers();
    try {
      const process = new CompositorProcess();
      const { compositor, pages } = opened({ process });
      const still = compositor.still(1);
      await vi.advanceTimersByTimeAsync(0);
      pages[0]?.say(lost);
      // The preview waits for the card in the same process, and is found to hang first.
      process.hangs();
      expect(pages[1]?.removed).toBe(true);
      expect(pages).toHaveLength(2);
      await vi.advanceTimersByTimeAsync(REST_AFTER_HANG_MS);
      expect(questionsOf(pages[2])).toHaveLength(1);
      pages[2]?.say({ type: "still", request: 1, image });
      expect(await still).toBe(image);
      compositor.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks what has no answer yet again on a new page, in order, and nobody notices", async () => {
    const setup = {
      origins: ["https://scene.example"],
      compositor: "https://box.example",
      run: true,
      skip: ["held"],
    } as unknown as ConstructorParameters<typeof ExportCompositor>[0]["setup"];
    const full = { width: 1920, height: 1080, camera: {} };
    const { compositor, pages } = opened({ setup, full });
    const answered = compositor.still(1);
    await settle();
    pages[0]?.say({ type: "still", request: 1, image });
    await answered;
    const still = compositor.still(2);
    const look = compositor.look({ cells: [], columns: 1, texts: false });
    const glimpse = compositor.glimpse(3);
    await settle();
    pages[0]?.say(lost);
    await settle();
    expect(pages).toHaveLength(2);
    expect(pages[0]?.removed).toBe(true);
    const [before, after] = pages.map((page) => page.sent);
    expect(after?.slice(0, 3)).toEqual(before?.slice(0, 3));
    expect(after?.slice(3)).toEqual(before?.slice(4, -1));
    expect(before?.at(-1)?.type).toBe("leave");
    expect(questionsOf(pages[1]).map(({ type }) => type)).toEqual(["still", "look", "glimpse"]);
    pages[1]?.say({ type: "still", request: 2, image });
    const picture = { image: new Blob(["x"]), width: 2, height: 2, cells: [] };
    pages[1]?.say({ type: "look", request: 3, ...picture });
    const gray = new Uint8Array(GLIMPSE_SIZE.width * GLIMPSE_SIZE.height);
    pages[1]?.say({ type: "encode-answer", request: 4, glimpse: { gray } });
    await expect(still).resolves.toBe(image);
    await expect(look).resolves.toEqual(picture);
    await expect(glimpse).resolves.toEqual({ gray });
    compositor.dispose();
    await settle();
    expect(pages[1]?.removed).toBe(true);
  });

  it("asks a question three more times at most, and goes on with the next one", async () => {
    const { compositor, pages } = opened();
    const failed = failureOf(compositor.still(1));
    for (let page = 0; page < 4; page += 1) {
      await settle();
      expect(pages).toHaveLength(page + 1);
      expect(questionsOf(pages[page])).toHaveLength(1);
      pages[page]?.say(lost);
    }
    await expect(failed).resolves.toEqual({ reason: "graphics-lost" });
    await settle();
    // Nothing is asked of it: no page takes the graphics card down for nothing.
    expect(pages).toHaveLength(4);
    const next = compositor.still(2);
    await settle();
    pages[4]?.say({ type: "still", request: 2, image });
    await expect(next).resolves.toBe(image);
    compositor.dispose();
  });

  it("does not start an encoder over by itself: all that waits fails, and so does what comes", async () => {
    const { compositor, pages } = opened();
    const started = compositor.startEncoding({ codec: "avc1", width: 2, height: 2 }, () => {});
    await settle();
    pages[0]?.say({ type: "encode-answer", request: 1 });
    await started;
    const flushed = failureOf(compositor.flushEncoding());
    await settle();
    pages[0]?.say(lost);
    await expect(flushed).resolves.toEqual({ reason: "graphics-lost" });
    await expect(failureOf(compositor.finishEncoding())).resolves.toEqual({
      reason: "graphics-lost",
    });
    await settle();
    expect(pages).toHaveLength(1);
    expect(pages[0]?.removed).toBe(true);
  });

  it("gives the cover of a video that is encoded, on a new page", async () => {
    const { compositor, pages } = opened();
    const started = compositor.startEncoding({ codec: "avc1", width: 2, height: 2 }, () => {});
    await settle();
    pages[0]?.say({ type: "encode-answer", request: 1 });
    await started;
    const finished = compositor.finishEncoding();
    await settle();
    pages[0]?.say({ type: "encode-answer", request: 2 });
    await finished;
    const cover = compositor.still(1);
    await settle();
    pages[0]?.say(lost);
    await settle();
    pages[1]?.say({ type: "still", request: 3, image });
    await expect(cover).resolves.toBe(image);
    compositor.dispose();
  });

  it("keeps the next page from where scenes must not go any more", async () => {
    const { compositor, pages } = opened();
    void failureOf(compositor.still(1));
    await settle();
    pages[0]?.say({ type: "origin-retired", origin: "https://scene.example" });
    pages[0]?.say(lost);
    await settle();
    expect(pages[1]?.sent[1]).toMatchObject({
      type: "setup",
      retired: ["https://scene.example"],
    });
    compositor.dispose();
  });

  it("tells each page whether the card went a short while ago", async () => {
    const unsure = vi.spyOn(pageGraphics, "isUnsure", "get").mockReturnValue(true);
    try {
      const { compositor, pages } = opened();
      void compositor.still(1).catch(() => {});
      await settle();
      expect(pages[0]?.sent[1]).toMatchObject({ type: "setup", isCardUnsure: true });
      compositor.dispose();
    } finally {
      unsure.mockRestore();
    }
  });

  it("believes the browser that it holds WebGL back, also where nothing is known of a loss", async () => {
    const { compositor, pages } = opened();
    const asked = compositor.still(1).catch((error: unknown) => (error as StillFailed).failure);
    await settle();
    const [still] = questionsOf(pages[0]);
    const failure = { reason: "graphics", heldBack: true } as const;
    pages[0]?.say({ type: "still", request: still?.request ?? 0, failure });
    expect(await asked).toEqual({ reason: "graphics-lost" });
    compositor.dispose();
  });

  it("does not say that graphics are turned off while the browser holds them back", async () => {
    const unsure = vi.spyOn(pageGraphics, "isUnsure", "get");
    try {
      const { compositor, pages } = opened();
      const failure = { reason: "graphics" } as const;
      const ask = async () => {
        const asked = [
          compositor.still(1),
          compositor.look({ cells: [], columns: 1, texts: false }),
          compositor.glimpse(1),
        ].map((one) => one.catch((error: unknown) => error as StillFailed));
        await settle();
        const [still, look, glimpse] = questionsOf(pages[0]).slice(-3);
        pages[0]?.say({ type: "still", request: still?.request ?? 0, failure });
        pages[0]?.say({ type: "look", request: look?.request ?? 0, cell: 2, failure });
        pages[0]?.say({ type: "encode-answer", request: glimpse?.request ?? 0, failure });
        return Promise.all(asked);
      };
      unsure.mockReturnValue(true);
      const lately = (await ask()) as (StillFailed & { cell?: number })[];
      expect(lately.map((error) => error.failure.reason)).toEqual(Array(3).fill("graphics-lost"));
      expect(lately[1]?.cell).toBe(2);
      unsure.mockReturnValue(false);
      const usual = (await ask()) as StillFailed[];
      expect(usual.map((error) => error.failure.reason)).toEqual(Array(3).fill("graphics"));
      compositor.dispose();
    } finally {
      unsure.mockRestore();
    }
  });

  it("still takes a page that loads again by itself for one that forgot everything", async () => {
    const { compositor, pages } = opened();
    const still = failureOf(compositor.still(1));
    await settle();
    pages[0]?.say(lost);
    await settle();
    pages[1]?.say({ type: "ready" });
    await expect(still).resolves.toEqual({ reason: "compositor" });
    expect(pages).toHaveLength(2);
  });
});

describe("encoding in an export compositor", () => {
  const toEncode = { index: 0, seconds: 1, timestamp: 0, duration: 33333, keyFrame: true };

  it("starts the encoder, sends frames and ends, each once it is answered", async () => {
    const compositor = open();
    say({ type: "ready" });
    const chunks: unknown[] = [];
    const started = compositor.startEncoding(
      { codec: "avc1.640028", width: 2, height: 2 },
      (chunk) => chunks.push(chunk),
    );
    await vi.waitFor(() => expect(sent().at(-1)?.type).toBe("encode-start"));
    expect(sent().at(-1)).toMatchObject({ request: 1, config: { codec: "avc1.640028" } });
    say({ type: "encode-answer", request: 1 });
    await started;

    const encoded = compositor.encodeFrame(toEncode);
    await vi.waitFor(() => expect(sent().at(-1)?.type).toBe("encode-frame"));
    expect(sent().at(-1)).toEqual({ type: "encode-frame", request: 2, ...toEncode });
    const chunk = { data: new ArrayBuffer(1), key: true, timestamp: 0, duration: 33333 };
    say({ type: "encoded", ...chunk });
    say({ type: "encode-answer", request: 2 });
    await encoded;
    expect(chunks).toEqual([
      { data: new ArrayBuffer(1), key: true, timestamp: 0, duration: 33333 },
    ]);

    const finished = compositor.finishEncoding();
    await vi.waitFor(() => expect(sent().at(-1)?.type).toBe("encode-end"));
    say({ type: "encode-answer", request: 3 });
    await finished;
    compositor.dispose();
  });

  it("gives the reason a frame has no picture", async () => {
    const compositor = open();
    say({ type: "ready" });
    const encoded = compositor.encodeFrame(toEncode).catch((error: unknown) => error);
    await vi.waitFor(() => expect(sent().at(-1)?.type).toBe("encode-frame"));
    const failure = { reason: "scene-frame", layer: "a", wanted: 30 };
    say({ type: "encode-answer", request: 1, failure });
    expect(((await encoded) as StillFailed).failure).toEqual(failure);
    compositor.dispose();
  });

  it("hears nothing from the encoder once it is gone", async () => {
    const compositor = open();
    say({ type: "ready" });
    const onChunk = vi.fn();
    void compositor
      .startEncoding({ codec: "vp09.00.40.08", width: 2, height: 2 }, onChunk)
      .catch(() => {});
    await vi.waitFor(() => expect(sent().at(-1)?.type).toBe("encode-start"));
    compositor.dispose();
    say({ type: "encoded", data: new ArrayBuffer(1), key: true, timestamp: 0, duration: 1 });
    expect(onChunk).not.toHaveBeenCalled();
  });
});

describe("what an encoder of the sandbox gives back", () => {
  const chunk = { key: true, timestamp: 0, duration: 33_333 };

  it("is copied into bytes of this page", () => {
    const data = new Uint8Array([1, 2, 3]).buffer;
    const description = new Uint8Array([9, 9]);
    const own = ownChunk({ ...chunk, data, decoderConfig: { codec: "avc1.64001e", description } });
    if (typeof own === "string") throw new Error(own);
    expect([...new Uint8Array(own.data)]).toEqual([1, 2, 3]);
    expect(own.data).not.toBe(data);
    expect([...new Uint8Array(own.decoderConfig?.description as ArrayBuffer)]).toEqual([9, 9]);
  });

  it("is no chunk when its bytes are a number or only look like bytes, and nothing gets made", () => {
    expect(ownChunk({ ...chunk, data: 2 ** 31 })).toBe("data");
    expect(ownChunk({ ...chunk, data: { length: 2 ** 31, byteLength: 2 ** 31 } })).toBe("data");
    expect(ownChunk({ ...chunk, data: [1, 2, 3] })).toBe("data");
    expect(ownChunk(7)).toBe("chunk");
  });

  it("is no chunk with a description larger than any decoder needs", () => {
    const data = new ArrayBuffer(1);
    const description = new ArrayBuffer(MAX_DESCRIPTION_BYTES + 1);
    const decoderConfig = { codec: "avc1.64001e", description };
    expect(ownChunk({ ...chunk, data, decoderConfig })).toBe("description");
    const odd = { codec: "avc1.64001e", description: { length: 3 } };
    expect(ownChunk({ ...chunk, data, decoderConfig: odd })).toBe("description");
    expect(ownChunk({ ...chunk, data, decoderConfig: { codec: 7 } })).toBe("codec");
  });
});

describe("a glimpse of a frame", () => {
  const cells = GLIMPSE_SIZE.width * GLIMPSE_SIZE.height;
  const text = { layer: "a", text: "标题", x: 0.1, y: 0.2, width: 0.3, height: 0.1 };

  it("is taken as a picture of its size, with the texts that are some", () => {
    const own = ownGlimpse({
      gray: new Uint8Array(cells).fill(7),
      texts: [text, { ...text, x: Number.NaN }, "no", { layer: "b" }],
    });
    expect(own?.gray).toHaveLength(cells);
    expect(own?.gray[0]).toBe(7);
    expect(own?.texts).toEqual([text]);
  });

  it("is nothing where it is not one", () => {
    expect(ownGlimpse(undefined)).toBeUndefined();
    expect(ownGlimpse({ gray: "no" })).toBeUndefined();
    expect(ownGlimpse({ gray: new Uint8Array(cells * 100) })).toBeUndefined();
  });
});
