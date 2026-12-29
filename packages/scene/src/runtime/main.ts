import type { SceneApiCode } from "@animaquill/core";
import { handleReach, readHandles, type ReadHandles } from "@animaquill/core/handles";
import { REGISTRATION_LIMITS } from "@animaquill/core/registration";
import { MESSAGE_RULES, weightOf } from "../budget.ts";
import { startCapture, type Capture } from "./capture.ts";
import { loadProject, type LoadedProject } from "../loader/project.ts";
import { pathOfVirtual } from "../loader/paths.ts";
import {
  pixelSizeOf,
  RUNTIME_VERSION,
  type FromScene,
  type SceneLoad,
  type ToScene,
  type SceneLook,
  MOST_ELEMENT_BOXES,
} from "../protocol.ts";
import { AnimationClock } from "./animations.ts";
import { ClipValues, CodeObjects, SceneParams } from "./content.ts";
import { ObjectPlaces } from "./places.ts";
import { PageElements } from "./elements.ts";
import { RegistrationSender } from "./registering.ts";
import { SceneClock } from "./clock.ts";
import { installFileAccess } from "./files.ts";
import { sealFrames } from "./frames.ts";
import { memoryCopies } from "./in-memory.ts";
import { ProblemLog } from "./problems.ts";
import { installRandom } from "./random.ts";
import { watchScreen } from "./screen.ts";
import { sealRealm } from "./seal.ts";
import {
  describeDocument,
  enterStage,
  keepCoversUnseen,
  keepDrawings,
  keepFocusAway,
  keepHistory,
  stageStyle,
  warnAboutTopLayer,
} from "./stage.ts";
import { measureTexts, measureBoxes } from "./texts.ts";
import { installTime, realTime } from "./time.ts";
import { Transport } from "./transport.ts";
import { watchWebGl } from "./webgl.ts";
import { clockOfScene } from "@animaquill/core/time-map";

/** The global that the rewritten project calls. */
const GLOBAL = "__aq";

/** How long a page may take to settle before the scene goes on without it. */
const SETTLE_LIMIT_MS = 10000;
/** How long a module may wait for something when what it waits for could be time passing. */
const WAITING_FOR_TIME_MS = 100;
/**
 * How long time waits for something that should only take a moment, like reading a blob. It can also
 * be something that waits for time to pass, like a module with a timer in it, so this is the most it
 * ever costs, once, and not with every step.
 */
const WORK_LIMIT_MS = 1000;
/** How long a frame waits for what is on it to be there. */
const CONTENT_LIMIT_MS = 3000;
/** How often a long walk says how far it got. */
const PROGRESS_EVERY_MS = 250;
const SIZE_POLL_MS = 10;

interface Boot {
  readonly code: Blob;
  readonly scene: SceneLoad;
}

const windowWithBoot = window as unknown as { aqBoot?: Boot };
const { scene } = windowWithBoot.aqBoot as Boot;
delete windowWithBoot.aqBoot;

/** The failure of the runtime itself. There is a limit to what a message can carry. */
const fail = (error: unknown) =>
  send({ type: "failed", message: String((error as Error)?.stack ?? error).slice(0, 2000) });

// The project shares this realm, so nothing here may depend on what it can replace.
const compositor = parent;
/** It answered `leave`, and says nothing after that. */
let hasLeft = false;
const postToCompositor = compositor.postMessage.bind(compositor);
// oxlint-disable-next-line unicorn/require-post-message-target-origin -- the compositor's sandbox has no origin to name
const send = (message: FromScene) => {
  if (!hasLeft) postToCompositor(message, "*");
};
const real = realTime();
const sleep = (ms: number) => new Promise<void>((resolve) => real.setTimeout(resolve, ms));

// A message to an own port takes one turn of the event loop, unlike a timer. All promises the
// project has open run before it arrives, and that is what a turn is for.
const { port1, port2 } = new MessageChannel();
let turned = () => {};
port1.addEventListener("message", () => turned());
port1.start();
/** For one at a time, which is whoever moves the scene through time. */
const nextTurn = () =>
  new Promise<void>((resolve) => {
    turned = resolve;
    port2.postMessage(undefined);
  });

/** Things that happen in real time and that the project is waiting for, with their limits. */
const work = new Map<Promise<unknown>, number>();
function track<T>(promise: Promise<T>): Promise<T> {
  work.set(promise, real.now() + WORK_LIMIT_MS);
  const done = () => void work.delete(promise);
  promise.then(done, done);
  return promise;
}

/** One thing may lead to the next, so this goes on until nothing follows any more. */
async function workDone(): Promise<void> {
  while (work.size > 0) {
    await sleep(1);
    const now = real.now();
    for (const [promise, limit] of work) {
      if (now < limit) continue;
      // From here on it can happen at any moment, and that is worth knowing.
      work.delete(promise);
      problems.report({ kind: "api", code: "slow-work" });
    }
  }
}

const screenFrame = () => new Promise<void>((resolve) => real.requestFrame(() => resolve()));

/**
 * The browser only delivers the events of animations on a frame of the screen, and an animation that
 * was just paused needs one frame to settle first. However long that takes: a page that nobody sees
 * gets none. Time stands still until then, because a walk that went on would pass what code does on
 * those events, and the picture would be wrong for good. The host hears that this is what it waits
 * for: nobody else can tell.
 */
async function eventsDelivered(): Promise<void> {
  send({ type: "screen", waits: true });
  await screenFrame();
  await screenFrame();
  send({ type: "screen", waits: false });
}

const random = installRandom(scene.seed);

const clock: SceneClock = new SceneClock(scene.fps, {
  turn: async () => {
    await nextTurn();
    if (work.size > 0) await workDone();
  },
  settle: () => animations.sync(),
  due: () => animations.due(),
  announce: async () => {
    let ran = animations.announce();
    if (animations.eventsWatched && animations.crossedEventPoint()) {
      await eventsDelivered();
      ran = true;
    }
    if (ran) await nextTurn();
    return ran;
  },
  failed: (error) => {
    // As if it had been thrown from a task of its own: the project's `onerror` runs, and so does ours.
    reportError(error);
  },
});

const animations = new AnimationClock(() => clock.now);

/** Time stands still until the project is there. The compositor asks again when it hears `ready`. */
let ready = false;

/**
 * Tells the editor what code registered. It hears of problems, so it comes first. What it reads
 * from the others is only read once the first frame ran.
 */
const registering = new RegistrationSender(
  {
    objects: () => objects.descriptors(),
    elements: () => elements.found,
    params: () => params.seen(),
    settled: () => objects.settled,
  },
  {
    send,
    report: (code, target) =>
      problems.report({ kind: "api", code, ...(target !== undefined && { target }) }),
    now: () => real.now(),
    later: (run, ms) => void real.setTimeout(run, ms),
  },
);

const problems = new ProblemLog(
  (problem) => {
    send({ type: "problem", problem });
    // What came after it in the code may never have registered.
    if (problem.kind === "error" || problem.kind === "rejection") registering.failed();
  },
  () => clock.frameNow,
);

/** A mistake in how the project uses `aq`, with the line it came from. */
const misused = (code: SceneApiCode, target?: string) =>
  problems.report({
    kind: "api",
    code,
    ...(target !== undefined && { target }),
    ...problems.caller(),
  });

/** Where the scene is in time, in seconds, which is what code reads values at. */
const seconds = () => clock.now / 1000;

/** The speed of the clip, and with it what its clock reads at a second of the scene. */
let clipTime = scene.time;
const clockAt = (at: number) => clockOfScene(clipTime, at);

const values = new ClipValues(scene.values);
const registeredMore = () => registering.changed();
const objects = new CodeObjects(values, seconds, registeredMore, clockAt);
const params = new SceneParams(scene.params, values, seconds, misused, registeredMore, clockAt);
const places = new ObjectPlaces();
const elements = new PageElements(
  values,
  (code, target) => problems.report({ kind: "api", code, ...(target !== undefined && { target }) }),
  REGISTRATION_LIMITS.elements,
);

/** Handles go again after a change, but not more often than this. */
const HANDLES_EVERY_MS = 40;
/** What the handles of a scene may cost the page they go to, also while somebody drags all the time. */
const HANDLES_BYTES_PER_SECOND = 256 * 1024;
/** What one message takes, less what the message itself weighs. */
const HANDLES_BYTES = MESSAGE_RULES.maxMessageBytes - 1024;
/** Somebody looks at the handles: the clip is selected, and nothing plays. */
let handlesWanted = false;
let playing = false;
let handlesTimer: number | undefined;
let handlesSent = Number.NEGATIVE_INFINITY;
let handlesEvery = HANDLES_EVERY_MS;
/** What went last, so that the same goes only once. */
let handlesText: string | undefined;

/** The elements somebody wants to know the places of, while nothing plays. */
let elementsWanted: readonly string[] = [];
let elementsTimer: number | undefined;
/** What went last, so that the same goes only once. */
let elementsText: string | undefined;

/** Says where the wanted elements are, on this frame. One that is not there stays out. */
function sendElements(): void {
  elementsTimer = undefined;
  if (elementsWanted.length === 0 || playing) return;
  const boxes = elementsWanted.flatMap((id) => {
    const rect = document.getElementById(id)?.getBoundingClientRect();
    return rect && rect.width > 0 && rect.height > 0
      ? [{ id, box: [rect.x, rect.y, rect.width, rect.height] as const }]
      : [];
  });
  const message = { type: "elements" as const, frame: clock.frame, boxes };
  const text = JSON.stringify(message);
  if (text === elementsText) return;
  elementsText = text;
  send(message);
}

/** What objects say about where they are may have changed, and so may elements of the page. */
function handlesChanged(): void {
  if (elementsWanted.length > 0 && !playing && ready) {
    elementsTimer ??= real.setTimeout(sendElements, HANDLES_EVERY_MS);
  }
  if (!handlesWanted || playing || !ready || handlesTimer !== undefined) return;
  const wait = Math.max(handlesEvery - (real.now() - handlesSent), 0);
  handlesTimer = real.setTimeout(sendHandles, wait);
}

/**
 * Says where the objects of the code are and what can be grabbed of them, on this frame. What does
 * not make sense stays out, as the editor would leave it out anyway, and people hear about it here,
 * where they can do something about it. What does not fit in a message stays out as well.
 */
function sendHandles(): void {
  handlesTimer = undefined;
  if (!handlesWanted || playing) return;
  const said = places.at(seconds(), (error) => problems.thrown("error", error));
  let read: ReadHandles;
  try {
    // What code returned can still run code of its own while it is read, a getter for one.
    read = readHandles(said, objects.descriptors(), handleReach(scene.view));
  } catch (error) {
    problems.thrown("error", error);
    return;
  }
  for (const { code, target } of read.problems) {
    problems.report({ kind: "api", code, ...(target !== undefined && { target }) });
  }
  const message = (count: number) => ({
    type: "handles" as const,
    frame: clock.position,
    handles: read.objects.slice(0, count),
  });
  let fits = read.objects.length;
  let weight = weightOf(message(fits), HANDLES_BYTES);
  if (weight > HANDLES_BYTES) {
    let low = 0;
    while (low < fits) {
      const middle = (low + fits + 1) >> 1;
      if (weightOf(message(middle), HANDLES_BYTES) > HANDLES_BYTES) fits = middle - 1;
      else low = middle;
    }
    weight = weightOf(message(fits), HANDLES_BYTES);
    problems.report({ kind: "api", code: "handles-too-many", target: "bytes" });
  }
  const sent = message(fits);
  const text = JSON.stringify(sent);
  if (text === handlesText) return;
  handlesText = text;
  handlesSent = real.now();
  handlesEvery = Math.max(HANDLES_EVERY_MS, (weight / HANDLES_BYTES_PER_SECOND) * 1000);
  send(sent);
}

/** Where the clip ends on the clock of the scene, in seconds, for `aq.duration`. */
let { duration } = scene;

/** How many pixels of its picture a unit takes right now, for `aq.canvasRatio`. */
let captureRatio = scene.capture;
/** A frame drew something by `aq.canvasRatio`, and has to draw it again when that changes. */
let drewByRatio = false;
let inFrameCallback = false;

/**
 * Outside of a frame callback it is the one of the export: what is drawn only once has to do for
 * every size. So it is on a page that nothing is captured from.
 */
function canvasRatio(): number {
  if (!inFrameCallback || !capture) return scene.view.pixelRatio;
  drewByRatio = true;
  return captureRatio;
}

const frameCallbacks = new Set<(seconds: number) => void>();

/**
 * These run again for the same frame, in any order, so they get the same numbers each time. Between
 * two frames, for slow motion, they run for that moment, with the numbers of the frame before it.
 */
function runFrameCallbacks(): void {
  for (const callback of frameCallbacks) {
    random.forFrame(clock.frame, () => {
      inFrameCallback = true;
      try {
        callback(clock.now / 1000);
      } catch (error) {
        reportError(error);
      } finally {
        inFrameCallback = false;
      }
    });
  }
}

/** Runs something on the next frame of the screen, which only comes while somebody sees this page. */
const onScreenFrame = (run: () => void) => void real.requestFrame(run);

/** Images that got their chance to be decoded. One that does not make it should not cost that twice. */
const decoded = new WeakSet<HTMLImageElement>();

/** Either way, this is as far as it is going to get. */
const imageLoaded = (image: HTMLImageElement) =>
  image.complete
    ? Promise.resolve()
    : new Promise<void>((done) => {
        image.addEventListener("load", () => done(), { once: true });
        image.addEventListener("error", () => done(), { once: true });
      });

/**
 * New images and fonts have to be there, or the frame would be missing them.
 *
 * `decode` takes the compositor of the browser, and while the frame is hidden that may not answer
 * however long it waits, also for an image that loaded long ago, and the frame cannot tell that it
 * is hidden. So that only happens on the way to a frame, when it shows. If the browser drew nothing
 * all that time, nothing is wrong with the images: they are there as soon as somebody sees them.
 */
async function contentReady(showing: boolean): Promise<void> {
  // The browser only looks for the fonts of text that it laid out.
  document.documentElement.getBoundingClientRect();
  const images = [...document.images];
  // A lazy image waits to come near the screen, and in a scene that may never happen.
  for (const image of images) if (image.loading === "lazy") image.loading = "eager";
  const undecoded = showing ? images.filter((image) => !decoded.has(image)) : [];
  for (const image of undecoded) decoded.add(image);
  const isOnScreen = undecoded.length > 0 ? watchScreen(onScreenFrame) : () => true;
  const settled = Promise.allSettled([
    document.fonts.ready,
    ...images.map(imageLoaded),
    ...undecoded.map((image) => image.decode()),
  ]);
  const inTime = await Promise.race([
    settled.then(() => true),
    sleep(CONTENT_LIMIT_MS).then(() => false),
  ]);
  if (inTime) return;
  if (isOnScreen()) problems.report({ kind: "api", code: "content-timeout" });
  // A large font takes longer on a slow computer: what shows by then is a frame without its text.
  void settled.then(() => transport.refresh());
}

const fps = scene.fps.num / scene.fps.den;

let lastProgress = 0;

/** What time it really is, whatever the clock of the scene says. */
const wall = () => real.origin + real.now();

const transport = new Transport(clock, {
  leaves: () => capture?.release(),
  turn: nextTurn,
  arrived: async () => {
    capture?.release();
    runFrameCallbacks();
    animations.sync();
    // What the clip says about elements comes last, so that it wins over code and animations.
    try {
      elements.apply(clockAt(seconds()));
    } catch (error) {
      reportError(error);
    }
    objects.firstFrameRan();
    registering.framesRan();
    handlesChanged();
    await contentReady(true);
    await capture?.take(clock.position);
  },
  retake: async () => capture?.take(clock.position),
  seeked: (request, frame, stateful) => send({ type: "seeked", request, frame, stateful }),
  needsReplay: (request, frame) => send({ type: "needs-replay", request, frame }),
  position: (frame) => send({ type: "position", frame }),
  walked: (frame) => {
    const now = real.now();
    if (now - lastProgress < PROGRESS_EVERY_MS) return;
    lastProgress = now;
    send({ type: "progress", frame });
  },
  left: (nonce) => {
    capture?.stop();
    send({ type: "left", nonce });
    hasLeft = true;
  },
  wall,
  onScreenFrame: (run) => real.requestFrame((at) => run(real.origin + at)),
  broke: (error) => fail(error),
  fps,
  rate: scene.fps,
});

function onMessage(event: MessageEvent<ToScene>): void {
  // A scene can reach its neighbours, and they can reach it. Only the compositor gets to say.
  if (event.source !== compositor) return;
  event.stopImmediatePropagation();
  const { data } = event;
  switch (data.type) {
    case "seek":
      playing = false;
      if (ready) transport.seek(data.request, data.frame, data.near);
      break;
    case "play":
      playing = data.base.rate > 0;
      if (ready) transport.play(data.base);
      break;
    case "pause":
      playing = false;
      transport.pause();
      handlesChanged();
      break;
    case "channels": {
      const changed = values.change(data.channels);
      if (changed.length === 0) break;
      params.changed(changed);
      // Nothing else would show it while the scene stands still.
      if (ready) transport.refresh();
      handlesChanged();
      break;
    }
    case "duration":
      if (data.seconds === duration) break;
      duration = data.seconds;
      if (ready) transport.refresh();
      handlesChanged();
      break;
    case "time":
      if (JSON.stringify(clipTime) === JSON.stringify(data.time ?? undefined)) break;
      clipTime = data.time ?? undefined;
      if (ready) transport.refresh();
      handlesChanged();
      break;
    case "handles":
      handlesWanted = data.on === true;
      // Somebody new looks, who has not heard anything yet.
      handlesText = undefined;
      handlesChanged();
      break;
    case "elements":
      elementsWanted = data.ids.slice(0, MOST_ELEMENT_BOXES);
      elementsText = undefined;
      handlesChanged();
      break;
    case "texts": {
      // What the page laid out for the frame it is on: nothing of it runs for this.
      let measured: SceneLook = { texts: [], more: false };
      try {
        measured = measureTexts((canvas) => capture?.hides(canvas) === true);
        if (data.boxes) measured = { ...measured, boxes: measureBoxes() };
      } catch (error) {
        reportError(error);
      }
      // One message that weighs too much would stop the scene.
      if (weightOf(measured, HANDLES_BYTES) > HANDLES_BYTES)
        measured = { texts: measured.texts.slice(0, 8), more: true };
      send({ type: "texts", request: data.request, ...measured });
      break;
    }
    case "picture-here":
      transport.landed();
      break;
    case "resolution":
      capture?.resize(pixelSizeOf(scene.view, data.capture));
      captureRatio = data.capture;
      if (!ready) break;
      // Code that never asked for the ratio does not run for this.
      if (drewByRatio) transport.refresh();
      else transport.retake();
      break;
    case "leave":
      // Also while the project loads, or after it failed: whoever asks waits for the answer.
      playing = false;
      handlesWanted = false;
      elementsWanted = [];
      transport.leave(data.nonce);
      break;
    case "ping":
      send({ type: "pong", nonce: data.nonce, clock: wall() });
      break;
    default:
  }
}

/** `document.open` removes every listener of the window, so this runs on both sides of it. */
function listen(): void {
  addEventListener("message", onMessage);
  addEventListener("error", problems.onError, true);
  // Order counts: nothing of the project may see a message of the compositor.
  addEventListener("unhandledrejection", problems.onRejection);
  addEventListener("securitypolicyviolation", problems.onBlocked);
}

const makeUrl = (content: Blob | string, type: string) =>
  URL.createObjectURL(
    content instanceof Blob ? content.slice(0, content.size, type) : new Blob([content], { type }),
  );

/** The project's own global. Code in a scene talks to the editor through this and nothing else. */
function installApi(project: LoadedProject): void {
  const assets = new Map<string, string>();
  const asset = (id: string) => {
    const known = assets.get(id);
    if (known !== undefined) return known;
    const file = scene.assets.get(id);
    if (!file) {
      problems.report({ kind: "api", code: "missing-asset", target: String(id) });
      return "data:,";
    }
    const url = URL.createObjectURL(file);
    assets.set(id, url);
    return url;
  };
  const frame = (callback: (seconds: number) => void) => {
    frameCallbacks.add(callback);
    return () => void frameCallbacks.delete(callback);
  };
  const { width, height, pixelRatio, format, language } = scene.view;
  Object.defineProperty(globalThis, "aq", {
    value: Object.freeze({
      runtime: RUNTIME_VERSION,
      view: Object.freeze({ width, height, pixelRatio, format, language }),
      asset,
      get duration() {
        return duration;
      },
      get canvasRatio() {
        return canvasRatio();
      },
      frame,
      object: (id: unknown, options: unknown) => {
        const object = objects.register(id, options, misused);
        places.note(object, options);
        // New functions can say something else about where it is.
        handlesChanged();
        return object;
      },
      param: (id: unknown, at?: unknown) => params.read(id, at),
    }),
    enumerable: true,
    // Scripts may declare a variable of that name, which cannot be done to what is fixed.
    configurable: true,
  });
  Object.defineProperty(globalThis, GLOBAL, {
    value: {
      spec: (specifier: string, from: string) =>
        project.specifier(String(specifier), pathOfVirtual(from)),
      load: track,
      head: () => {
        describeDocument(scene.view);
        document.currentScript?.remove();
      },
      body: () => {
        useStage();
        document.currentScript?.remove();
      },
    },
  });
}

let staged = false;
let capture: Capture | undefined;
/** For a scene that sends its pictures from memory. */
let copy: ReturnType<typeof memoryCopies> | undefined;

function useStage(): void {
  if (staged) return;
  staged = true;
  if (scene.stage !== "canvas") return;
  capture = startCapture(enterStage(pixelSizeOf(scene.view, scene.capture)), {
    send: (picture) => {
      postToCompositor({ type: "frame", ...picture }, "*", [picture.image]);
      transport.sent();
    },
    report: (code, target) =>
      problems.report({ kind: "api", code, ...(target !== undefined && { target }) }),
    animations: () => animations.current,
    sleep,
    onScreenFrame,
    again: () => transport.retake(),
    copy,
  });
}

const importModule = new Function("url", "return import(url)") as (url: string) => Promise<unknown>;

/** What is in the document ran, or it is waiting for time to pass, which only happens later. */
async function documentSettled(repair: () => ReadonlySet<string>): Promise<void> {
  if (document.readyState !== "complete") {
    await new Promise((resolve) => addEventListener("load", resolve, { once: true }));
  }
  // A page that ends in the middle of a tag can swallow what was meant to open the stage.
  useStage();
  const putRight = repair();
  const scripts = document.querySelectorAll<HTMLScriptElement>('script[type="module"][src]');
  const modules = Promise.allSettled([...scripts].map(({ src }) => importModule(src)));
  const done = modules.then(() => true);
  const inTime = await Promise.race([done, sleep(WAITING_FOR_TIME_MS).then(() => false)]);
  // A module with `await` in it can wait for anything, and time only passes after this.
  if (!inTime && !clock.waiting) await Promise.race([done, sleep(SETTLE_LIMIT_MS)]);
  await workDone();
  await contentReady(false);
  // SMIL only starts after the load event.
  await sleep(0);
  problems.release(putRight);
}

async function waitForSize(): Promise<void> {
  // A frame in another process learns its size some time after it started, and `100vh` would be 0.
  while (innerWidth === 0) await sleep(SIZE_POLL_MS);
}

async function main(): Promise<void> {
  listen();
  // As the browser has it, before anything here or in the project changes that.
  if (scene.inMemory) copy = memoryCopies();
  sealRealm();
  sealFrames(() => problems.report({ kind: "api", code: "frame-scripts" }));
  installTime(clock);
  keepHistory();
  keepDrawings();
  watchWebGl({
    // Before the picture of the frame that has to do without, and what its code says to it.
    onNone: (blocked) => send({ type: "no-webgl", blocked }),
    onThere: () => send({ type: "webgl-there" }),
    later: real.setTimeout,
  });
  keepCoversUnseen();
  keepFocusAway(() => problems.report({ kind: "api", code: "focus" }));
  warnAboutTopLayer((api) => problems.report({ kind: "api", code: "top-layer", target: api }));

  const project = await loadProject({
    entry: scene.entry,
    files: scene.files,
    makeUrl,
    head: `<style>${stageStyle(scene.view, scene.stage)}</style><script>${GLOBAL}.head()</script>`,
    body: `<script>${GLOBAL}.body()</script>`,
    global: GLOBAL,
    report: ({ code, file, line, column, target }) =>
      problems.report({
        kind: "loader",
        code,
        file,
        ...(line !== undefined && { line }),
        ...(column !== undefined && { column }),
        ...(target !== undefined && { target }),
      }),
  });
  if (project.html === "") {
    send({ type: "failed", message: "missing-entry" });
    return;
  }
  problems.sources = project.sources;
  installApi(project);
  const repair = installFileAccess({
    project,
    entry: scene.entry,
    files: scene.files,
    seed: scene.seed,
    global: GLOBAL,
    report: ({ code, file, target }) =>
      problems.report({ kind: "loader", code, file, ...(target !== undefined && { target }) }),
    workerFailed: problems.onError,
    workerStarted: () => problems.report({ kind: "api", code: "worker-timing" }),
    workletStarted: () => problems.report({ kind: "api", code: "worklet" }),
    track,
    shows: () => ready,
  });

  await waitForSize();

  document.open();
  listen();
  document.write(project.html);
  document.close();

  await documentSettled(repair);
  animations.start();
  animations.sync();
  ready = true;
  params.loaded();
  elements.scan(() => registering.changed());
  send({ type: "ready", width: innerWidth, height: innerHeight, clock: wall() });
  handlesChanged();
}

// Nothing can be drawn when this fails, so the compositor needs to hear it in so many words.
main().catch((error: unknown) => {
  fail(error);
});
