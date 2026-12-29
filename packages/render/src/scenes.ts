import type { RenderLayer, RenderPlan, SceneSource } from "@animaquill/core";
import { lastMediaIn, rateAt } from "@animaquill/core/time-map";
import {
  MAX_SCENE_FRAME,
  clockOf,
  rangeOf,
  sceneFrameOf as frameOf,
  sceneViewOf,
  viewMatrix,
  frameInClip,
  mediaTimeOf,
  scenePositionAt,
  sceneTimeOf,
} from "@animaquill/core/view";
import {
  OriginPool,
  Pace,
  RUNTIME_VERSION,
  SceneHost,
  WATCHDOG_RULES,
  farewell,
  pixelSizeOf,
  type SceneFailure,
  type SceneHostOptions,
  type SceneHostState,
  type SceneProblem,
  type SceneLook,
  type SceneView,
  type TimeBase,
} from "@animaquill/scene";
import { scenesNear, showsAt } from "./cursor.ts";
import {
  SCENE_CORNER,
  sceneKey,
  type FromCompositor,
  type FullPicture,
  type PictureCover,
  type PlayBase,
  type SceneSetup,
  type SceneStatus,
  type SceneVersion,
  type ToCompositor,
  hungKey,
  isHung,
} from "./index.ts";
import { coverOf } from "./cover.ts";
import { StillFailed } from "./still.ts";
import type { SceneNow } from "./health.ts";
import type { FrameBudget } from "./frame-budget.ts";
import { SceneReel } from "./scene-reel.ts";
import { isTurned } from "./turned-reader.ts";

export { MAX_SCENE_FRAME, frameOf };

/** For `SceneSetup.hasDeadline`. */
const DEADLINE_RULES = { ...WATCHDOG_RULES, slowLimitMs: 0 };

/** Going over a clip and back again should not cost a new process each way. */
const LINGER_MS = 3000;

/**
 * How far past the frame that somebody pauses at a scene may stay. While it plays it gets a little
 * ahead now and then, and code that draws frame by frame cannot go back without starting over from
 * the first one. Stopping is not worth that: the picture stays where it got to until somebody moves
 * the playhead.
 */
const PAUSE_SLACK_MS = 500;
/**
 * How long the picture of a frame may come after the scene said it got there. It comes before that,
 * unless the capture failed or has to wait for a screen, and that wait does not count.
 */
export const PICTURE_GRACE_MS = 5000;

/** A clip so many times as slow still knows enough of its frames ahead, see `SceneReel`. */
const MOST_REPEATS = 10;

const GRACE_STEP_MS = 250;

/**
 * How often the editor hears where the picture of a layer has something, at most, while a drag has
 * its scene draw again and again. Where that takes long, as without a graphics card, it is so many
 * times as long apart, and the drag goes on.
 */
export const COVER_EVERY_MS = 100;
const COVER_PAUSE = 5;
const NOTHING: PictureCover = { columns: 1, rows: 1, cells: Uint8Array.of(0) };
const EVERYTHING: PictureCover = { columns: 1, rows: 1, cells: Uint8Array.of(255) };

/** What a canvas can have. A clip box can be anything, and a scene is not worth losing the tab. */
const MAX_PICTURE_SIDE = 8192;

/** What this takes care of. */
type SceneMessage = Extract<
  ToCompositor,
  {
    type:
      | "setup"
      | "skip"
      | "scene-files"
      | "scene-retry"
      | "evict"
      | "play"
      | "pause"
      | "handles"
      | "elements";
  }
>;

/** What this needs of a scene. */
export type Host = Pick<
  SceneHost,
  | "open"
  | "close"
  | "seek"
  | "play"
  | "pause"
  | "channels"
  | "duration"
  | "time"
  | "handles"
  | "resolution"
  | "evict"
  | "focusTaken"
  | "state"
  | "origin"
  | "position"
  | "stateful"
> &
  Partial<Pick<SceneHost, "texts" | "elements">>;

export interface SceneLayersOptions {
  /** Where frames go. */
  readonly mount: HTMLElement;
  /** The code that runs in a scene, only made when a scene needs it. */
  readonly runtime: () => Blob;
  readonly send: (message: FromCompositor) => void;
  /** There is something new to show. */
  readonly redraw: () => void;
  /** What pictures of scenes that play backwards may take, together with frames of videos. */
  readonly budget?: () => FrameBudget;
  /** Whether each frame after the other gets asked for, as in an export. */
  readonly inOrder?: () => boolean;
  readonly makeHost?: (options: SceneHostOptions) => Host;
  readonly linger?: (run: () => void, ms: number) => () => void;
  /** Runs something after a while of the page being on the screen. */
  readonly grace?: (run: () => void, ms: number) => () => void;
  /** Where a picture has something. */
  readonly cover?: (picture: ImageBitmap) => PictureCover | undefined;
  readonly now?: () => number;
  /** Runs something a moment later. */
  readonly later?: (run: () => void, ms: number) => () => void;
}

/** One picture of a scene, which stays usable for as long as somebody holds on to it. */
export class HeldPicture {
  readonly image: ImageBitmap;
  /** The frame of the scene this is a picture of. */
  readonly frame: number;
  /** How many of its pixels a unit of the world takes. */
  readonly capture: number;
  #holders = 0;
  #replaced = false;

  constructor(image: ImageBitmap, frame: number, capture: number) {
    this.image = image;
    this.frame = frame;
    this.capture = capture;
  }

  hold(): this {
    this.#holders += 1;
    return this;
  }

  release = (): void => {
    this.#holders -= 1;
    this.#closeIfDone();
  };

  /** A newer one came. A frame being drawn may still need this one. */
  replace(): void {
    this.#replaced = true;
    this.#closeIfDone();
  }

  #closeIfDone(): void {
    if (this.#replaced && this.#holders === 0) this.image.close();
  }
}

/** What a scene gets to run, once it came from the editor. */
interface SceneContent {
  readonly files: ReadonlyMap<string, Blob>;
  readonly assets: ReadonlyMap<string, Blob>;
}

/** A scene that was started for a layer, in one state of the project. */
interface Run {
  readonly key: string;
  /** What it runs. Its clip can have another one since. */
  readonly source: SceneSource;
  readonly host: Host;
  /** How many pixels of its pictures a unit of the world should take now. */
  capture: number;
  /**
   * The frame it was last sent to, which can be between two for a clip with a speed. Undefined
   * while it follows the time.
   */
  frame: number | undefined;
  /** How far past that it may stay, see `PAUSE_SLACK_MS`. */
  near?: number;
  /** It stopped a little past `frame` and stays there. */
  ahead?: boolean;
  /** What it got of what the clip holds for it, by path, as text to tell a change by. */
  readonly sent: Map<string, { readonly value: unknown; readonly text: string }>;
  /** The speed of the clip as it got it, as text. */
  time?: string | undefined;
  /** Its code wanted WebGL and its page got none. `blocked` when the browser said that it holds it back. */
  withoutWebGl?: { readonly blocked: boolean };
  /** It was started because there is WebGL again, which happens once. */
  isAgain?: boolean;
  /** Says what went wrong in it while WebGL is held back, which may be all that is wrong. */
  readonly unsaid: (() => void)[];
}

/** Somebody who only takes the picture of one frame. */
interface ExactWait {
  readonly frame: number;
  readonly got: (picture: HeldPicture) => void;
  readonly failed: (reason: StillFailed) => void;
  stopGrace: (() => void) | undefined;
}

/** A clip with a scene. It can have two runs: the new one takes over when it has a picture. */
interface Entry {
  layer: RenderLayer;
  current: Run | undefined;
  next: Run | undefined;
  picture: HeldPicture | undefined;
  /** How many pictures of different frames came, for how well it keeps up. */
  pictures: number;
  status: SceneStatus;
  /** What it was `ready` or `stopped` with, if anything ran for that. */
  ran: Run | undefined;
  stopLingering: (() => void) | undefined;
  /** The frame the scene last said it got to, as long as nothing else was asked since. */
  reached: number | undefined;
  exact: ExactWait | undefined;
  /** Pictures of its current run for playing it backwards, where it cannot go back by itself. */
  reel: SceneReel | undefined;
  /** See `SceneReel.late`. Pausing ends a reel, and the next one is no faster. */
  late: number;
  /** What the editor heard last of where its picture has something, and when it can hear more. */
  covered:
    | {
        readonly picture: HeldPicture;
        readonly cover: PictureCover | undefined;
        readonly next: number;
      }
    | undefined;
  /** Stops what is going to say it of the newest picture. */
  stopCover: (() => void) | undefined;
}

/** What failed for good, which stays out until it changes or somebody asks, wherever people go. */
interface Failed {
  readonly key: string;
  readonly status: SceneStatus;
}

/** A little longer than scenes look for WebGL, which is longer than a browser holds it back for. */
const WEBGL_LIMIT_MS = 185_000;

/** A picture of a scene that has to do without WebGL for a while is not one to give out. */
const heldBack = () => new StillFailed({ reason: "graphics", heldBack: true });

const isScene = (layer: RenderLayer): layer is RenderLayer & { source: SceneSource } =>
  layer.source.kind === "scene";

const versionOf = ({ scene, revision, params }: SceneSource): SceneVersion => ({
  scene,
  revision,
  params,
});

const contentKey = ({ scene, revision }: Pick<SceneSource, "scene" | "revision">) =>
  `${scene}\n${revision}`;

/** A page behind another tab gets no paint, and that is no reason to give up on a scene. */
function whileOnScreen(run: () => void, ms: number): () => void {
  let left = ms;
  const timer = setInterval(() => {
    if (document.visibilityState !== "visible") return;
    left -= GRACE_STEP_MS;
    if (left > 0) return;
    clearInterval(timer);
    run();
  }, GRACE_STEP_MS);
  return () => clearInterval(timer);
}

/**
 * Code that does not parse never ran, so what a new state of a scene shows without it says nothing
 * about what somebody wrote. It is the moment to stay with the picture that worked. Code that ran
 * and threw is different: it may be most of what people want to see.
 */
const isNotCode = ({ kind, message }: SceneProblem) =>
  kind === "error" && message !== undefined && /\bSyntaxError\b/.test(message);

/** Plans come from another page, so the same speed is another object every time. */
const isSameTime = (one: RenderLayer["time"], other: RenderLayer["time"]): boolean =>
  one === other || JSON.stringify(one) === JSON.stringify(other);

/** Whether a clip gets to a moment of its scene that no scene can get to, by its offset or rate. */
export function isOutOfReach(
  layer: RenderLayer,
  { num, den }: RenderPlan["scenes"]["fps"],
): boolean {
  const { start, end } = rangeOf(layer);
  const last = Math.max(mediaTimeOf(layer, start), mediaTimeOf(layer, end));
  return !(((layer.time?.loop ?? last) * num) / den <= MAX_SCENE_FRAME);
}

/** How many pixels of a picture a unit of the world takes, as the camera has it. */
function ratioOn(
  layer: RenderLayer,
  { stage }: RenderPlan,
  picture: Pick<RenderPlan, "width" | "height" | "camera">,
): number {
  const { width, height } = sceneViewOf(layer, stage);
  const [a, b] = viewMatrix(picture, 0);
  return Math.min(Math.hypot(a, b), MAX_PICTURE_SIDE / Math.max(width, height));
}

/**
 * How many pixels of its picture a unit of the world takes, for a scene of a plan: those of the
 * output, also where a camera that stands still comes closer, as for a part of the picture rendered
 * large.
 */
export const captureOf = (layer: RenderLayer, plan: RenderPlan): number =>
  ratioOn(layer, plan, plan);

/**
 * What the code of a scene sees: one unit of the world is one CSS pixel. Its `pixelRatio` is the one
 * of the whole picture as it would be exported, whatever this plan draws of that and how sharp.
 */
export function viewOf(layer: RenderLayer, plan: RenderPlan, full: FullPicture = plan): SceneView {
  const { width, height } = sceneViewOf(layer, plan.stage);
  return {
    width,
    height,
    pixelRatio: ratioOn(layer, plan, { camera: plan.camera, ...full }),
    format: plan.scenes.format,
    language: plan.scenes.language,
  };
}

/**
 * What a scene is told of where its clip ends, also where a join shows it for longer: see
 * `lastMediaIn`, or where the whole clip ended for a part of one that was cut.
 */
const endOnClock = (layer: RenderLayer): number =>
  layer.sourceEnd ??
  lastMediaIn(layer.time, clockOf(layer, layer.start), clockOf(layer, layer.end));

/**
 * The frame a scene should be on and the one it shows. With a speed these are counted in frames of
 * the picture, one of which can be several of the scene or a part of one.
 */
export function paceOf(
  layer: RenderLayer,
  seconds: number,
  frame: number,
  fps: RenderPlan["scenes"]["fps"],
): { readonly wanted: number; readonly shown: number } {
  const { time } = layer;
  if (!time) return { wanted: frameOf(clockOf(layer, seconds), fps), shown: frame };
  const wanted = frameInClip(layer, seconds, fps);
  const rate = rateAt(time, clockOf(layer, seconds));
  if (rate === 0) return { wanted, shown: wanted };
  const behind = (scenePositionAt(layer, seconds, fps) - frame) / rate;
  // It started over, and its picture is still one of the time around before.
  const around = ((time.loop ?? 0) * fps.num) / fps.den / Math.abs(rate);
  return { wanted, shown: wanted - (behind < -around / 2 ? behind + around : behind) };
}

/**
 * How a scene follows a time base from its own point of view. One that starts over at its end only
 * follows it for the time around that it is in `now`.
 */
export function baseFor(
  layer: RenderLayer,
  plan: RenderPlan,
  base: PlayBase,
  now = base.seconds,
): TimeBase {
  const { fps } = plan.scenes;
  const { rate } = base;
  // It waits for its clip, and the frames of a clip start on the first one of the clip, which can
  // be earlier for a join. Before its clock reads zero it stays on its first frame.
  const from = Math.max(base.seconds, rangeOf(layer).start);
  const at = base.at + ((from - base.seconds) * 1000) / (rate || 1);
  const time = sceneTimeOf(layer, Math.max(now, from));
  const { until } = base;
  if (time) {
    // Its frames are those of the picture, counted from its clip, and the scene knows its speed.
    const passed = frameInClip(layer, from, fps);
    const over = ((from - layer.start) * fps.num) / fps.den - passed;
    const since = (over * fps.den * 1000) / fps.num / (rate || 1);
    const last = until === undefined ? {} : { last: frameInClip(layer, until, fps) };
    return { frame: passed, at: at - since, rate, time, ...last };
  }
  const exact = (clockOf(layer, from) * fps.num) / fps.den;
  const frame = frameOf(clockOf(layer, from), fps);
  const late =
    frame === MAX_SCENE_FRAME ? 0 : ((exact - frame) * fps.den * 1000) / fps.num / (rate || 1);
  const last = until === undefined ? {} : { last: frameOf(clockOf(layer, until), fps) };
  return { frame, at: at - late, rate, ...last };
}

/**
 * The scenes of a plan, seen from the compositor: which ones have to be running, where they are in
 * time, and what they look like now. A scene is made ready before its clip comes up, like a video,
 * and goes away when its clip is out of reach. `SceneHost` takes care of one scene getting replaced
 * by itself. What happens here is for when the project changed: the new one starts next to the old
 * one, on another origin, and takes over when there is something to show.
 */
export class SceneLayers {
  readonly #options: SceneLayersOptions;
  readonly #entries = new Map<string, Entry>();
  readonly #contents = new Map<string, SceneContent>();
  /** What was asked for, and on which plan. An answer can stay away, see `#contentOf`. */
  readonly #asked = new Map<string, RenderPlan | undefined>();
  readonly #failed = new Map<string, Failed>();
  /** Scenes that hung or did harm, here or in the page before, by `hungKey`, see `isHung`. */
  readonly #hung = new Map<string, SceneStatus>();
  /** What was reported to write to the editor and got taken away for it, see `#evict`. */
  readonly #evicted = new Set<string>();
  #setup: SceneSetup | undefined;
  #origins: OriginPool | undefined;
  /** How long scenes take on this computer, which each of them shows for the others. */
  readonly #pace = new Pace();
  #plan: RenderPlan | undefined;
  /** What shows, with what is being tried and dragged, which is what scenes work out values of. */
  #shown: RenderPlan | undefined;
  /** What the plan is a smaller picture or a part of, see `FullPicture`. */
  #full: FullPicture | undefined;
  #shownLayers:
    { readonly plan: RenderPlan; readonly layers: Map<string, RenderLayer> } | undefined;
  #seconds = 0;
  #base: PlayBase | undefined;
  /** The layers whose scenes say where the objects of their code are. */
  #handlesFor: ReadonlySet<string> = new Set();
  /** The elements whose places scenes say, by layer. */
  #elementsOf: ReadonlyMap<string, readonly string[]> = new Map();
  /** False once a page said that this browser cannot capture. */
  #canCapture = true;
  #nextSlot = 0;
  /** It was waited for long enough: this computer has no WebGL, and scenes are what they are. */
  #isWebGlMissing = false;
  #webGlLimit: ReturnType<typeof setTimeout> | undefined;

  constructor(options: SceneLayersOptions) {
    this.#options = options;
  }

  /** Whether a message is for this. Whoever calls this keeps the rest. */
  handle(message: ToCompositor): message is SceneMessage {
    switch (message.type) {
      case "setup":
        this.#setup = message;
        this.#origins = this.#poolOf(message);
        for (const [key, status] of message.hung ?? []) this.#hung.set(key, status);
        this.#follow();
        return true;
      case "skip":
        if (this.#setup) this.#setup = { ...this.#setup, skip: message.scenes };
        this.#follow();
        return true;
      case "scene-files": {
        const key = contentKey(message);
        const had = this.#contents.has(key);
        // A second answer: with a new plan it asks again while the first one is on its way.
        if (had && !message.more) return true;
        this.#contents.set(key, message);
        // More of the same scene: an asset whose file came back. What runs started without it.
        if (had) this.#renew(key, message);
        this.#follow();
        return true;
      }
      case "scene-retry":
        this.#retry(message.layer);
        return true;
      case "evict":
        this.#evict(message);
        return true;
      case "play":
        this.#play(message);
        return true;
      case "pause":
        this.#pause();
        return true;
      case "handles": {
        const before = this.#handlesFor;
        this.#handlesFor = new Set(message.layers);
        for (const entry of this.#entries.values()) {
          const { id } = entry.layer;
          const on = this.#handlesFor.has(id);
          entry.current?.host.handles(on);
          entry.next?.host.handles(on);
          if (on && !before.has(id)) this.#sayCover(entry);
        }
        return true;
      }
      case "elements":
        this.#elementsOf = message.of;
        for (const entry of this.#entries.values()) {
          const ids = message.of.get(entry.layer.id) ?? [];
          entry.current?.host.elements?.(ids);
          entry.next?.host.elements?.(ids);
        }
        return true;
      default:
        return false;
    }
  }

  #poolOf({ origins, compositor, retired = [], last }: SceneSetup): OriginPool | undefined {
    if (origins.length === 0) return undefined;
    const onRetire = (origin: string) => this.#options.send({ type: "origin-retired", origin });
    return new OriginPool(origins, compositor, { retired, last, onRetire });
  }

  /**
   * The plan or the time changed. Curves that changed count too: a box can get another size. Which
   * scenes run, and how large, goes by what is saved, so that trying something out does not open
   * them again. What they show of their clips goes by what `shown` has on top of that. `full` is what
   * the plan is a smaller picture or a part of, if it is.
   */
  follow(
    plan: RenderPlan | undefined,
    seconds: number,
    shown: RenderPlan | undefined = plan,
    full?: FullPicture,
  ): void {
    this.#full = full;
    this.#plan = plan;
    this.#shown = shown;
    this.#seconds = seconds;
    this.#follow();
  }

  /** The newest picture of a layer, to hold on to until it has been drawn. */
  pictureOf(layer: string): HeldPicture | undefined {
    return this.#entries.get(layer)?.picture?.hold();
  }

  /**
   * The picture of the frame the time says, and of no other, to hold on to until it has been drawn.
   * What a scene last had can be any frame, which is fine for a preview that moves on anyway. This
   * waits, and rejects with `StillFailed` when the scene is not going to get there. A scene that
   * hangs gets started again by its host, and this goes on waiting for that one.
   */
  exactPicture(layer: string): Promise<HeldPicture> {
    const entry = this.#entries.get(layer);
    const plan = this.#plan;
    if (!entry || !plan) {
      const status: SceneStatus = { state: "closed" };
      return Promise.reject(new StillFailed({ reason: "scene", layer, status }));
    }
    const frame = this.#frameFor(entry.layer, plan);
    if (this.#lacksWebGl(entry)) return Promise.reject(heldBack());
    if (!this.#isHeldBack(entry.current) && this.#isExact(entry, entry.picture, frame))
      return Promise.resolve(entry.picture.hold());
    if (this.#isOut(entry)) return Promise.reject(this.#notRunning(entry));
    return new Promise((got, failed) => {
      this.#endExact(entry, this.#notRunning(entry));
      entry.exact = { frame, got, failed, stopGrace: undefined };
      // What stayed a little ahead is fine to look at, and not the frame: it goes back after all.
      for (const run of [entry.current, entry.next]) {
        if (run?.ahead) void this.#goTo(entry, run, frame);
      }
      this.#expectPicture(entry);
    });
  }

  /**
   * Whether a run goes without WebGL only for now. One that was started again for that and still has
   * none has another reason, unless the browser says so.
   */
  #isHeldBack(run: Run | undefined): boolean {
    if (!run?.withoutWebGl || this.#isWebGlMissing) return false;
    return run.withoutWebGl.blocked || (this.#setup?.isCardUnsure === true && !run.isAgain);
  }

  /** Whether that is so of what a clip shows, and nothing better is on its way. */
  #lacksWebGl({ current, next }: Entry): boolean {
    return this.#isHeldBack(current) && (!next || this.#isHeldBack(next));
  }

  #onNoWebGl(entry: Entry, run: Run, blocked: boolean): void {
    run.withoutWebGl = { blocked: blocked || run.withoutWebGl?.blocked === true };
    if (!this.#isHeldBack(run)) return;
    if (this.#lacksWebGl(entry)) this.#endExact(entry, heldBack());
    clearTimeout(this.#webGlLimit);
    this.#webGlLimit = setTimeout(() => this.#endWebGl(), WEBGL_LIMIT_MS);
  }

  /**
   * A scene that had to do without WebGL would get some now: it starts over, and takes over once it
   * has a picture, as after a change. Once, or one that gets none for a reason of its own would go
   * on for ever.
   */
  #onWebGlThere(entry: Entry, run: Run): void {
    const plan = this.#plan;
    const { layer, current, next } = entry;
    // What a run has that started since shows by itself.
    if (!plan || run !== (next ?? current) || run.isAgain || !isScene(layer)) return;
    if (!this.#isHeldBack(run)) return;
    // Nobody sees it. When its clip comes back it starts anew.
    if (entry.stopLingering) {
      this.#close(entry);
      return;
    }
    const content = this.#contents.get(contentKey(layer.source));
    const isNow = run.key === this.#keyOf(layer, plan) && run.host.state !== "stopped";
    if (!content || !isNow) return;
    next?.host.close();
    entry.next = this.#start(entry, run.key, content, plan);
    entry.next.isAgain = true;
  }

  /** Nobody waits for WebGL any more, so what went wrong without it is what is wrong. */
  #endWebGl(): void {
    const held = [...this.#runs()].filter((run) => this.#isHeldBack(run));
    if (held.length === 0) return;
    this.#isWebGlMissing = true;
    for (const { unsaid } of held) for (const say of unsaid.splice(0)) say();
  }

  /** Whether a picture is of the frame, with the pixels the plan has for it. */
  #isExact(
    { layer, current }: Entry,
    picture: HeldPicture | undefined,
    frame: number,
  ): picture is HeldPicture {
    return picture?.frame === frame && this.#hasPixels(layer, picture, current?.capture);
  }

  /** Whether a picture has the pixels it would have at this capture: the same number, or as good. */
  #hasPixels(layer: RenderLayer, picture: HeldPicture, capture: number | undefined): boolean {
    if (picture.capture === capture) return true;
    const plan = this.#plan;
    if (capture === undefined || !plan) return false;
    const box = sceneViewOf(layer, plan.stage);
    const has = pixelSizeOf(box, picture.capture);
    const wants = pixelSizeOf(box, capture);
    return has.width === wants.width && has.height === wants.height;
  }

  /**
   * Where the text of the page of a layer is, on the frame it is on: right after `exactPicture`, the
   * frame of the picture. Nothing where it has no page or does not say.
   */
  async textsOf(layer: string, boxes = false): Promise<SceneLook | undefined> {
    const entry = this.#entries.get(layer);
    const run = entry?.current;
    const host = run?.host;
    // While its pictures come from a reel, the scene itself is somewhere else.
    if (entry?.reel && run && this.#plan) {
      this.#endReel(entry);
      await this.#goTo(entry, run, this.#frameFor(entry.layer, this.#plan));
    }
    return host?.texts?.(boxes);
  }

  /**
   * How far each scene on the picture is at a moment, for how well it keeps up. One that is still on
   * its way, or about to be replaced by what the project has now, says nothing about that.
   */
  paces(seconds: number): readonly SceneNow[] {
    const plan = this.#plan;
    if (!plan) return [];
    const paces: SceneNow[] = [];
    for (const { layer, current, next, picture, pictures, status } of this.#entries.values()) {
      if (!current || next || !picture || status.state !== "ready") continue;
      if (!showsAt(layer, seconds)) continue;
      paces.push({
        layer: layer.id,
        run: current,
        ...paceOf(layer, seconds, picture.frame, plan.scenes.fps),
        pictures,
      });
    }
    return paces;
  }

  /** Whether a layer has no picture and is not going to get one for now. */
  showsPlaceholder(layer: string): boolean {
    const entry = this.#entries.get(layer);
    return entry !== undefined && !entry.picture && this.#isOut(entry);
  }

  /** Whether a layer has no picture yet, and one is on its way. */
  isOpening(layer: string): boolean {
    const entry = this.#entries.get(layer);
    return entry !== undefined && !entry.picture && !this.#isOut(entry);
  }

  #isOut({ status: { state } }: Entry): boolean {
    const blocked = state === "unsupported" || state === "too-new" || state === "off";
    return blocked || state === "stopped" || this.#setup?.stage === "plain";
  }

  #notRunning({ layer: { id }, status }: Entry): StillFailed {
    const out =
      this.#setup?.stage === "plain" ? { ...status, state: "unsupported" as const } : status;
    return new StillFailed({ reason: "scene", layer: id, status: out });
  }

  #endExact(entry: Entry, reason: StillFailed): void {
    const wait = entry.exact;
    entry.exact = undefined;
    wait?.stopGrace?.();
    wait?.failed(reason);
  }

  /** The scene is on the frame, so that its picture should be here or nearly here. */
  #expectPicture(entry: Entry): void {
    const wait = entry.exact;
    if (!wait || wait.stopGrace || entry.reached !== wait.frame) return;
    // It waits for the run that takes over from this one.
    if (this.#isHeldBack(entry.current)) return;
    const grace = this.#options.grace ?? whileOnScreen;
    wait.stopGrace = grace(() => {
      const { id } = entry.layer;
      const got = entry.picture?.frame;
      this.#endExact(
        entry,
        new StillFailed({
          reason: "scene-frame",
          layer: id,
          wanted: wait.frame,
          ...(got !== undefined && { got }),
        }),
      );
    }, PICTURE_GRACE_MS);
  }

  /** Something in here took the keyboard, and only a host can tell whose it was. */
  focusTaken(): void {
    for (const run of this.#runs()) run.host.focusTaken();
    farewell.focusTaken();
  }

  *#runs(): Generator<Run> {
    for (const { current, next } of this.#entries.values()) {
      if (current) yield current;
      if (next) yield next;
    }
  }

  /** The page goes, and no scene runs in it any more. Over once all of them are out of it. */
  leave(): Promise<void> {
    this.#plan = undefined;
    this.#base = undefined;
    for (const entry of this.#entries.values()) this.#close(entry);
    return farewell.empty();
  }

  /**
   * When frames came or went since, this is another one now. It gets reported again if it goes on.
   * One that is gone gets reported again as well, as long as what it wrote before that goes on
   * arriving in the editor, and another frame can be in its place by then.
   */
  #evict({ index, frames, sender }: Extract<ToCompositor, { type: "evict" }>): void {
    const report = `${sender} ${index} ${frames}`;
    if (window.length !== frames || this.#evicted.has(report)) return;
    const source = (window as unknown as Record<number, Window | undefined>)[index];
    if (!source) return;
    let isGone = farewell.evict(source);
    for (const run of this.#runs()) isGone = run.host.evict(source, "flood") || isGone;
    if (isGone) this.#evicted.add(report);
  }

  /** `run` is what is `ready` or `stopped`, unless that is for another reason than how it went. */
  #setStatus(entry: Entry, status: SceneStatus, run?: Run): void {
    const { state, reason, message, skipped } = entry.status;
    const same = state === status.state && reason === status.reason && message === status.message;
    // That another one went the same way is news, such as with new code.
    if (same && skipped === status.skipped && (!run || run === entry.ran)) return;
    entry.status = status;
    entry.ran = run;
    this.#options.send({
      type: "scene-status",
      layer: entry.layer.id,
      status,
      ...(run && { ran: versionOf(run.source) }),
    });
    if (this.#isOut(entry)) this.#endExact(entry, this.#notRunning(entry));
  }

  /** Which layers need a scene now: those on the picture, and those that are about to be. */
  #wanted(): readonly (RenderLayer & { source: SceneSource })[] {
    const scenes = (this.#plan?.layers ?? []).filter(isScene);
    return scenesNear(scenes, this.#seconds, this.#base !== undefined);
  }

  /** `slack` is how long past the frame it should be on a scene may stay, see `PAUSE_SLACK_MS`. */
  #follow(slack = 0): void {
    const plan = this.#plan;
    if (!plan || !this.#setup) return;
    const wanted = this.#wanted();
    const ids = new Set(wanted.map(({ id }) => id));
    for (const entry of this.#entries.values()) {
      if (!ids.has(entry.layer.id)) this.#leave(entry);
    }
    for (const layer of wanted) this.#keepUp(layer, plan);
    this.#forgetContent();
    // One that left stands still: whatever changed goes to it when its clip comes back.
    const here = [...this.#entries.values()].filter(({ stopLingering }) => !stopLingering);
    for (const entry of here) {
      this.#sendTime(entry);
      this.#sendValues(entry);
      this.#sendResolution(entry, plan);
    }
    for (const entry of here) {
      if (!this.#base || isTurned(entry.layer)) this.#seek(entry, plan, slack);
    }
  }

  /** A layer the way it shows. */
  #shownLayer(layer: RenderLayer): RenderLayer {
    const shown = this.#shown;
    if (!shown || shown === this.#plan) return layer;
    if (this.#shownLayers?.plan !== shown) {
      this.#shownLayers = {
        plan: shown,
        layers: new Map(shown.layers.map((one) => [one.id, one])),
      };
    }
    return this.#shownLayers.layers.get(layer.id) ?? layer;
  }

  #tellTime(entry: Entry, run: Run): void {
    const { layer } = entry;
    const time = sceneTimeOf(layer, this.#momentIn(layer));
    const text = time && JSON.stringify(time);
    if (run.time === text) return;
    this.#endReel(entry);
    run.time = text;
    run.host.time(time);
  }

  /** Where the keys of what the clip holds are goes by its speed. */
  #sendTime(entry: Entry): void {
    for (const run of [entry.current, entry.next]) if (run) this.#tellTime(entry, run);
  }

  /**
   * What changed of what a clip holds for its scene goes to each run of it. A run that just started
   * gets all of it, before it runs any code. Only what changed goes, because a drag changes one
   * value at a time and a skeleton has thousands. What is the same object is the same.
   */
  #sendValues(entry: Entry): void {
    const { id } = entry.layer;
    const content = this.#shownLayer(entry.layer).content ?? {};
    for (const run of [entry.current, entry.next]) {
      if (!run) continue;
      run.host.duration(endOnClock(entry.layer));
      const changes: Record<string, unknown> = {};
      let changed = false;
      for (const [path, value] of Object.entries(content)) {
        const known = run.sent.get(path);
        if (known?.value === value) continue;
        const text = JSON.stringify(value);
        run.sent.set(path, { value, text });
        if (known?.text === text) continue;
        changes[path] = value;
        changed = true;
      }
      for (const path of run.sent.keys()) {
        if (Object.hasOwn(content, path)) continue;
        run.sent.delete(path);
        changes[path] = null;
        changed = true;
      }
      if (!changed) continue;
      this.#endReel(entry);
      run.host.channels(id, changes);
    }
  }

  /** Other pixels for the same picture: whatever runs goes on, and is only captured differently. */
  #sendResolution(entry: Entry, plan: RenderPlan): void {
    const { layer, current, next } = entry;
    const capture = captureOf(layer, plan);
    for (const run of [current, next]) {
      if (!run || run.capture === capture) continue;
      this.#endReel(entry);
      run.capture = capture;
      run.host.resolution(capture);
    }
  }

  /**
   * The clip left the part of the timeline that counts, so its scene stops, and goes after a moment.
   * What it would draw until then nobody sees, and it takes time from those that show.
   */
  #leave(entry: Entry): void {
    if (entry.stopLingering) return;
    this.#endReel(entry);
    entry.current?.host.pause();
    entry.next?.host.pause();
    const linger = this.#options.linger ?? this.#lingerByTimer;
    entry.stopLingering = linger(() => this.#close(entry), LINGER_MS);
  }

  #lingerByTimer = (run: () => void, ms: number): (() => void) => {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  };

  #close(entry: Entry): void {
    entry.stopLingering?.();
    entry.stopCover?.();
    this.#endReel(entry);
    entry.current?.host.close();
    entry.next?.host.close();
    entry.picture?.replace();
    entry.status = { state: "closed" };
    this.#endExact(entry, this.#notRunning(entry));
    this.#entries.delete(entry.layer.id);
    this.#options.send({
      type: "scene-status",
      layer: entry.layer.id,
      status: { state: "closed" },
    });
  }

  #keepUp(layer: RenderLayer & { source: SceneSource }, plan: RenderPlan): void {
    const entry = this.#entryOf(layer);
    const wasGoing = entry.stopLingering !== undefined;
    // A join that comes or goes moves where it starts to show, without moving its clip.
    const moved =
      entry.layer.start !== layer.start ||
      entry.layer.offset !== layer.offset ||
      !isSameTime(entry.layer.time, layer.time) ||
      rangeOf(entry.layer).start !== rangeOf(layer).start;
    entry.stopLingering?.();
    entry.stopLingering = undefined;
    entry.layer = layer;
    if (wasGoing) {
      // Both stopped when it left. What changed since goes first, or the first picture of the frame
      // they go to would look as it did before.
      this.#sendTime(entry);
      this.#sendValues(entry);
      this.#sendResolution(entry, plan);
      for (const run of [entry.current, entry.next]) {
        if (run) this.#startMoving(entry, run, plan);
      }
    } else if (moved && this.#base && entry.current) {
      this.#startMoving(entry, entry.current, plan);
    } else if (this.#base && layer.time?.loop !== undefined) {
      // Its end came by while playing: it starts over.
      const time = JSON.stringify(sceneTimeOf(layer, this.#momentIn(layer)));
      for (const run of [entry.current, entry.next]) {
        if (run && run.time !== time) this.#startMoving(entry, run, plan);
      }
    }
    const blocked = this.#blocked(layer, plan);
    if (blocked) {
      this.#stopRuns(entry);
      this.#setStatus(entry, blocked);
      return;
    }
    // It may run after all: people said so, or its code is another one.
    if (entry.status.state === "off") this.#setStatus(entry, { state: "opening" });
    const key = this.#keyOf(layer, plan);
    const failed = this.#failed.get(layer.id);
    if (failed?.key === key) {
      this.#setStatus(entry, failed.status);
      return;
    }
    if (entry.current?.key === key) {
      // Taken back while the new one was on its way. It must not take over when it gets there.
      if (entry.next && entry.next.key !== key) {
        entry.next.host.close();
        entry.next = undefined;
      }
      // Or after that one stopped, which is over with this. No new picture has to come to say so.
      if (entry.status.state === "stopped" && entry.current.host.state === "ready")
        this.#setStatus(entry, { state: "ready" }, entry.current);
      return;
    }
    if (entry.next?.key === key) return;
    // Another clip of it hung or did harm, or it did so somewhere else in this page.
    const hung = this.#hung.get(hungKey(layer.source));
    if (hung) {
      entry.next?.host.close();
      entry.next = undefined;
      this.#setStatus(entry, hung);
      return;
    }
    const content = this.#contentOf(layer.source);
    if (!content) return;
    this.#failed.delete(layer.id);
    entry.next?.host.close();
    entry.next = undefined;
    const run = this.#start(entry, key, content, plan);
    if (entry.current) entry.next = run;
    else entry.current = run;
  }

  #entryOf(layer: RenderLayer): Entry {
    const known = this.#entries.get(layer.id);
    if (known) return known;
    const entry: Entry = {
      layer,
      current: undefined,
      next: undefined,
      picture: undefined,
      pictures: 0,
      status: { state: "opening" },
      ran: undefined,
      stopLingering: undefined,
      reached: undefined,
      exact: undefined,
      reel: undefined,
      late: 0,
      covered: undefined,
      stopCover: undefined,
    };
    this.#entries.set(layer.id, entry);
    this.#options.send({ type: "scene-status", layer: layer.id, status: entry.status });
    return entry;
  }

  /** Why a scene does not get started at all. */
  #blocked(
    layer: RenderLayer & { source: SceneSource },
    plan: RenderPlan,
  ): SceneStatus | undefined {
    if (this.#setup?.run === false) return { state: "off" };
    const { scene, revision } = layer.source;
    if (this.#setup?.skip?.includes(sceneKey(scene, revision)))
      return { state: "off", skipped: true };
    if (layer.source.runtime > RUNTIME_VERSION) return { state: "too-new" };
    if (isOutOfReach(layer, plan.scenes.fps)) {
      return { state: "stopped", reason: "failed", message: "frame-out-of-range" };
    }
    return this.#canCapture && this.#origins ? undefined : { state: "unsupported" };
  }

  /** Whatever ran for this clip is not going to show any more. */
  #stopRuns(entry: Entry): void {
    this.#endReel(entry);
    entry.current?.host.close();
    entry.next?.host.close();
    entry.reached = undefined;
    if (entry.picture) this.#dropPicture(entry);
    entry.current = undefined;
    entry.next = undefined;
  }

  /** There is a placeholder from here on. */
  #dropPicture(entry: Entry): void {
    entry.picture?.replace();
    entry.picture = undefined;
    entry.covered = undefined;
    this.#options.redraw();
    this.#sayCover(entry);
  }

  /**
   * Says where the picture of a layer has something, if the editor asks for that. Not while it
   * plays, where nobody can point at anything and each frame counts, nor of a picture from before
   * the scene got to the frame it is asked for: another one is on its way. Once it got there without
   * one, as where its page is hidden, that is the one people see, or they see nothing of it.
   */
  #sayCover(entry: Entry): void {
    const { layer, current, picture, covered } = entry;
    if (this.#base || !this.#handlesFor.has(layer.id) || current?.frame === undefined) return;
    const { frame } = current;
    const { revision } = current.source;
    const say = (cover: PictureCover | undefined) =>
      this.#options.send({ type: "scene-cover", layer: layer.id, revision, frame, cover });
    const isThere = entry.reached === frame;
    if (!picture) {
      // What stands in for one that does not get any is all over its frame, see `showsPlaceholder`.
      const seen = this.#isOut(entry) ? EVERYTHING : NOTHING;
      say(isThere ? seen : undefined);
      return;
    }
    // One that stayed a little ahead stands for the frame, see `PAUSE_SLACK_MS`.
    if (picture.frame !== frame && !current.ahead && !isThere) return;
    if (covered?.picture === picture) {
      say(covered.cover);
      return;
    }
    const now = this.#options.now ?? (() => performance.now());
    const startedAt = now();
    const wait = (covered?.next ?? startedAt) - startedAt;
    if (wait > 0) {
      const later = this.#options.later ?? this.#lingerByTimer;
      // Of whatever is the newest picture by then.
      entry.stopCover ??= later(() => {
        entry.stopCover = undefined;
        this.#sayCover(entry);
      }, wait);
      return;
    }
    const cover = (this.#options.cover ?? coverOf)(picture.image);
    const took = now() - startedAt;
    const next = startedAt + took + Math.max(COVER_EVERY_MS, took * COVER_PAUSE);
    entry.covered = { picture, cover, next };
    say(cover);
  }

  /**
   * Whatever makes a scene another one, which is what takes a new document. How many pixels it is
   * captured with is no part of that.
   */
  #keyOf(layer: RenderLayer & { source: SceneSource }, plan: RenderPlan): string {
    const { width, height, pixelRatio } = viewOf(layer, plan, this.#full);
    const { format, language, fps } = plan.scenes;
    return JSON.stringify([
      layer.source,
      width,
      height,
      pixelRatio,
      format,
      language,
      fps.num,
      fps.den,
    ]);
  }

  #contentOf(source: SceneSource): SceneContent | undefined {
    const key = contentKey(source);
    const content = this.#contents.get(key);
    if (content) return content;
    // The editor only answers for what its own plan shows, which can be a step behind or ahead of
    // this one, so an answer can stay away. A new plan asks again for whatever is still missing.
    if (!this.#asked.has(key) || this.#asked.get(key) !== this.#plan) {
      this.#asked.set(key, this.#plan);
      const { scene, revision } = source;
      this.#options.send({ type: "needs-scene", scene, revision });
    }
    return undefined;
  }

  /** What no layer needs any more stays out of memory. A running scene has its own copy. */
  #forgetContent(): void {
    const keep = new Set(
      this.#plan?.layers.filter(isScene).map(({ source }) => contentKey(source)),
    );
    for (const key of this.#contents.keys()) if (!keep.has(key)) this.#contents.delete(key);
    for (const key of this.#asked.keys()) if (!keep.has(key)) this.#asked.delete(key);
  }

  #place(frame: HTMLIFrameElement, { width, height }: SceneView): void {
    const slot = this.#nextSlot % SCENE_CORNER;
    this.#nextSlot += 1;
    Object.assign(frame.style, {
      position: "fixed",
      left: `calc(100vw - ${slot + 1}px)`,
      top: `calc(100vh - ${SCENE_CORNER - slot}px)`,
      width: `${width}px`,
      height: `${height}px`,
      border: "0",
      // The pixels it keeps there are over the picture or beside it, where nobody should see them.
      // Of nothing at all the browser would not draw it; the picture is taken inside, without this.
      opacity: "0.01",
    });
  }

  #start(entry: Entry, key: string, content: SceneContent, plan: RenderPlan): Run {
    const { layer } = entry;
    const { source } = layer as RenderLayer & { source: SceneSource };
    const view = viewOf(layer, plan, this.#full);
    const capture = captureOf(layer, plan);
    const avoid = entry.current?.host.origin;
    const { num, den } = plan.scenes.fps;
    const { stage } = this.#setup as SceneSetup;
    let run: Run | undefined;
    const options: SceneHostOptions = {
      mount: this.#options.mount,
      origins: this.#origins as OriginPool,
      runtime: this.#options.runtime(),
      load: {
        entry: source.entry,
        files: content.files,
        assets: content.assets,
        fps: { num, den },
        seed: source.seed,
        params: source.params,
        duration: endOnClock(layer),
        view,
        capture,
        ...(this.#setup?.picturesInMemory && { inMemory: true }),
      },
      ...(stage && { stage }),
      ...(avoid !== undefined && { avoid }),
      onlyOnce: this.#setup?.startsOver !== true,
      pace: this.#pace,
      ...(this.#setup?.hasDeadline && { rules: DEADLINE_RULES }),
      place: (frame) => this.#place(frame, view),
      onState: (state) => run && this.#onState(entry, run, state),
      onProblem: (problem) => run && this.#onProblem(entry, run, source.revision, problem),
      onFailure: (failure) => run && this.#onFailure(entry, run, failure),
      onNoWebGl: (blocked) => run && this.#onNoWebGl(entry, run, blocked),
      onWebGlThere: () => run && this.#onWebGlThere(entry, run),
      onPicture: ({ frame, image, capture: measured }) => {
        if (run) this.#onPicture(entry, run, new HeldPicture(image, frame, measured));
        else image.close();
      },
      onObjects: (registration) => {
        const { id } = entry.layer;
        const { revision } = source;
        this.#options.send({ type: "scene-objects", layer: id, revision, registration });
      },
      onObjectsUnsure: () => {
        const { id } = entry.layer;
        this.#options.send({ type: "scene-objects-unsure", layer: id, revision: source.revision });
      },
      onHandles: (frame, handles) => {
        const { id } = entry.layer;
        // Only a clip that is asked, which may have stopped on the way.
        if (!this.#handlesFor.has(id)) return;
        const { revision } = source;
        this.#options.send({ type: "scene-handles", layer: id, revision, frame, handles });
      },
      onElements: (frame, boxes) => {
        const { id } = entry.layer;
        const { revision } = source;
        this.#options.send({ type: "scene-elements", layer: id, revision, frame, boxes });
      },
    };
    const host = (this.#options.makeHost ?? ((all) => new SceneHost(all)))(options);
    const started: Run = {
      key,
      source,
      host,
      capture,
      frame: undefined,
      sent: new Map(),
      unsaid: [],
    };
    run = started;
    try {
      if (this.#handlesFor.has(layer.id)) host.handles(true);
      const elements = this.#elementsOf.get(layer.id);
      if (elements) host.elements?.(elements);
      void host.open();
      this.#startMoving(entry, started, plan);
    } catch (error) {
      // Nobody would ever close it: it would not be part of the clip yet.
      host.close();
      throw error;
    }
    return started;
  }

  /** Time only goes forwards by itself, so getting somewhere else always takes a seek first. */
  #startMoving(entry: Entry, run: Run, plan: RenderPlan): void {
    const { layer } = entry;
    this.#tellTime(entry, run);
    this.#endReel(entry);
    const frame = this.#frameFor(layer, plan);
    // Playing on from where somebody paused, one that stayed past it waits for the time to get there.
    const near = this.#base && run.frame === frame ? run.near : 0;
    void this.#goTo(entry, run, frame, near);
    // Backwards it does not go by itself: it gets asked for each frame.
    if (!this.#base || isTurned(layer)) return;
    run.frame = undefined;
    run.ahead = false;
    run.host.play(baseFor(layer, plan, this.#base, this.#momentIn(layer)));
  }

  /** The moment a layer is at: before it shows, where it starts to, and after that, its end. */
  #momentIn(layer: RenderLayer): number {
    const { start, end } = rangeOf(layer);
    return Math.min(Math.max(this.#seconds, start), end);
  }

  #frameFor(layer: RenderLayer, plan: RenderPlan): number {
    return scenePositionAt(layer, this.#momentIn(layer), plan.scenes.fps);
  }

  #seek(entry: Entry, plan: RenderPlan, slack: number): void {
    const frame = this.#frameFor(entry.layer, plan);
    if (this.#goesBack(entry, frame)) {
      const run = entry.current as Run;
      if (run.frame === frame && entry.reel) return;
      run.frame = frame;
      run.ahead = false;
      entry.reached = undefined;
      entry.reel ??= this.#reelOf(entry, run);
      entry.reel.want(this.#comingBack(entry.layer, plan));
      return;
    }
    this.#endReel(entry);
    const { num, den } = plan.scenes.fps;
    // Backwards it did not get anywhere by itself: it is where a reel had it draw, see `SceneReel`.
    const near = isTurned(entry.layer) ? 0 : Math.ceil((slack * num) / den / 1000);
    for (const run of [entry.current, entry.next]) {
      if (run && run.frame !== frame) void this.#goTo(entry, run, frame, near);
    }
  }

  /**
   * Whether a scene that keeps count shows frame after frame backwards, for which it would have to
   * start over each time, see `SceneReel`. Not for a single frame somebody goes to.
   */
  #goesBack({ layer, current, next, reel }: Entry, frame: number): boolean {
    if (!current || next || !isTurned(layer) || !this.#options.budget) return false;
    if (!this.#base && !this.#options.inOrder?.()) return false;
    const { stateful, position } = current.host;
    const last = current.frame;
    if (!stateful || last === undefined) return false;
    return reel ? frame <= last : position !== undefined && frame < position;
  }

  /** The frames a layer shows from now on, as far as each is earlier in the scene than the last. */
  #comingBack(layer: RenderLayer, plan: RenderPlan): readonly number[] {
    const { fps } = plan.scenes;
    const end = rangeOf(layer).end;
    const now = this.#momentIn(layer);
    const coming = [this.#frameFor(layer, plan)];
    // A slow clip shows each frame of its scene several times.
    for (let index = 1; index <= SceneReel.ahead * MOST_REPEATS; index += 1) {
      const seconds = now + (index * fps.den) / fps.num;
      const frame = scenePositionAt(layer, Math.min(seconds, end), fps);
      const last = coming.at(-1) as number;
      if (frame > last || seconds > end || coming.length >= SceneReel.ahead) break;
      if (frame < last) coming.push(frame);
    }
    return coming;
  }

  #reelOf(entry: Entry, run: Run): SceneReel {
    const reel: SceneReel = new SceneReel({
      isLive: this.#base !== undefined,
      late: entry.late,
      seek: (frame) => run.host.seek(frame),
      show: (picture) => entry.reel === reel && this.#showPicture(entry, picture),
      shows: (picture) => entry.picture === picture,
      failed: () => {
        if (entry.reel !== reel || run.frame === undefined) return;
        const { frame } = run;
        this.#endReel(entry);
        void this.#goTo(entry, run, frame);
      },
      join: (bytes, changed) => (this.#options.budget as () => FrameBudget)().join(bytes, changed),
    });
    return reel;
  }

  /** The scene is not where its pictures were: the next look at the time sends it there. */
  #endReel(entry: Entry): void {
    const { reel, current } = entry;
    if (!reel) return;
    entry.reel = undefined;
    entry.late = reel.late;
    reel.close();
    if (current) current.frame = undefined;
  }

  /** Up to `near` frames further on are as good, for a scene that cannot go back. */
  #goTo(entry: Entry, run: Run, frame: number, near = 0): Promise<boolean> {
    run.frame = frame;
    run.near = near;
    run.ahead = false;
    entry.reached = undefined;
    return run.host.seek(frame, near).then((reached) => {
      if (!reached || run.frame !== frame) return reached;
      run.ahead = run.host.position !== undefined && run.host.position > frame;
      if (run.ahead && entry.exact) {
        // Fine to look at, but somebody waits for the frame itself.
        void this.#goTo(entry, run, frame);
        return reached;
      }
      if (!run.ahead) {
        entry.reached = frame;
        this.#expectPicture(entry);
      }
      // A picture of it comes before this, see `PICTURE_GRACE_MS`.
      if (entry.picture?.frame !== frame) this.#sayCover(entry);
      return reached;
    });
  }

  #play(base: PlayBase): void {
    this.#base = base;
    const plan = this.#plan;
    if (!plan) return;
    this.#seconds = base.seconds;
    this.#follow();
    for (const entry of this.#entries.values()) {
      // Past its clip a scene has nothing left to do, and it is on its way out.
      if (entry.stopLingering || isTurned(entry.layer)) continue;
      for (const run of [entry.current, entry.next]) {
        if (!run) continue;
        if (base.jump) this.#startMoving(entry, run, plan);
        else {
          run.frame = undefined;
          run.ahead = false;
          run.host.play(baseFor(entry.layer, plan, base, this.#momentIn(entry.layer)));
        }
      }
    }
  }

  /** Where it ended up is up to the editor, which sends the time it stopped at. */
  #pause(): void {
    this.#base = undefined;
    for (const entry of this.#entries.values()) {
      // Stopped already when its clip left.
      if (entry.stopLingering) continue;
      if (isTurned(entry.layer)) {
        // Whoever looks at it now may want more than its picture.
        this.#endReel(entry);
        continue;
      }
      for (const run of [entry.current, entry.next]) run?.host.pause();
    }
    this.#follow(PAUSE_SLACK_MS);
    // One that is there already gets no other picture.
    for (const entry of this.#entries.values()) this.#sayCover(entry);
  }

  /**
   * The same scene with more of what it needs. Each clip of it gets a new run, which takes over: of
   * the code it has now, also where that stopped before and what shows is older. It may go well now.
   */
  #renew(key: string, content: SceneContent): void {
    const plan = this.#plan;
    if (!plan) return;
    for (const entry of this.#entries.values()) {
      if (!entry.current || entry.stopLingering || !isScene(entry.layer)) continue;
      if (contentKey(entry.layer.source) !== key) continue;
      entry.next?.host.close();
      this.#failed.delete(entry.layer.id);
      entry.next = this.#start(entry, this.#keyOf(entry.layer, plan), content, plan);
    }
  }

  #onProblem(entry: Entry, run: Run, revision: string, problem: SceneProblem): void {
    const { id } = entry.layer;
    const tell = () => this.#options.send({ type: "scene-problem", layer: id, revision, problem });
    // A scene without WebGL often throws, and there is nothing wrong with its code.
    if (this.#isHeldBack(run) && !run.isAgain) run.unsaid.push(tell);
    else tell();
    if (run === entry.next && isNotCode(problem)) {
      const { message = "" } = problem;
      run.host.close();
      this.#onFailure(entry, run, {
        reason: "failed",
        phase: "loading",
        frame: 0,
        retrying: false,
        message,
      });
    }
  }

  #onState(entry: Entry, run: Run, state: SceneHostState): void {
    if (state === "ready") {
      // Nothing else is coming to say that it got there.
      if (run === entry.next && this.#setup?.stage === "plain") this.#takeOver(entry, run);
      if (run === entry.current) this.#sayReady(entry);
      // Its first picture can be long in coming where nobody sees this page. What was said of the
      // code before it is over all the same: this one runs.
      else if (run === entry.next && entry.status.state === "stopped" && !this.#isBehind(entry))
        this.#setStatus(entry, { state: "ready" }, run);
    } else if (state === "unsupported") {
      this.#canCapture = false;
      for (const other of this.#entries.values()) {
        other.current?.host.close();
        other.next?.host.close();
        other.current = undefined;
        other.next = undefined;
        this.#setStatus(other, { state: "unsupported" });
      }
      this.#options.redraw();
    }
  }

  #onPicture(entry: Entry, run: Run, picture: HeldPicture): void {
    if (run === entry.next) this.#takeOver(entry, run);
    if (run !== entry.current) {
      picture.image.close();
      return;
    }
    // What was on its way when it was asked for other pixels. One that has them is better.
    const isOld = !this.#hasPixels(entry.layer, picture, run.capture);
    if (isOld && entry.picture && this.#hasPixels(entry.layer, entry.picture, run.capture)) {
      picture.image.close();
      return;
    }
    if (entry.reel) entry.reel.take(picture);
    else this.#showPicture(entry, picture);
  }

  #showPicture(entry: Entry, picture: HeldPicture): void {
    if (entry.picture?.frame !== picture.frame) entry.pictures += 1;
    if (entry.picture !== picture) entry.picture?.replace();
    entry.picture = picture;
    this.#sayReady(entry);
    const wait = entry.exact;
    if (wait && this.#lacksWebGl(entry)) this.#endExact(entry, heldBack());
    else if (
      wait &&
      !this.#isHeldBack(entry.current) &&
      this.#isExact(entry, picture, wait.frame)
    ) {
      entry.exact = undefined;
      wait.stopGrace?.();
      wait.got(picture.hold());
    }
    this.#options.redraw();
    this.#sayCover(entry);
  }

  /** What shows is fine. That says nothing of newer code of the clip that stopped: this is from before. */
  #sayReady(entry: Entry): void {
    if (!this.#isBehind(entry)) this.#setStatus(entry, { state: "ready" }, entry.current);
  }

  /** Whether the clip has newer code than what shows, and that stopped, here or elsewhere. */
  #isBehind({ layer, current, status }: Entry): boolean {
    if (status.state !== "stopped" || !this.#plan || !isScene(layer)) return false;
    const key = this.#keyOf(layer, this.#plan);
    if (current?.key === key) return false;
    return this.#failed.get(layer.id)?.key === key || this.#hung.has(hungKey(layer.source));
  }

  #takeOver(entry: Entry, run: Run): void {
    this.#endReel(entry);
    entry.current?.host.close();
    entry.current = run;
    entry.next = undefined;
  }

  #onFailure(entry: Entry, run: Run, failure: SceneFailure): void {
    this.#endReel(entry);
    const { reason, message, phase, frame, target, retrying } = failure;
    const details = {
      reason,
      phase,
      frame,
      ...(message !== undefined && { message }),
      ...(target !== undefined && { target }),
    };
    if (retrying) {
      this.#setStatus(entry, { state: "retrying", ...details });
      // The new frame only comes after this. A picture says that it got over it, if it has any.
      queueMicrotask(() => this.#confirm(entry, run));
      return;
    }
    const status: SceneStatus = { state: "stopped", ...details };
    this.#failed.set(entry.layer.id, { key: run.key, status });
    if (isHung(status)) this.#hung.set(hungKey(run.source), status);
    this.#setStatus(entry, status, run);
    // What was there before an update failed is still the best picture there is.
    if (run === entry.next) {
      entry.next = undefined;
      return;
    }
    this.#dropPicture(entry);
  }

  #confirm(entry: Entry, run: Run): void {
    if (run.frame === undefined) return;
    void this.#goTo(entry, run, run.frame).then((reached) => {
      if (reached && entry.status.state === "retrying")
        this.#setStatus(entry, { state: "ready" }, run);
    });
  }

  /** Starts over, with its own history wiped clean: what went wrong may have been fixed by now. */
  #retry(id: string): void {
    const entry = this.#entries.get(id);
    const plan = this.#plan;
    if (!entry || !plan) return;
    this.#failed.delete(id);
    if (isScene(entry.layer)) this.#hung.delete(hungKey(entry.layer.source));
    const run = entry.current;
    if (run?.host.state === "stopped") {
      this.#setStatus(entry, { state: "opening" });
      void run.host.open();
      this.#startMoving(entry, run, plan);
    } else {
      if (entry.status.state === "stopped") this.#setStatus(entry, { state: "opening" });
      this.#follow();
    }
  }
}
