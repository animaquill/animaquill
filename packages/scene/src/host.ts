import {
  MESSAGE_RULES,
  MessageBudget,
  TokenBucket,
  childFrameOf,
  type MessageRules,
} from "./budget.ts";
import { farewell } from "./farewell.ts";
import { randomNonce } from "./nonce.ts";
import { OriginPool } from "./origins.ts";
import { PageClock } from "./page-clock.ts";
import { listenToPage } from "./page-messages.ts";
import { PictureSizes } from "./picture-sizes.ts";
import { SCENE_PAGE_PATH, SCENE_SANDBOX } from "./policy.ts";
import {
  isRegistration,
  readFromScene,
  readPicture,
  RUNTIME_VERSION,
  type FromScene,
  type MeasuredPicture,
  type SceneLoad,
  type ScenePicture,
  type SceneProblem,
  type SceneLook,
  type TimeBase,
  type ToScene,
  type SceneElementBox,
  positionAt,
} from "./protocol.ts";
import { Sight } from "./sight.ts";
import {
  Pace,
  Strikes,
  Watchdog,
  WATCHDOG_RULES,
  type ScenePhase,
  type WatchdogRules,
} from "./watchdog.ts";
import type { SceneTime } from "@animaquill/core/time-map";

/** How long the text of a page may take to come: it is measured at once, or the page is stuck. */
const TEXTS_WAIT_MS = 2000;

/** How often the watchdog looks. It decides by itself when to ask. */
const WATCH_EVERY_MS = 100;

/** The most problems one scene gets to report. It takes real effort to have more of those. */
const MAX_PROBLEMS = 200;

/** A scene gets over a focus now and then, by accident. Taking it again and again is no accident. */
const FOCUS_BURST = 3;
const FOCUS_PER_SECOND = 0.2;

export type SceneFailureReason =
  /** It said that it cannot run. */
  | "failed"
  /** It sent more messages than running a scene takes. */
  | "flood"
  /** It keeps taking the keyboard away from the editor. */
  | "focus"
  /** There is nowhere left to run it, see `OriginPool`. Only a new page helps. */
  | "no-origin"
  /** It sent a message that is no message of the protocol. */
  | "oversized"
  /** It went on asking for a new frame, or asked where that makes no sense. */
  | "replay"
  /** It does not answer. */
  | "silent"
  /** It answers and gets nowhere. */
  | "stuck";

/** What the compositor gets to know when a scene goes wrong, for the problems list. */
export interface SceneFailure {
  readonly reason: SceneFailureReason;
  /** What it was doing. */
  readonly phase: ScenePhase;
  /** The last frame it is known to have been on. */
  readonly frame: number;
  /** The frame it was on its way to. */
  readonly target?: number;
  /** Whether it is being started again. */
  readonly retrying: boolean;
  /** What the scene said, for `failed`. */
  readonly message?: string;
}

export type SceneHostState =
  /** Not running yet. */
  | "opening"
  /** Running, and it answers. */
  | "ready"
  /** It cannot run in this browser, which has no way of capturing it. */
  | "unsupported"
  /** It failed for good, until somebody calls `open` again. */
  | "stopped"
  | "closed";

export interface SceneHostOptions {
  /** Where frames go. */
  readonly mount: HTMLElement;
  readonly origins: OriginPool;
  /** The code of the runtime, from `virtual:animaquill-scene-runtime`. */
  readonly runtime: Blob;
  readonly load: Omit<SceneLoad, "stage">;
  /** Overrides what the browser can do. Without capture a scene is a normal page. */
  readonly stage?: SceneLoad["stage"];
  /**
   * Gives a new frame its size and place. It has to stay on the screen: a frame out of sight never
   * gets the events of animations, and each one that it waits for costs a second or two. Stay away
   * from its `visibility` and `pointer-events`, which are up to the host, also afterwards.
   */
  readonly place: (frame: HTMLIFrameElement) => void;
  readonly onState?: (state: SceneHostState) => void;
  readonly onProblem?: (problem: SceneProblem) => void;
  /** It may call `close`. */
  readonly onFailure?: (failure: SceneFailure) => void;
  /** Where a playing scene got to. */
  readonly onPosition?: (frame: number) => void;
  /** What it looks like now. Whoever gets a picture has to close it. */
  readonly onPicture?: (picture: MeasuredPicture) => void;
  /**
   * What its code registered, and the elements of its page with an id, as JSON. Nothing but its
   * length was checked: it is for `readRegistrationText`.
   */
  readonly onObjects?: (registration: string) => void;
  /** What it registered before is not all there is any more. */
  readonly onObjectsUnsure?: () => void;
  /**
   * Its code wants WebGL and the browser gives its page none now: what it draws goes without from
   * the next picture on. `blocked` when the browser says that it only holds it back.
   */
  readonly onNoWebGl?: (blocked: boolean) => void;
  /** After that: it would get WebGL now, if it started over. */
  readonly onWebGlThere?: () => void;
  /**
   * Where the objects of its code are and what can be grabbed of them, on a frame, while it was asked
   * to say so: see `handles`. Nothing but a list was checked: it is for `readHandles`.
   */
  readonly onHandles?: (frame: number, handles: unknown) => void;
  /** Where the elements asked for are on a frame, as far as the page has them: see `elements`. */
  readonly onElements?: (frame: number, boxes: readonly SceneElementBox[]) => void;
  /** An origin not to start on: where the scene this one replaces runs, which may be stuck. */
  readonly avoid?: string;
  /**
   * Leaves a scene alone after its code hung once. Code that ends in a loop does so each time, and
   * each time takes an origin out for as long as the page lives. One that may have gone down with
   * another on its origin, or before any code of it ran, still starts over.
   */
  readonly onlyOnce?: boolean;
  readonly rules?: WatchdogRules;
  /** How long scenes take here, which all that run on one page have to share, see `Pace`. */
  readonly pace?: Pace;
  readonly messageRules?: MessageRules;
}

/** One running document. A scene that has to start over gets a new one of these. */
interface Frame {
  readonly element: HTMLIFrameElement;
  readonly origin: string;
  readonly dog: Watchdog;
  readonly sight: Sight;
  readonly budget: MessageBudget;
  readonly focus: TokenBucket;
  readonly pictures: TokenBucket;
  /** The picture of a frame that has not taken over yet. */
  held: MeasuredPicture | undefined;
  /** Which sizes its pictures can have. */
  sizes: PictureSizes;
  ready: boolean;
  /** Where it last said it was. */
  position: number;
  /** What it was asked and has not answered, by request: a frame, or one that is near to it. */
  readonly asked: Map<number, { readonly frame: number; readonly near: number }>;
  /** What time it is in there. */
  readonly clock: PageClock;
  /** It started out at the beginning, so there was nothing for this one to go back through. */
  firstRequest: number | undefined;
  /** The browser got a page into it, which a process that hung would not. */
  loaded: boolean;
}

interface PendingSeek {
  readonly request: number;
  readonly done: (reached: boolean) => void;
}

/**
 * Whether a scene that loads has a size, which it waits for before any of its code runs. The browser
 * lays nothing out where nobody sees it, as in a preview behind another panel, although the page
 * counts as visible there. Asking for the size makes it do so, and that is what lets the scene
 * start. It must not be left out: without it a good scene waits in there until it counts as hung.
 */
const isLaidOut = ({ dog, element }: Frame): boolean =>
  dog.phase !== "loading" || element.offsetWidth > 0;

/**
 * A scene as seen from the compositor. It hides that a scene can get replaced: going back through
 * code that ran needs a new document, and so does getting over a hang. The old frame stays until the
 * new one has got to where it has to be, so that the picture never goes away in between.
 *
 * Everything that comes out of a frame was made by code from the project, so nothing it says gets
 * taken at its word: a request has to be one that went out, and silence only ends with an answer
 * that a running scene can give.
 */
export class SceneHost {
  readonly #options: SceneHostOptions;
  readonly #rules: WatchdogRules;
  readonly #pace: Pace;
  #strikes: Strikes;
  /** At most two: the one in use, and the one that takes over from it. */
  #current: Frame | undefined;
  #next: Frame | undefined;
  #state: SceneHostState = "opening";
  #capture: boolean | undefined;
  #stateful = false;
  #request = 0;
  /** Where the scene should be, which a new frame has to catch up with. */
  #wanted: number | undefined;
  /** How many frames further on are as good, for one that cannot go back. */
  #near = 0;
  #base: TimeBase | undefined;
  readonly #channels = new Map<string, Readonly<Record<string, unknown>>>();
  /** How many pixels of its pictures a unit of the world should take. */
  #resolution: number;
  #duration: number;
  #time: SceneTime | undefined;
  /** Whether it says where the objects of its code are. A new frame gets told as well. */
  #handles = false;
  /** The elements it says the places of. A new frame gets told as well. */
  #elements: readonly string[] = [];
  readonly #pending: PendingSeek[] = [];
  /** Who waits for the text of the page, by request. */
  readonly #texts = new Map<number, (look: SceneLook | undefined) => void>();
  #textRequest = 0;
  readonly #problems = new Set<string>();
  #replays: TokenBucket;
  /** A frame that wants to be replaced, while too many were replaced just now. */
  #replayWaiting: Frame | undefined;
  #opened: PromiseWithResolvers<void> | undefined;
  #watching: ReturnType<typeof setInterval> | undefined;
  #stopListening: (() => void) | undefined;

  constructor(options: SceneHostOptions) {
    this.#options = options;
    this.#resolution = options.load.capture;
    this.#duration = options.load.duration;
    this.#rules = options.rules ?? WATCHDOG_RULES;
    this.#pace = options.pace ?? new Pace();
    this.#strikes = new Strikes(this.#rules.strikes, this.#rules.forgiveAfterMs);
    this.#replays = this.#replayBucket();
  }

  #replayBucket(): TokenBucket {
    const { replayBurst, replaysPerSecond } = this.#rules;
    return new TokenBucket(replayBurst, replaysPerSecond, performance.now());
  }

  get state(): SceneHostState {
    return this.#state;
  }

  /** Whether the browser can capture a scene, once a page has said so. */
  get capture(): boolean | undefined {
    return this.#capture;
  }

  /** The origin of the frame in use. */
  get origin(): string | undefined {
    return this.#current?.origin;
  }

  /** The last frame the frame in use is known to have been on. */
  get position(): number | undefined {
    return this.#current?.position;
  }

  /** Whether going back takes it a new frame, as far as it said when it last got somewhere. */
  get stateful(): boolean {
    return this.#stateful;
  }

  /** Starts the scene. Finishes when it is ready or cannot be. */
  open(): Promise<void> {
    this.#end();
    this.#strikes = new Strikes(this.#rules.strikes, this.#rules.forgiveAfterMs);
    this.#replays = this.#replayBucket();
    this.#problems.clear();
    this.#opened = Promise.withResolvers<void>();
    this.#stopListening = listenToPage(globalThis, this.#onMessage);
    this.#watching = setInterval(this.#watch, WATCH_EVERY_MS);
    this.#setState("opening");
    this.#current = this.#start();
    if (!this.#current) this.#giveUp();
    return this.#opened.promise;
  }

  close(): void {
    this.#end();
    this.#setState("closed");
  }

  /** Whatever is going on, it is over. */
  #end(): void {
    this.#stopListening?.();
    clearInterval(this.#watching);
    this.#remove(this.#current);
    this.#remove(this.#next);
    this.#current = undefined;
    this.#next = undefined;
    this.#replayWaiting = undefined;
    this.#finishSeeks(this.#request, false);
    for (const finish of this.#texts.values()) finish(undefined);
    this.#opened?.resolve();
  }

  /**
   * Goes to a frame and stays there. Gives whether it got there. Going back can take it a new page
   * that goes through everything once more: where that is not worth it, it stays where it is up to
   * `near` frames further on, and `position` says where that is.
   */
  seek(frame: number, near = 0): Promise<boolean> {
    if (!(frame >= 0 && frame <= Number.MAX_SAFE_INTEGER))
      throw new RangeError(`No frame ${frame}`);
    if (!this.#current) return Promise.resolve(false);
    this.#base = undefined;
    this.#wanted = frame;
    this.#near = near;
    this.#replayWaiting = undefined;
    this.#request += 1;
    const request = this.#request;
    const reached = new Promise<boolean>((done) => this.#pending.push({ request, done }));
    this.#sendSeek();
    return reached;
  }

  /** Follows the time from now on. Send it again to correct the time. */
  play(base: TimeBase): void {
    this.#base = base;
    this.#wanted = positionAt(base, base.frame, this.#options.load.fps);
    this.#near = 0;
    this.#sendPlay(this.#next ?? this.#current);
  }

  #sendPlay(frame: Frame | undefined): void {
    const base = this.#base;
    if (!frame || !base) return;
    this.#send(frame, { type: "play", base: { ...base, at: frame.clock.there(base.at) } });
  }

  pause(): void {
    this.#base = undefined;
    this.#send(this.#next ?? this.#current, { type: "pause" });
  }

  /**
   * What changed of what the clip holds for the scene, see `ToScene`. It survives the scene being
   * replaced: a new frame starts with all of it.
   */
  channels(layer: string, channels: Readonly<Record<string, unknown>>): void {
    const merged: Record<string, unknown> = { ...this.#channels.get(layer) };
    for (const [path, value] of Object.entries(channels)) {
      if (value === null) delete merged[path];
      else merged[path] = value;
    }
    this.#channels.set(layer, merged);
    this.#send(this.#current, { type: "channels", layer, channels });
    this.#send(this.#next, { type: "channels", layer, channels });
  }

  /** Where its clip ends on its clock, in seconds, which it goes on with as it is. */
  duration(seconds: number): void {
    if (seconds === this.#duration) return;
    this.#duration = seconds;
    this.#send(this.#current, { type: "duration", seconds });
    this.#send(this.#next, { type: "duration", seconds });
  }

  /** The speed of the clip, for the keys of what it holds. It survives like `channels` does. */
  time(time: SceneTime | undefined): void {
    this.#time = time;
    this.#send(this.#current, { type: "time", time: time ?? null });
    this.#send(this.#next, { type: "time", time: time ?? null });
  }

  /**
   * Captures it with this many pixels for a unit of the world from now on. It goes on as it is: no
   * page loads and no code runs. Until a picture of that size came, the ones before go on coming.
   */
  resolution(capture: number): void {
    if (capture === this.#resolution) return;
    this.#resolution = capture;
    for (const frame of [this.#current, this.#next]) {
      if (frame) this.#askForSize(frame, frame.sizes.want(capture));
    }
  }

  #askForSize(frame: Frame, capture: number | undefined): void {
    if (capture !== undefined) this.#send(frame, { type: "resolution", capture });
  }

  /**
   * Asks it to say where the objects of its code are, from now on, whenever that changes while it
   * stands still, or to stop. Only for clips that somebody has selected or points at.
   */
  handles(on: boolean): void {
    if (on === this.#handles) return;
    this.#handles = on;
    this.#send(this.#current, { type: "handles", on });
    this.#send(this.#next, { type: "handles", on });
  }

  /**
   * Asks it to say where these elements of its page are, from now on, whenever that changes while
   * it stands still; none to stop. The same ones again change nothing.
   */
  elements(ids: readonly string[]): void {
    const same =
      ids.length === this.#elements.length && ids.every((id, at) => id === this.#elements[at]);
    if (same) return;
    this.#elements = ids;
    this.#send(this.#current, { type: "elements", ids });
    this.#send(this.#next, { type: "elements", ids });
  }

  /**
   * What text the page in use shows, on the frame it is on, see `SceneText`, and with `boxes` where
   * its elements are; nothing where it has no page or does not answer within `TEXTS_WAIT_MS`.
   */
  texts(boxes = false): Promise<SceneLook | undefined> {
    const frame = this.#current;
    if (!frame) return Promise.resolve(undefined);
    this.#textRequest += 1;
    const request = this.#textRequest;
    return new Promise((done) => {
      const timer = setTimeout(() => finish(undefined), TEXTS_WAIT_MS);
      const finish = (look: SceneLook | undefined) => {
        clearTimeout(timer);
        this.#texts.delete(request);
        done(look);
      };
      this.#texts.set(request, finish);
      this.#send(frame, { type: "texts", request, ...(boxes && { boxes }) });
    });
  }

  /** All that the clips hold for the scene, for a frame that starts. */
  #values(): Readonly<Record<string, unknown>> {
    const values: Record<string, unknown> = {};
    for (const channels of this.#channels.values()) Object.assign(values, channels);
    return values;
  }

  /**
   * The editor lost the keyboard to something in this page. Only this page can tell which frame that
   * was, and only until the editor has taken it back, so the editor has to ask first. Nothing can
   * keep a frame from taking the focus, and taking it back does not keep up with a frame that goes
   * on doing it, so what is left is taking the frame away.
   */
  focusTaken(): void {
    const frame = this.#frameOf(
      (document.activeElement as HTMLIFrameElement | null)?.contentWindow,
    );
    if (!frame) return;
    frame.element.blur();
    if (!frame.focus.take(1, performance.now())) this.#fail(frame, "focus");
  }

  /** Whether a window is a frame of this scene, or a page inside one. */
  owns(source: MessageEventSource | null): boolean {
    return this.#senderOf(source) !== undefined;
  }

  /**
   * Somebody else found out that this scene has to go: a scene can write to any page. Says whether
   * that was one of this.
   */
  evict(source: MessageEventSource | null, reason: "flood"): boolean {
    const frame = this.#senderOf(source);
    if (frame) this.#fail(frame, reason);
    return frame !== undefined;
  }

  #setState(state: SceneHostState): void {
    if (state === this.#state) return;
    this.#state = state;
    this.#options.onState?.(state);
  }

  #send(frame: Frame | undefined, message: ToScene, transfer: Transferable[] = []): void {
    // A sandboxed page has no origin to name.
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- see above
    frame?.element.contentWindow?.postMessage(message, "*", transfer);
  }

  /** A new frame, somewhere else than the one in use. Nothing when there is no origin left. */
  #start(): Frame | undefined {
    const { mount, origins, place, avoid, messageRules = MESSAGE_RULES } = this.#options;
    const origin = origins.take(this.#current?.origin ?? avoid);
    if (origin === undefined) return undefined;
    const element = document.createElement("iframe");
    element.setAttribute("sandbox", SCENE_SANDBOX);
    element.src = `${origin}${SCENE_PAGE_PATH}`;
    place(element);
    // Nobody has any business in there. Code can still take the focus, see `focusTaken`.
    element.tabIndex = -1;
    element.style.pointerEvents = "none";
    // Only a frame of the screen delivers the events of animations, and code that listens may not
    // have run yet. So there are none of those until the project is there.
    element.style.visibility = "hidden";
    // One that takes over stays behind the old one until it has got there.
    if (this.#current) this.#current.element.before(element);
    else mount.append(element);
    const now = performance.now();
    const frame: Frame = {
      element,
      origin,
      dog: new Watchdog(now, this.#rules, this.#pace),
      sight: new Sight(element),
      budget: new MessageBudget(now, messageRules),
      focus: new TokenBucket(FOCUS_BURST, FOCUS_PER_SECOND, now),
      pictures: new TokenBucket(messageRules.burstPictures, messageRules.picturesPerSecond, now),
      held: undefined,
      sizes: new PictureSizes(this.#options.load.view, this.#resolution),
      ready: false,
      position: 0,
      asked: new Map(),
      clock: new PageClock(),
      firstRequest: undefined,
      loaded: false,
    };
    // Also an error page loads: that is the network, or a site that is not there right now.
    const loaded = () => {
      frame.loaded = true;
      frame.dog.loaded();
    };
    element.addEventListener("load", loaded, { once: true });
    return frame;
  }

  /**
   * Takes a frame away that is not needed any more: it is told to leave and goes once it said that
   * it did, see `Farewell`. With `atOnce` it goes right now, for one that hangs or does harm.
   */
  #remove(frame: Frame | undefined, atOnce = false): void {
    if (!frame) return;
    const { element, origin, budget } = frame;
    // It may have hung, and a frame going away does not end what it left behind. More often it was
    // in the middle of a frame that takes long to draw.
    if (frame.dog.isQuiet) this.#options.origins.doubt(origin);
    frame.held?.image.close();
    frame.held = undefined;
    const gone = () => this.#options.origins.give(origin);
    // Only what was asked for a frame sends pictures, and that takes a scene that is ready. A normal
    // page never does.
    const canSend = frame.ready && this.#options.stage !== "plain";
    if (atOnce || !canSend) {
      element.remove();
      gone();
      return;
    }
    const tell = (nonce: number) => this.#send(frame, { type: "leave", nonce });
    const { limitMs, slowLimitMs } = this.#rules;
    // It is silent for as long as it draws, and then counts as one that hangs after the same time.
    const patienceMs = this.#pace.limit(limitMs.running, slowLimitMs);
    farewell.leave({ element, tell, patienceMs, budget, gone });
  }

  #frameOf(window: unknown): Frame | undefined {
    return [this.#current, this.#next].find((frame) => frame?.element.contentWindow === window);
  }

  /**
   * Which frame answers for a window. A page in a scene can write as well as the scene can, from as
   * deep down as it likes, and it all counts for the frame of the scene that it is in.
   */
  #senderOf(source: MessageEventSource | null): Frame | undefined {
    return this.#frameOf(childFrameOf(window, source as Window | null));
  }

  /**
   * Nothing here may touch `event.data` before the budget has had its say. A message only gets built
   * when somebody reads that, and for a big one that is what does the damage.
   */
  #onMessage = (event: MessageEvent): void => {
    const frame = this.#senderOf(event.source);
    if (!frame) return;
    const now = performance.now();
    const admitted = frame.budget.admit(now);
    if (admitted !== "ok") {
      this.#fail(frame, admitted);
      return;
    }
    // A scene can write to this page from a frame of its own, which counts, and means nothing.
    if (event.source !== frame.element.contentWindow) return;
    // Nothing the protocol has is beyond this page, and how large it was there is no telling.
    if (event.type === "messageerror") {
      this.#fail(frame, "oversized");
      return;
    }
    const data: unknown = event.data;
    const picture = readPicture(data);
    if (picture === "malformed") {
      this.#fail(frame, "oversized");
      return;
    }
    if (picture) {
      this.#send(frame, { type: "picture-here" });
      this.#picture(frame, picture, now);
      return;
    }
    const weighed = frame.budget.weigh(data, now, isRegistration(data));
    if (weighed !== "ok") {
      this.#fail(frame, weighed);
      return;
    }
    const message = readFromScene(data);
    if (message) this.#handle(frame, message);
  };

  #handle(frame: Frame, message: FromScene): void {
    switch (message.type) {
      case "hello":
        this.#hello(frame, message.capture);
        break;
      case "ready":
        frame.clock.showed(message.clock);
        this.#ready(frame);
        break;
      case "failed":
        this.#fail(frame, "failed", message.message);
        break;
      case "seeked":
        this.#seeked(frame, message.request, message.frame);
        if (frame === this.#current) this.#stateful = message.stateful;
        break;
      case "needs-replay":
        this.#replay(frame, message.request, message.frame);
        break;
      case "position":
        this.#position(frame, message.frame);
        break;
      case "progress":
        frame.dog.progressed(message.frame);
        break;
      case "screen":
        frame.dog.screen(message.waits);
        break;
      case "problem":
        this.#problem(message.problem);
        break;
      case "objects":
        // A frame on its way to take over runs the same code, and what it found counts as much.
        this.#options.onObjects?.(message.registration);
        break;
      case "objects-unsure":
        this.#options.onObjectsUnsure?.();
        break;
      case "no-webgl":
        // Also of one on its way: what it looks like comes along when it takes over.
        this.#options.onNoWebGl?.(message.blocked);
        break;
      case "webgl-there":
        this.#options.onWebGlThere?.();
        break;
      case "handles":
        // What is not on the picture yet has nothing to grab.
        if (frame === this.#current && this.#handles) {
          this.#options.onHandles?.(message.frame, message.handles);
        }
        break;
      case "elements":
        if (frame === this.#current) {
          // Only what was asked for: a page can say anything of itself.
          const boxes = message.boxes.filter(({ id }) => this.#elements.includes(id));
          this.#options.onElements?.(message.frame, boxes);
        }
        break;
      case "texts":
        if (frame === this.#current) {
          const { texts, more, boxes } = message;
          this.#texts.get(message.request)?.({ texts, more, ...(boxes && { boxes }) });
        }
        break;
      case "pong":
        frame.clock.showed(message.clock, message.nonce);
        if (frame.dog.answered(message.nonce)) this.#options.origins.trust(frame.origin);
        break;
      default:
    }
  }

  /**
   * A picture only costs what it costs where it was made, and it reaches this page without a copy,
   * so there is no weighing it. What can go wrong is how many there are and how large they are: this
   * page draws them. Anything not used here has to be closed, or it stays around until it gets
   * collected, however large it is.
   */
  #picture(frame: Frame, picture: ScenePicture, now: number): void {
    const { image } = picture;
    if (!frame.pictures.take(1, now)) {
      image.close();
      this.#fail(frame, "flood");
      return;
    }
    const arrival = frame.sizes.arrived(image.width, image.height);
    if (arrival.kind !== "picture") {
      image.close();
      if (arrival.kind === "wrong") this.#fail(frame, "oversized");
      return;
    }
    this.#askForSize(frame, arrival.ask);
    const measured = { ...picture, capture: arrival.capture };
    if (frame === this.#next) {
      frame.held?.image.close();
      frame.held = measured;
    } else this.#show(measured);
  }

  #show(picture: MeasuredPicture): void {
    if (this.#options.onPicture) this.#options.onPicture(picture);
    else picture.image.close();
  }

  /** A frame takes over from the one before it, and what it looks like comes along. */
  #takeOver(frame: Frame): void {
    this.#current = frame;
    const { held } = frame;
    frame.held = undefined;
    if (held) this.#show(held);
  }

  #hello(frame: Frame, capture: boolean): void {
    if (frame.dog.phase !== "hello") return;
    this.#options.origins.trust(frame.origin);
    this.#capture = capture;
    const stage = this.#options.stage ?? (capture ? "canvas" : undefined);
    if (!stage) {
      this.#end();
      this.#setState("unsupported");
      return;
    }
    frame.dog.enter("loading");
    // What was wanted by now goes along with everything else it starts with.
    frame.sizes = new PictureSizes(this.#options.load.view, this.#resolution);
    this.#send(frame, {
      type: "boot",
      runtime: RUNTIME_VERSION,
      code: this.#options.runtime,
      scene: {
        ...this.#options.load,
        capture: this.#resolution,
        stage,
        values: this.#values(),
        duration: this.#duration,
        ...(this.#time && { time: this.#time }),
      },
    });
  }

  #ready(frame: Frame): void {
    if (frame.dog.phase !== "loading") return;
    frame.ready = true;
    frame.element.style.visibility = "";
    frame.dog.enter("running");
    for (const [layer, channels] of this.#channels) {
      this.#send(frame, { type: "channels", layer, channels });
    }
    // It may have changed while the scene was loading, when nothing in there was listening yet.
    this.#send(frame, { type: "duration", seconds: this.#duration });
    if (this.#time) this.#send(frame, { type: "time", time: this.#time });
    if (this.#handles) this.#send(frame, { type: "handles", on: true });
    if (this.#elements.length > 0) this.#send(frame, { type: "elements", ids: this.#elements });
    if (frame === this.#current) {
      this.#setState("ready");
      this.#opened?.resolve();
    }
    // Whether it is new or took over from one that hung, it has to get to where the old one was.
    this.#sendSeek();
    this.#sendPlay(frame);
  }

  /** A frame that is still starting catches up when it is ready. */
  #sendSeek(): void {
    const target = this.#next ?? this.#current;
    const frame = this.#wanted;
    if (frame === undefined || !target?.ready) return;
    const request = this.#request;
    const near = this.#near;
    target.asked.set(request, { frame, near });
    target.firstRequest ??= request;
    target.dog.seeking(frame);
    this.#send(target, { type: "seek", request, frame, ...(near > 0 && { near }) });
  }

  #seeked(frame: Frame, request: number, position: number): void {
    const asked = frame.asked.get(request);
    if (!asked || position < asked.frame || position > asked.frame + asked.near) return;
    for (const key of frame.asked.keys()) if (key <= request) frame.asked.delete(key);
    frame.position = position;
    if (frame.asked.size === 0) frame.dog.settled();
    const latest = request === this.#request;
    if (latest) this.#strikes.worked(performance.now());
    if (frame === this.#next) {
      // It only counts once it has got to the latest frame. Until then the old one stays.
      if (!latest) return;
      this.#remove(this.#current);
      this.#next = undefined;
      this.#takeOver(frame);
    }
    this.#finishSeeks(request, true);
  }

  /** The old frame stays on screen until the new one has got there. */
  #replay(frame: Frame, request: number, target: number): void {
    // Going forward again in the meantime needs no new frame.
    if (frame.asked.get(request)?.frame !== target || request !== this.#request) return;
    frame.asked.clear();
    frame.dog.settled();
    if (request === frame.firstRequest) {
      this.#fail(frame, "replay");
      return;
    }
    this.#replayWaiting = frame;
    this.#startReplay();
  }

  #startReplay(): void {
    const frame = this.#replayWaiting;
    if (!frame || !this.#replays.take(1, performance.now())) return;
    this.#replayWaiting = undefined;
    if (frame === this.#next) {
      this.#remove(frame);
      this.#next = undefined;
    }
    this.#next ??= this.#start();
    if (!this.#next) this.#giveUp();
  }

  #position(frame: Frame, position: number): void {
    if (frame !== this.#current) return;
    frame.position = position;
    // What it still says after it was told to stop.
    if (!this.#base) return;
    this.#wanted = position;
    this.#options.onPosition?.(position);
  }

  /** The runtime only says things once, but what comes through here is not up to the runtime. */
  #problem(problem: SceneProblem): void {
    const { kind, code, message, file, line, column, target } = problem;
    const key = JSON.stringify([kind, code, message, file, line, column, target]);
    if (this.#problems.has(key) || this.#problems.size > MAX_PROBLEMS) return;
    this.#problems.add(key);
    if (this.#problems.size > MAX_PROBLEMS) {
      this.#options.onProblem?.({ kind: "api", code: "too-many-problems", frame: problem.frame });
    } else {
      this.#options.onProblem?.(problem);
    }
  }

  #finishSeeks(upTo: number, reached: boolean): void {
    while (this.#pending[0] && this.#pending[0].request <= upTo) {
      this.#pending.shift()?.done(reached);
    }
  }

  /**
   * Takes a frame away. Only a scene that stopped working gets another chance: what cannot have
   * happened by accident is not going to get better. Whoever hears about this may close the scene,
   * so that comes last, and what is left to do after it only happens when nobody did.
   */
  #fail(frame: Frame, reason: SceneFailureReason, message?: string): void {
    // Whatever this is, it can come from a loop that never ends, and that stays when the frame goes.
    // Only a scene that says it cannot run has shown that it can still say something, and a page
    // that loaded without saying hello did not get as far as running anything.
    const ranNothing = reason === "silent" && frame.dog.phase === "hello" && frame.loaded;
    if (reason !== "failed" && !ranNothing) {
      this.#options.origins.retire(frame.origin, reason === "silent");
    }
    const { onlyOnce, origins } = this.#options;
    const itself = frame.dog.phase !== "hello" && !origins.wasCrowded(frame.origin);
    const canRetry = (reason === "silent" || reason === "stuck") && !(onlyOnce && itself);
    const retrying = canRetry && this.#strikes.hung(performance.now());
    const { target } = frame.dog;
    const failure: SceneFailure = {
      reason,
      phase: frame.dog.phase,
      frame: Math.floor(frame.position),
      ...(target !== undefined && { target: Math.floor(target) }),
      retrying,
      ...(message !== undefined && { message }),
    };
    // It said itself that it cannot run, so it still does as it is told. The others go at once.
    const atOnce = reason !== "failed";
    if (!retrying) {
      this.#take(frame, atOnce);
      this.#end();
      this.#setState("stopped");
      this.#options.onFailure?.(failure);
      return;
    }
    // A scene next to a hung one on the same origin would never start, so the old one goes first.
    this.#remove(frame, atOnce);
    const wasNext = frame === this.#next;
    const heir = this.#next;
    this.#next = undefined;
    if (!wasNext) {
      this.#current = undefined;
      if (heir) this.#takeOver(heir);
    }
    this.#options.onFailure?.(failure);
    if (this.#state === "closed") return;
    if (wasNext) this.#next = this.#start();
    else this.#current ??= this.#start();
    if (!this.#current || (wasNext && !this.#next)) this.#giveUp();
  }

  /** Takes away one of the two, and leaves the other one alone. */
  #take(frame: Frame, atOnce: boolean): void {
    this.#remove(frame, atOnce);
    if (frame === this.#current) this.#current = undefined;
    if (frame === this.#next) this.#next = undefined;
  }

  /** There is nowhere to start a frame, and asking again would not change that. */
  #giveUp(): void {
    const frame = this.#wanted ?? 0;
    this.#end();
    this.#setState("stopped");
    this.#options.onFailure?.({ reason: "no-origin", phase: "hello", frame, retrying: false });
  }

  #watch = (): void => {
    const now = performance.now();
    const visible = document.visibilityState === "visible";
    for (const frame of [this.#current, this.#next]) {
      // What happened to one frame just now can have taken the other along.
      if (!frame || (frame !== this.#current && frame !== this.#next)) continue;
      if (frame.ready) this.#askForSize(frame, frame.sizes.giveUp(now));
      // Another scene hung where this one waits to start, and by now it is known that nothing will.
      const isInVain = frame.dog.phase === "hello" && this.#options.origins.isHung(frame.origin);
      // Waiting for a size is not the scene's doing. Once it has one, it can hang like any other.
      const couldAnswer = visible && isLaidOut(frame);
      const inSight = () => frame.sight.has(now);
      const verdict = isInVain ? "silent" : frame.dog.check(now, couldAnswer, inSight);
      if (verdict === "ping") {
        const nonce = randomNonce();
        frame.dog.pinged(nonce);
        frame.clock.asked(nonce);
        this.#send(frame, { type: "ping", nonce });
      } else if (verdict === "silent" || verdict === "stuck") {
        this.#fail(frame, verdict);
      }
    }
    this.#startReplay();
  };
}
