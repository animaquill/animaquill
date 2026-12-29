import code from "virtual:animaquill-scene-runtime";
import soundCode from "virtual:animaquill-sound-runtime";
import type { SceneTime } from "@animaquill/core/time-map";
import {
  MESSAGE_RULES,
  OriginPool,
  SceneHost,
  SoundHost,
  WATCHDOG_RULES,
  farewell,
  type SceneFailure,
  type SceneHostOptions,
  type SceneProblem,
  type TimeBase,
} from "../../src/index.ts";
import { COMPOSITOR, SCENES } from "../hosts.ts";
import type { Call, OpenScene, PictureInfo, Reply, SceneInfo } from "./messages.ts";

/**
 * Stands in for the compositor: it holds scenes and passes on what the test says. It takes orders
 * from its parent and nobody else, like the real one.
 */
const origins = new OriginPool(SCENES, COMPOSITOR);
const runtime = new Blob([code], { type: "text/javascript" });
const soundRuntime = new Blob([soundCode], { type: "text/javascript" });

/**
 * A message only gets built when `data` is read, which is what can do damage. So that is what tests
 * have to look at: `received` and `read` count what came from anywhere but the parent, and `strangers`
 * what got read of something that is not a frame of this page.
 */
const reads = { received: 0, read: 0, strangers: 0 };
const readData = Object.getOwnPropertyDescriptor(MessageEvent.prototype, "data")?.get;
const isFrameHere = (source: MessageEventSource | null) =>
  [...document.querySelectorAll("iframe")].some((frame) => frame.contentWindow === source);
Object.defineProperty(MessageEvent.prototype, "data", {
  get(this: MessageEvent) {
    if (this.source !== parent) {
      reads.read += 1;
      if (!isFrameHere(this.source)) reads.strangers += 1;
    }
    return readData?.call(this);
  },
});
addEventListener(
  "message",
  ({ source }) => {
    if (source !== parent) reads.received += 1;
  },
  true,
);

interface Scene {
  readonly host: SceneHost;
  readonly problems: SceneProblem[];
  readonly noWebGl: SceneInfo["noWebGl"][number][];
  readonly failures: SceneFailure[];
  readonly positions: number[];
  /** How many frames each of them was behind the time, as this page heard of it. */
  readonly behind: number[];
  readonly pictures: PictureInfo[];
  base?: TimeBase;
}

const SMALL = { width: 64, height: 36 };

/** All of a picture, to compare it with another one. */
function wholeOf(painter: OffscreenCanvasRenderingContext2D, image: ImageBitmap) {
  const all = painter.getImageData(0, 0, image.width, image.height).data.buffer;
  let hash = 2166136261;
  for (const pixel of new Uint32Array(all)) hash = Math.imul(hash ^ pixel, 16777619);
  const reduced = new OffscreenCanvas(SMALL.width, SMALL.height);
  const reducer = reduced.getContext("2d", { willReadFrequently: true });
  if (reducer) reducer.imageSmoothingQuality = "high";
  reducer?.drawImage(image, 0, 0, SMALL.width, SMALL.height);
  const small = reducer?.getImageData(0, 0, SMALL.width, SMALL.height).data ?? [];
  return { hash, small: [...small] };
}

/**
 * What a picture shows, as far as a test wants to know: its middle, two corners and, if it asks, all
 * of it.
 */
function look(frame: number, image: ImageBitmap, compare: boolean | undefined): PictureInfo {
  const { width, height } = image;
  const canvas = new OffscreenCanvas(width, height);
  const painter = canvas.getContext("2d", { willReadFrequently: true });
  painter?.drawImage(image, 0, 0);
  const at = (x: number, y: number) => [...(painter?.getImageData(x, y, 1, 1).data ?? [])];
  const middle = at(width / 2, height / 2);
  const corners = [at(1, 1), at(1, height - 2)];
  const whole = compare && painter ? wholeOf(painter, image) : undefined;
  last = canvas;
  image.close();
  return { frame, width, height, middle, corners, ...whole };
}

/** The picture that came last, for a test that wants to see all of it. */
let last: OffscreenCanvas | undefined;
/** The one that came last with `keepPicture`, by scene. */
const kept = new Map<number, ImageBitmap>();

const scenes = new Map<number, Scene>();
let nextScene = 1;

const blobOf = (content: string | { readonly base64: string }) =>
  typeof content === "string"
    ? new Blob([content])
    : new Blob([Uint8Array.from(atob(content.base64), (char) => char.charCodeAt(0))]);

const sceneOf = (id: number) => {
  const scene = scenes.get(id);
  if (!scene) throw new Error(`No scene ${id}`);
  return scene;
};

function open(scene: OpenScene) {
  const { files, assets, entry, stage, fps, seed, startHidden, seekAtOnce, watchdog } = scene;
  const { hello, loading, running, seekStallMs, seekLimitMs, replayBurst, replaysPerSecond } =
    watchdog ?? {};
  const { width, height } = scene.view ?? { width: 1280, height: 720 };
  const id = nextScene;
  nextScene += 1;
  const problems: SceneProblem[] = [];
  const noWebGl: SceneInfo["noWebGl"][number][] = [];
  const failures: SceneFailure[] = [];
  const positions: number[] = [];
  const behind: number[] = [];
  const pictures: PictureInfo[] = [];
  const options: SceneHostOptions = {
    mount: document.body,
    origins,
    runtime,
    load: {
      entry,
      files: new Map(Object.entries(files).map(([path, content]) => [path, blobOf(content)])),
      assets: new Map(Object.entries(assets ?? {}).map(([name, value]) => [name, blobOf(value)])),
      fps: { num: fps ?? 60, den: 1 },
      seed: seed ?? 1,
      duration: scene.duration ?? 60,
      params: scene.params ?? [],
      view: {
        width,
        height,
        pixelRatio: scene.pixelRatio ?? 1,
        format: "landscape",
        language: "en",
      },
      capture: scene.capture ?? scene.pixelRatio ?? 1,
      ...(scene.inMemory && { inMemory: true }),
    },
    ...(stage && { stage }),
    ...(scene.onlyOnce && { onlyOnce: true }),
    ...(scene.messageRules && { messageRules: { ...MESSAGE_RULES, ...scene.messageRules } }),
    place: (frame) => {
      const size = startHidden ? "width:0;height:0" : `width:${width}px;height:${height}px`;
      frame.style.cssText = `position:fixed;left:0;top:0;${size};border:0`;
      if (startHidden) {
        setTimeout(() => {
          frame.style.width = "1280px";
          frame.style.height = "720px";
        }, 1500);
      }
    },
    onProblem: (problem) => problems.push(problem),
    onNoWebGl: (blocked) =>
      noWebGl.push({ blocked, pictures: pictures.length, problems: problems.length }),
    onFailure: (failure) => {
      failures.push(failure);
      if (scene.closeOnFailure) host.close();
    },
    onPosition: (frame) => {
      positions.push(frame);
      const { base } = sceneOf(id);
      if (!base) return;
      const passed = performance.timeOrigin + performance.now() - base.at;
      behind.push(base.frame + (passed * base.rate * (fps ?? 60)) / 1000 - frame);
    },
    onPicture: ({ frame, image }) => {
      if (scene.closePictures) image.close();
      else if (scene.keepPicture) {
        kept.get(id)?.close();
        kept.set(id, image);
      } else pictures.push(look(frame, image, scene.comparePictures));
    },
    rules: {
      ...WATCHDOG_RULES,
      limitMs: {
        hello: hello ?? WATCHDOG_RULES.limitMs.hello,
        loading: loading ?? WATCHDOG_RULES.limitMs.loading,
        running: running ?? WATCHDOG_RULES.limitMs.running,
      },
      seekStallMs: seekStallMs ?? WATCHDOG_RULES.seekStallMs,
      seekLimitMs: seekLimitMs ?? WATCHDOG_RULES.seekLimitMs,
      // What a test asks for is meant as it says, however slow the computer is.
      ...(watchdog && { slowLimitMs: 0 }),
      replayBurst: replayBurst ?? WATCHDOG_RULES.replayBurst,
      replaysPerSecond: replaysPerSecond ?? WATCHDOG_RULES.replaysPerSecond,
    },
  };
  const host = new SceneHost(options);
  scenes.set(id, { host, problems, noWebGl, failures, positions, behind, pictures });
  if (scene.values) host.channels("start", scene.values);
  const opened = host.open();
  // Again and again, so that some of it arrives while the project is loading. The host holds this
  // back until the scene is ready, so it also goes straight to the frame, to see that it holds up.
  const asking =
    seekAtOnce === undefined
      ? undefined
      : setInterval(() => {
          void host.seek(seekAtOnce);
          for (const frame of document.querySelectorAll("iframe")) {
            frame.contentWindow?.postMessage({ type: "seek", request: 0, frame: seekAtOnce }, "*");
          }
        }, 2);
  return opened.then(() => {
    clearInterval(asking);
    return id;
  });
}

/** Those in use. One that is on its way out still is in the page for a while, see `Farewell`. */
const inUse = () => [...document.querySelectorAll<HTMLIFrameElement>("iframe:not([data-leaving])")];
const frames = () => inUse().length;

const methods: Readonly<Record<string, (...args: never[]) => unknown>> = {
  open,
  seek: (id: number, frame: number, near?: number) => sceneOf(id).host.seek(frame, near),
  play: (id: number, frame: number, rate = 1, time?: SceneTime, lastFrame?: number) => {
    const scene = sceneOf(id);
    scene.base = {
      frame,
      rate,
      at: performance.timeOrigin + performance.now(),
      ...(time && { time }),
      ...(lastFrame !== undefined && { last: lastFrame }),
    };
    scene.host.play(scene.base);
  },
  /** Where it is, as it said last. */
  position: (id: number) => sceneOf(id).host.position,
  behind: (id: number) => sceneOf(id).behind,
  duration: (id: number, seconds: number) => sceneOf(id).host.duration(seconds),
  pause: (id: number) => sceneOf(id).host.pause(),
  channels: (id: number, layer: string, channels: Readonly<Record<string, unknown>>) =>
    sceneOf(id).host.channels(layer, channels),
  resolution: (id: number, capture: number) => sceneOf(id).host.resolution(capture),
  /** Takes the scenes off the screen, or puts them back, while the page they are in stays on it. */
  offScreen: (is: boolean) => {
    for (const frame of inUse()) frame.style.left = is ? "200vw" : "0";
  },
  /** A frame that does not show takes no pictures. */
  show: (id: number, on: boolean) => {
    for (const frame of document.querySelectorAll("iframe")) {
      if (new URL(frame.src).origin === sceneOf(id).host.origin)
        frame.style.display = on ? "" : "none";
    }
  },
  close: (id: number) => {
    sceneOf(id).host.close();
    scenes.delete(id);
  },
  /** Makes a sound from one module, and says how that went. */
  sound: async (source: string) => {
    const problems: SceneProblem[] = [];
    const outcome = await new SoundHost({
      mount: document.body,
      origins,
      runtime: soundRuntime,
      load: {
        entry: "sounds/test/main.js",
        files: new Map([["sounds/test/main.js", new Blob([source])]]),
        duration: 1,
        frames: 48000,
        sampleRate: 48000,
        maxChannels: 2,
        seed: 1,
        params: {},
        limitMs: 20_000,
      },
      onProblem: (problem) => problems.push(problem),
    }).run();
    return { ok: outcome?.ok, reason: outcome && !outcome.ok ? outcome.reason : "", problems };
  },
  /** The editor found out which frame keeps writing to it. */
  evict: (index: number) => {
    const source = window[index] as Window | undefined;
    for (const { host } of scenes.values()) if (source) host.evict(source, "flood");
    farewell.evict(source ?? null);
  },
  info: (id: number): SceneInfo => {
    const { host, problems, noWebGl, failures, positions, pictures } = sceneOf(id);
    return {
      origin: host.origin,
      state: host.state,
      capture: host.capture,
      problems,
      noWebGl,
      failures,
      positions,
      pictures,
      frames: frames(),
    };
  },
  /** The editor had to take the keyboard back. */
  focusTaken: () => {
    for (const { host } of scenes.values()) host.focusTaken();
    farewell.focusTaken();
  },
  /** A frame on a scene origin that nothing starts. */
  bareFrame: (origin: string) => {
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts");
    frame.src = `${origin}/scene.html`;
    frame.style.cssText = "position:fixed;left:0;top:0;width:100px;height:100px;border:0";
    document.body.append(frame);
    return new Promise((resolve) => frame.addEventListener("load", () => resolve(true)));
  },
  frames,
  leaving: () => document.querySelectorAll("iframe[data-leaving]").length,
  /** Which frames there are, and which one is on top. Frames of a scene let the mouse through. */
  atPoint: () => {
    const all = inUse();
    for (const frame of all) frame.style.pointerEvents = "auto";
    const hit = document.elementFromPoint(100, 100);
    for (const frame of all) frame.style.pointerEvents = "none";
    return all.map((frame) => ({
      top: frame === hit,
      visible: frame.style.visibility !== "hidden",
      origin: new URL(frame.src).origin,
    }));
  },
  alive: () => true,
  /** The color in the middle of the picture that `keepPicture` kept, as it is by now. */
  kept: (id: number) => {
    const image = kept.get(id);
    if (!image) return undefined;
    const painter = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
    painter?.drawImage(image, -Math.floor(image.width / 2), -Math.floor(image.height / 2));
    return [...(painter?.getImageData(0, 0, 1, 1).data ?? [])];
  },
  /** The picture that came last, as base64 of a PNG. */
  picture: async () => {
    const bytes = new Uint8Array((await (await last?.convertToBlob())?.arrayBuffer()) ?? []);
    let text = "";
    for (const byte of bytes) text += String.fromCharCode(byte);
    return btoa(text);
  },
  reads: () => reads,
  /** Stands still for a while, like a page with a long task. */
  block: (ms: number) => {
    const end = performance.now() + ms;
    while (performance.now() < end);
    return true;
  },
};

async function answer({ call, method, args }: Call): Promise<Reply> {
  try {
    const value = await (methods[method] as (...args: unknown[]) => unknown)(...args);
    return { reply: call, value };
  } catch (error) {
    return { reply: call, error: String(error) };
  }
}

addEventListener("message", (event: MessageEvent<Call>) => {
  // Reading the data is what builds a message, so that comes after knowing who wrote it.
  if (event.source !== parent) return;
  void answer(event.data).then((reply) => parent.postMessage(reply, "*"));
});

parent.postMessage({ hello: true }, "*");
