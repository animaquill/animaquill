import type { SceneParam } from "@animaquill/core";
import { REGISTRATION_LIMITS } from "@animaquill/core/registration";
import { positionOfFrame, type SceneTime } from "@animaquill/core/time-map";

/**
 * What the compositor and a scene say to each other. A scene runs code from the project, so what
 * comes out of one is only ever data to check, never something to trust: see `readFromScene`.
 */

/** The interface a scene's code is written against. Projects name it in `scene.json`. */
export const RUNTIME_VERSION = 1;

/** Frames per second as a fraction, so that 30000/1001 stays exact. */
export interface FrameRate {
  readonly num: number;
  readonly den: number;
}

/**
 * The view of a scene. One unit of the world is one CSS pixel, so `width` and `height` are the size
 * of the clip's box, and the size of the viewport the scene gets. `pixelRatio` is how many pixels of
 * the output that makes, at the full size of the output: code reads it, so it stays the same however
 * sharp the preview is just now. How many pixels its picture gets is `SceneLoad.capture`, which code
 * that draws on a canvas reads as `aq.canvasRatio`.
 */
export interface SceneView {
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
  /** The format the project is rendered in, for `data-format`. */
  readonly format: string;
  /** For `lang`. */
  readonly language: string;
}

/**
 * How many pixels the picture of a scene has, captured with so many for a unit of the world. The
 * canvas it is captured from has as many.
 */
export const pixelSizeOf = (
  { width, height }: Pick<SceneView, "width" | "height">,
  capture: number,
) => ({
  width: Math.round(width * capture),
  height: Math.round(height * capture),
});

/** Everything a scene gets to run. It gets nothing else, so it can leak nothing else. */
export interface SceneLoad {
  /** The page or module to start with, by path from the root of the project. */
  readonly entry: string;
  /** By path from the root of the project. */
  readonly files: ReadonlyMap<string, Blob>;
  /** For `aq.asset(id)`, by ID. */
  readonly assets: ReadonlyMap<string, Blob>;
  /** The scene's frames. Stateful code advances in these steps, whatever the preview does. */
  readonly fps: FrameRate;
  /** Random numbers come from this, so that a frame always looks the same. */
  readonly seed: number;
  readonly view: SceneView;
  /**
   * How many pixels of its picture a unit of the world takes to begin with. That can change while it
   * runs, see `ToScene` "resolution", and only code that reads `aq.canvasRatio` hears of it.
   */
  readonly capture: number;
  /**
   * `canvas` puts the content into a canvas to capture it. `plain` leaves a normal page, which is
   * all a browser without capture can lay out.
   */
  readonly stage: "canvas" | "plain";
  /**
   * Sends its pictures from memory instead of from the graphics card. A picture on the card belongs
   * to the process that made it, and there are browsers where it can be gone before the process that
   * gets it knows of it, which cuts that one off from the card. One in memory comes with all it has.
   * It takes about twice as long, so this is only for where that happened.
   */
  readonly inMemory?: boolean;
  /** What `scene.json` declares, for `aq.param`. */
  readonly params: readonly SceneParam[];
  /**
   * What the clip holds for the scene when it starts, as it stores it: `param.*`, `element.*` and
   * `object.*`. Code that reads a parameter right away gets it from here. Changes come as `channels`.
   */
  readonly values?: Readonly<Record<string, unknown>>;
  /**
   * What the clock of the scene reads where its clip ends, in seconds, for `aq.duration`. Changes
   * come as `duration`: a clip that gets longer or shorter goes on with the scene it has.
   */
  readonly duration: number;
  /** For a clip with a speed: how the scene goes along its clock, which the keys above are on. */
  readonly time?: SceneTime;
}

/**
 * Everything a sound gets to run. Like a scene it gets nothing else, and what it is called and what
 * it comes out as are not up to it.
 */
export interface SoundLoad {
  /** The module to start with, by path from the root of the project. */
  readonly entry: string;
  /** By path from the root of the project. */
  readonly files: ReadonlyMap<string, Blob>;
  /** Seconds, which comes down to `frames` samples for each channel. */
  readonly duration: number;
  readonly frames: number;
  readonly sampleRate: number;
  readonly maxChannels: number;
  /** Random numbers come from this, and code gets it to work with. */
  readonly seed: number;
  /** Made of plain values, so they can travel. */
  readonly params: Readonly<Record<string, unknown>>;
  /** Which one of the results of a program. */
  readonly output?: string;
  /** How long the code may run. */
  readonly limitMs: number;
}

/** What code that made a sound came up with. It is only ever data. */
export interface SoundSamples {
  readonly channels: number;
  /** Samples of each channel. */
  readonly frames: number;
  /** All of the first channel, then all of the next one, as 32-bit floats. */
  readonly samples: Blob;
}

/**
 * Why a sound did not come about. Most of these are things the code did. `no-origin` and `silent`
 * are about where it runs: there is nowhere left to do that, or that place stopped answering.
 */
export type SoundFailureReason =
  /** It threw something, which comes as a problem of its own. */
  | "error"
  /** It sent more messages than making a sound takes. */
  | "flood"
  /** It never called `aq.sound`. */
  | "no-sound"
  | "no-origin"
  /** What it came up with is no sound. */
  | "bad-result"
  /** The entry is no script, or it is not there. */
  | "no-entry"
  /** It sent a message that is no message of the protocol. */
  | "oversized"
  | "silent"
  /** It ran out of time. */
  | "time"
  /** It made more than it was asked for. */
  | "too-long";

const SOUND_FAILURES: ReadonlySet<string> = new Set<SoundFailureReason>([
  "bad-result",
  "error",
  "flood",
  "no-entry",
  "no-origin",
  "no-sound",
  "oversized",
  "silent",
  "time",
  "too-long",
]);

/** What a failure message of a sound says, with nothing else getting through. */
export const readSoundFailure = (message: string): SoundFailureReason =>
  SOUND_FAILURES.has(message) ? (message as SoundFailureReason) : "error";

const BYTES_PER_SAMPLE = 4;

/**
 * Samples out of a message, or nothing when they are not what was asked for. Like a picture this is
 * its own case: samples are meant to be large, a blob says how large without being read, and nothing
 * here reads it. It has to fit exactly, because what is in it was made by code from a project.
 */
export function readSamples(
  data: unknown,
  { maxChannels, frames: maxFrames }: { readonly maxChannels: number; readonly frames: number },
): SoundSamples | undefined {
  if (typeof data !== "object" || data === null) return undefined;
  const { type, channels, frames, samples } = data as Record<string, unknown>;
  if (type !== "samples" || !(samples instanceof Blob)) return undefined;
  const channelCount = count(channels);
  const frameCount = count(frames);
  if (channelCount === undefined || channelCount < 1 || channelCount > maxChannels)
    return undefined;
  if (frameCount === undefined || frameCount < 1 || frameCount > maxFrames) return undefined;
  if (samples.size !== channelCount * frameCount * BYTES_PER_SAMPLE) return undefined;
  return { channels: channelCount, frames: frameCount, samples };
}

/** Where the time of a playing scene comes from. Sent once, not with every frame. */
export interface TimeBase {
  /** The frame at the moment `at`. With `time` it is one of the picture, from its clip on. */
  readonly frame: number;
  /** On the clock of the page that gets it, see `PageClock`. */
  readonly at: number;
  /** Timeline seconds per real second. */
  readonly rate: number;
  /** The last frame that shows, where time is going to stop: it goes no further by itself. */
  readonly last?: number;
  /** For a clip with a speed: where the scene is on a frame follows from this. */
  readonly time?: SceneTime;
}

/** Where a scene is on a frame of a base: that frame, or where the speed of its clip has it. */
export const positionAt = ({ time }: Pick<TimeBase, "time">, frame: number, rate: FrameRate) =>
  time ? positionOfFrame(time, frame, rate) : frame;

/** From the compositor to a scene. */
export type ToScene =
  /** The answer to `hello`. The page runs `code`, and that runs `scene`. */
  | {
      readonly type: "boot";
      readonly runtime: number;
      readonly code: Blob;
      readonly scene: SceneLoad | SoundLoad;
    }
  /**
   * Go to a frame and hold it. Answered by `seeked` or `needs-replay`. Positions can be between two
   * frames, for a clip with a speed, here and in every message about where a scene is. One that
   * cannot go back stays where it is when that is up to `near` frames further on.
   */
  | {
      readonly type: "seek";
      readonly request: number;
      readonly frame: number;
      readonly near?: number;
    }
  /** Follow the time from now on, by itself. Sending it again corrects the time. */
  | { readonly type: "play"; readonly base: TimeBase }
  /** Stay on the current frame. */
  | { readonly type: "pause" }
  /**
   * What changed of what the clip holds for the scene, by path, as it stores it. Null takes a path
   * away. The scene knows the types and prepares the curves itself, see `SceneLoad.values`.
   */
  | {
      readonly type: "channels";
      readonly layer: string;
      readonly channels: Readonly<Record<string, unknown>>;
    }
  /** The clip ends at another reading of the clock of the scene now, see `SceneLoad.duration`. */
  | { readonly type: "duration"; readonly seconds: number }
  /** The clip has another speed, or none any more, see `SceneLoad.time`. */
  | { readonly type: "time"; readonly time: SceneTime | null }
  /**
   * Say where the objects of the code are and what can be grabbed of them, whenever that changes
   * while the scene stands still, or stop doing that. Answered by `handles`.
   */
  | { readonly type: "handles"; readonly on: boolean }
  /**
   * Say where these elements of the page are, by id, whenever that changes while the scene stands
   * still; none to stop. At most `MOST_ELEMENT_BOXES`. Answered by `elements`.
   */
  | { readonly type: "elements"; readonly ids: readonly string[] }
  /**
   * Its pictures have this many pixels for a unit of the world from now on, see `SceneLoad.capture`.
   * The frame it is on is captured again, and nothing is laid out again. None of the project's code
   * runs for that, unless it drew by `aq.canvasRatio`: then `aq.frame` calls back again for the same
   * frame. Answered by a `frame` of that size.
   */
  | { readonly type: "resolution"; readonly capture: number }
  /**
   * A `frame` got here. With too many of them still on their way a scene does not draw another one,
   * see `Transport`.
   */
  | { readonly type: "picture-here" }
  /**
   * Say what text the page shows, on the frame it is on now, and with `boxes` where its elements
   * are, too. Answered by `texts`.
   */
  | { readonly type: "texts"; readonly request: number; readonly boxes?: boolean }
  | { readonly type: "ping"; readonly nonce: number }
  /**
   * Nobody needs it any more. It sends no picture from here on, also none that it is halfway
   * through, draws nothing, and does nothing it is told after this. Answered by `left`.
   */
  | { readonly type: "leave"; readonly nonce: number };

/** A box in CSS pixels of the page of a scene. */
export interface SceneRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * A block of text the page of a scene shows: its words, with those of the elements in its lines, the
 * box of them, and what is needed to tell what is wrong with it. What a scene does not say of a text
 * is not known.
 */
export interface SceneText extends SceneRect {
  readonly text: string;
  /** What to look for in its code: `#title`, `.caption` or the tag. */
  readonly name?: string;
  /** How large its letters are drawn, in CSS pixels, with what scales them. */
  readonly size?: number;
  /** With that of everything it is in, 0 to 1. */
  readonly opacity?: number;
  /** Red, green and blue to 255, alpha to 1, as its style has it. */
  readonly color?: readonly [red: number, green: number, blue: number, alpha: number];
  /** About where the letters of its first lines are, without the room above and below them. */
  readonly lines?: readonly SceneRect[];
  /** The share of a line that does not show, and which element cuts it off: the page, without one. */
  readonly cut?: { readonly share: number; readonly by?: string };
  /** Where it is or how it looks says little: letters are still coming in, it is turned, masked, or decoration. */
  readonly loose?: boolean;
  /** Something with a surface of its own lies over it. */
  readonly covered?: boolean;
  /** A canvas is where it is that the picture has over the page, though the page has the text in front. */
  readonly underCanvas?: boolean;
  /** All of it is laid out outside of the page, and nothing is there to bring it in. */
  readonly outside?: boolean;
  /** The fonts it names, where the browser has not one of them. */
  readonly fonts?: readonly string[];
}

/** Where an element of the page of a scene is, for telling how it moves. */
export interface SceneBox extends SceneRect {
  readonly name: string;
  readonly opacity: number;
  /** Which of the boxes before it the element is in. */
  readonly within?: number;
  /** It has no size of its own. */
  readonly empty?: boolean;
}

/** What a scene says of the frame it is on, see `texts`. */
export interface SceneLook {
  readonly texts: readonly SceneText[];
  /** It had more than `TEXT_LIMITS.count`. */
  readonly more: boolean;
  readonly boxes?: readonly SceneBox[];
}

/** Where an element of the page is, by its id: left, top, width and height in CSS pixels. */
export interface SceneElementBox {
  readonly id: string;
  readonly box: readonly [x: number, y: number, width: number, height: number];
}

/** How many elements a scene says the places of at once. */
export const MOST_ELEMENT_BOXES = 16;

/** How much a scene tells of its text: a few elements with their first words. */
export const TEXT_LIMITS = { count: 30, characters: 120, lines: 4 } as const;
/** Of how many elements a scene says where they are. */
export const BOX_LIMIT = 50;

/** Something a scene wants people to know about, with what it knows of the place. */
export interface SceneProblem {
  /**
   * `error` and `rejection` come from the project's code. `resource` is something that would not
   * load, `blocked` something the sandbox stopped. `loader` is something in the project the loader
   * could not follow, with a `code`. `api` is something that cannot work in a scene, with a `code`.
   */
  readonly kind: "api" | "blocked" | "error" | "loader" | "rejection" | "resource";
  readonly code?: string;
  readonly message?: string;
  /** A path in the project. */
  readonly file?: string;
  readonly line?: number;
  readonly column?: number;
  /** What it was about: a URL, an asset, an element. */
  readonly target?: string;
  readonly stack?: string;
  /** The frame the scene was on. */
  readonly frame: number;
}

/** What a scene looks like on a frame. */
export interface ScenePicture {
  readonly frame: number;
  /** It belongs to whoever gets it, and has to be closed. */
  readonly image: ImageBitmap;
}

/**
 * A picture with how many pixels a unit of the world takes on it. The scene does not say that: what
 * it sends is measured against what it was asked for, see `PictureSizes`.
 */
export interface MeasuredPicture extends ScenePicture {
  readonly capture: number;
}

/** From a scene to the compositor. */
export type FromScene =
  /** The page is there and can take `boot`. */
  | { readonly type: "hello"; readonly runtime: number; readonly capture: boolean }
  /** The project is loaded, and nothing of it ran past its first moment. */
  | {
      readonly type: "ready";
      readonly width: number;
      readonly height: number;
      /** What the clock of its page shows, see `PageClock`. */
      readonly clock?: number;
    }
  /** It cannot run at all. */
  | { readonly type: "failed"; readonly message: string }
  | {
      readonly type: "seeked";
      readonly request: number;
      /** The one it was asked for, or where it stays near to that. */
      readonly frame: number;
      /** Whether going back would need a new scene from some frame on. */
      readonly stateful: boolean;
    }
  /** Code ran between here and that frame, and it cannot run backwards. */
  | { readonly type: "needs-replay"; readonly request: number; readonly frame: number }
  /** Where a playing scene got to. */
  | { readonly type: "position"; readonly frame: number }
  /** A picture of it, for every frame it arrives at. Comes before `seeked` and `position`. */
  | ({ readonly type: "frame" } & ScenePicture)
  /** How far a long way to a frame has come, so that it can be told from a scene that is stuck. */
  | { readonly type: "progress"; readonly frame: number }
  /**
   * On its way it waits for a frame of the screen from now on, or it goes on. Where nobody sees a
   * page the browser draws nothing, and only the page itself can tell: the one it is in can be on
   * the screen where this one is not.
   */
  | { readonly type: "screen"; readonly waits: boolean }
  | { readonly type: "problem"; readonly problem: SceneProblem }
  /**
   * What its code registered with `aq.object` and which elements of its page have an id, once its
   * first frame ran and whenever that changes, as JSON. Only ever data, which the editor reads with
   * `readRegistrationText`.
   */
  | { readonly type: "objects"; readonly registration: string }
  /**
   * What it said it registered is not all there is any more: its code threw, or it had more to say
   * than it could. It says so without saying all of it again.
   */
  | { readonly type: "objects-unsure" }
  /**
   * What the `handles`, `bounds` and `zIndex` of the objects of its code said on a frame, by object,
   * from the back to the front. Only ever data, which the editor reads with `readHandles`.
   */
  | { readonly type: "handles"; readonly frame: number; readonly handles: unknown }
  /** Where elements are, see `elements`. Only ever data, checked by `readFromScene`. */
  | {
      readonly type: "elements";
      readonly frame: number;
      readonly boxes: readonly SceneElementBox[];
    }
  /**
   * Its code wants WebGL, and the browser gives none to its page right now, see `watchWebGl`. Said
   * once, before the picture that goes without. `blocked` is what the browser said itself: it holds
   * WebGL back for a while.
   */
  | { readonly type: "no-webgl"; readonly blocked: boolean }
  /** After that, once: its page would get WebGL now, if it started over. */
  | { readonly type: "webgl-there" }
  /** What text the page shows, see `texts`. Only ever data, checked by `readFromScene`. */
  | ({ readonly type: "texts"; readonly request: number } & SceneLook)
  | { readonly type: "pong"; readonly nonce: number; readonly clock?: number }
  /**
   * The answer to `leave`, and the last it says: no picture is behind it. See `Farewell`.
   */
  | { readonly type: "left"; readonly nonce: number };

/** Whether a message is about what a scene registered, which is the one that can be large. */
export const isRegistration = (data: unknown): boolean =>
  typeof data === "object" && data !== null && (data as { type?: unknown }).type === "objects";

/** Farther from the corner of its page than anything of a scene can be seen. */
const MOST_COORDINATE = 1e6;

/** Longer than any line of an error message a person would read. */
const MAX_TEXT = 2000;
const MAX_STACK = 4000;

const number = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

const count = (value: unknown): number | undefined =>
  Number.isSafeInteger(value) && (value as number) >= 0 ? (value as number) : undefined;

/** Where a scene is: on a frame, or between two of them. */
const place = (value: unknown): number | undefined =>
  typeof value === "number" && value >= 0 && value <= Number.MAX_SAFE_INTEGER ? value : undefined;

/** What the clock of its page showed, where a message says so. */
const clockIn = (message: Record<string, unknown>): { readonly clock?: number } => {
  const clock = number(message.clock);
  return clock === undefined ? {} : { clock };
};

const text = (value: unknown, limit = MAX_TEXT): string | undefined =>
  typeof value === "string" ? value.slice(0, limit) : undefined;

const PROBLEM_KINDS = new Set(["api", "blocked", "error", "loader", "rejection", "resource"]);

function readProblem(value: unknown): SceneProblem | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const problem = value as Record<string, unknown>;
  const frame = count(problem.frame);
  if (typeof problem.kind !== "string" || !PROBLEM_KINDS.has(problem.kind)) return undefined;
  if (frame === undefined) return undefined;
  const optional = {
    code: text(problem.code),
    message: text(problem.message),
    file: text(problem.file),
    line: count(problem.line),
    column: count(problem.column),
    target: text(problem.target),
    stack: text(problem.stack, MAX_STACK),
  };
  return {
    kind: problem.kind as SceneProblem["kind"],
    frame,
    ...Object.fromEntries(Object.entries(optional).filter(([, entry]) => entry !== undefined)),
  };
}

/**
 * A picture out of a message. This is its own case because of what it weighs: a picture is meant to
 * be large, and it never gets copied, so the limits on what a message may weigh are not for this.
 */
export function readPicture(data: unknown): ScenePicture | "malformed" | undefined {
  if (typeof data !== "object" || data === null) return undefined;
  const { type, frame, image } = data as Record<string, unknown>;
  if (type !== "frame") return undefined;
  // A picture goes without weighing, so nothing may come along with it.
  const keys = Object.keys(data);
  const position = place(frame);
  const isPicture = typeof ImageBitmap !== "undefined" && image instanceof ImageBitmap;
  if (keys.length !== 3 || position === undefined || !isPicture) return "malformed";
  return { frame: position, image };
}

const recordOf = (value: unknown) =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : undefined;

function readRect(item: Record<string, unknown>): SceneRect | undefined {
  const x = number(item.x);
  const y = number(item.y);
  const width = number(item.width);
  const height = number(item.height);
  if (x === undefined || y === undefined) return undefined;
  if (width === undefined || height === undefined || width < 0 || height < 0) return undefined;
  return { x, y, width, height };
}

const shareOf = (value: unknown) => {
  const share = number(value);
  return share === undefined ? undefined : Math.min(Math.max(share, 0), 1);
};

function readColor(value: unknown): SceneText["color"] {
  if (!Array.isArray(value) || value.length !== 4) return undefined;
  const parts = value.map(number);
  if (parts.some((part) => part === undefined || part < 0 || part > 255)) return undefined;
  return parts as unknown as SceneText["color"];
}

/** A text as a scene says it: without words and a place it is none, anything else may be missing. */
function readText(value: unknown): SceneText[] {
  const item = recordOf(value);
  const words = item && text(item.text, TEXT_LIMITS.characters);
  const rect = item && readRect(item);
  if (!item || !words || !rect) return [];
  const size = number(item.size);
  const opacity = shareOf(item.opacity);
  const name = text(item.name, 60);
  const color = readColor(item.color);
  const cut = recordOf(item.cut);
  const cutShare = shareOf(cut?.share);
  const cutBy = text(cut?.by, 60);
  const lines = Array.isArray(item.lines)
    ? item.lines.slice(0, TEXT_LIMITS.lines).flatMap((line: unknown) => {
        const found = recordOf(line);
        const box = found && readRect(found);
        return box ? [box] : [];
      })
    : undefined;
  const fonts = Array.isArray(item.fonts)
    ? item.fonts.slice(0, 4).flatMap((font: unknown) => text(font, 60) ?? [])
    : undefined;
  return [
    {
      text: words,
      ...rect,
      ...(name && { name }),
      ...(size !== undefined && size >= 0 && { size }),
      ...(opacity !== undefined && { opacity }),
      ...(color && { color }),
      ...(lines && { lines }),
      ...(cutShare !== undefined && { cut: { share: cutShare, ...(cutBy && { by: cutBy }) } }),
      ...(item.loose === true && { loose: true }),
      ...(item.covered === true && { covered: true }),
      ...(item.underCanvas === true && { underCanvas: true }),
      ...(item.outside === true && { outside: true }),
      ...(fonts && fonts.length > 0 && { fonts }),
    },
  ];
}

function readBox(value: unknown, index: number): SceneBox[] {
  const item = recordOf(value);
  const rect = item && readRect(item);
  const name = item && text(item.name, 70);
  if (!item || !rect || !name) return [];
  const within = count(item.within);
  return [
    {
      ...rect,
      name,
      opacity: shareOf(item.opacity) ?? 1,
      ...(within !== undefined && within < index && { within }),
      ...(item.empty === true && { empty: true }),
    },
  ];
}

/**
 * Reads a message that came out of a scene. Whatever is in it was made by code from the project, so
 * this keeps what it recognizes, cuts it down to a sane size, and drops the rest. A picture has to
 * be taken out first, see `readPicture`.
 */
export function readFromScene(data: unknown): Exclude<FromScene, { type: "frame" }> | undefined {
  if (typeof data !== "object" || data === null) return undefined;
  const message = data as Record<string, unknown>;
  switch (message.type) {
    case "hello": {
      const runtime = count(message.runtime);
      return runtime === undefined
        ? undefined
        : { type: "hello", runtime, capture: message.capture === true };
    }
    case "ready": {
      const width = number(message.width);
      const height = number(message.height);
      return width === undefined || height === undefined
        ? undefined
        : { type: "ready", width, height, ...clockIn(message) };
    }
    case "failed":
      return { type: "failed", message: text(message.message) ?? "" };
    case "seeked": {
      const request = count(message.request);
      const frame = place(message.frame);
      return request === undefined || frame === undefined
        ? undefined
        : { type: "seeked", request, frame, stateful: message.stateful === true };
    }
    case "needs-replay": {
      const request = count(message.request);
      const frame = place(message.frame);
      return request === undefined || frame === undefined
        ? undefined
        : { type: "needs-replay", request, frame };
    }
    case "position":
    case "progress": {
      const frame = place(message.frame);
      return frame === undefined ? undefined : { type: message.type, frame };
    }
    case "screen":
      return { type: "screen", waits: message.waits === true };
    case "problem": {
      const problem = readProblem(message.problem);
      return problem && { type: "problem", problem };
    }
    case "objects": {
      const { registration } = message;
      const fits =
        typeof registration === "string" && registration.length <= REGISTRATION_LIMITS.text;
      return fits ? { type: "objects", registration } : undefined;
    }
    case "objects-unsure":
      return { type: "objects-unsure" };
    case "no-webgl":
      return { type: "no-webgl", blocked: message.blocked === true };
    case "webgl-there":
      return { type: "webgl-there" };
    case "handles": {
      const frame = place(message.frame);
      const { handles } = message;
      return frame === undefined || !Array.isArray(handles)
        ? undefined
        : { type: "handles", frame, handles };
    }
    case "elements": {
      const frame = count(message.frame);
      if (frame === undefined || !Array.isArray(message.boxes)) return undefined;
      const boxes = message.boxes
        .slice(0, MOST_ELEMENT_BOXES)
        .flatMap((value: unknown): SceneElementBox[] => {
          const { id, box } = (value ?? {}) as { readonly id?: unknown; readonly box?: unknown };
          if (typeof id !== "string" || !Array.isArray(box) || box.length !== 4) return [];
          const isPlace = (each: unknown): each is number =>
            typeof each === "number" && Math.abs(each) <= MOST_COORDINATE;
          const [x, y, width, height] = box as unknown[];
          return isPlace(x) && isPlace(y) && isPlace(width) && isPlace(height)
            ? [{ id, box: [x, y, width, height] }]
            : [];
        });
      return { type: "elements", frame, boxes };
    }
    case "texts": {
      const request = count(message.request);
      if (request === undefined || !Array.isArray(message.texts)) return undefined;
      const texts = message.texts.slice(0, TEXT_LIMITS.count).flatMap(readText);
      const given = Array.isArray(message.boxes) ? message.boxes.slice(0, BOX_LIMIT) : undefined;
      const boxes = given?.flatMap(readBox);
      return {
        type: "texts",
        request,
        texts,
        more: message.more === true || message.texts.length > TEXT_LIMITS.count,
        // Boxes say which of the ones before them they are in: one that is none makes that wrong.
        ...(boxes && boxes.length === given?.length && { boxes }),
      };
    }
    case "pong": {
      const nonce = count(message.nonce);
      return nonce === undefined ? undefined : { type: "pong", nonce, ...clockIn(message) };
    }
    case "left": {
      const nonce = count(message.nonce);
      return nonce === undefined ? undefined : { type: "left", nonce };
    }
    default:
      return undefined;
  }
}
