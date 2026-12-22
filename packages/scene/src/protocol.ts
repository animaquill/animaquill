import type { SceneParam } from "@animaquill/core";
import { REGISTRATION_LIMITS } from "@animaquill/core/registration";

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
 * sharp the preview is just now. How many pixels its picture gets is `SceneLoad.capture`.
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
   * runs, see `ToScene` "resolution", and its code never hears of it.
   */
  readonly capture: number;
  /**
   * `canvas` puts the content into a canvas to capture it. `plain` leaves a normal page, which is
   * all a browser without capture can lay out.
   */
  readonly stage: "canvas" | "plain";
  /** What `scene.json` declares, for `aq.param`. */
  readonly params: readonly SceneParam[];
  /**
   * What the clip holds for the scene when it starts, as it stores it: `param.*`, `element.*` and
   * `object.*`. Code that reads a parameter right away gets it from here. Changes come as `channels`.
   */
  readonly values?: Readonly<Record<string, unknown>>;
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
  /** The frame at the moment `at`. */
  readonly frame: number;
  /** `performance.timeOrigin + performance.now()`, which agrees between processes. */
  readonly at: number;
  /** Timeline seconds per real second. */
  readonly rate: number;
}

/** From the compositor to a scene. */
export type ToScene =
  /** The answer to `hello`. The page runs `code`, and that runs `scene`. */
  | {
      readonly type: "boot";
      readonly runtime: number;
      readonly code: Blob;
      readonly scene: SceneLoad | SoundLoad;
    }
  /** Go to a frame and hold it. Answered by `seeked` or `needs-replay`. */
  | { readonly type: "seek"; readonly request: number; readonly frame: number }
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
  /**
   * Say where the objects of the code are and what can be grabbed of them, whenever that changes
   * while the scene stands still, or stop doing that. Answered by `handles`.
   */
  | { readonly type: "handles"; readonly on: boolean }
  /** Say where the text of the page is, on the frame it is on now. Answered by `texts`. */
  | { readonly type: "texts"; readonly request: number }
  /**
   * Its pictures have this many pixels for a unit of the world from now on, see `SceneLoad.capture`.
   * The frame it is on is captured again. None of the project's code runs for that, and nothing is
   * laid out again. Answered by a `frame` of that size.
   */
  | { readonly type: "resolution"; readonly capture: number }
  | { readonly type: "ping"; readonly nonce: number };

/** A piece of text the page of a scene shows: its words, and its box in CSS pixels of the page. */
export interface SceneText {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** How much a scene tells of its text: a few elements with their first words. */
export const TEXT_LIMITS = { count: 30, characters: 120 } as const;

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
  | { readonly type: "ready"; readonly width: number; readonly height: number }
  /** It cannot run at all. */
  | { readonly type: "failed"; readonly message: string }
  | {
      readonly type: "seeked";
      readonly request: number;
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
   * What the `handles` and `bounds` of the objects of its code said on a frame, by object. Only ever
   * data, which the editor reads with `readHandles`.
   */
  | { readonly type: "handles"; readonly frame: number; readonly handles: unknown }
  /** Where the text of the page is, see `texts`. Only ever data, checked by `readFromScene`. */
  | {
      readonly type: "texts";
      readonly request: number;
      readonly texts: readonly SceneText[];
      /** It had more than `TEXT_LIMITS.count`. */
      readonly more: boolean;
    }
  | { readonly type: "pong"; readonly nonce: number };

/** Whether a message is about what a scene registered, which is the one that can be large. */
export const isRegistration = (data: unknown): boolean =>
  typeof data === "object" && data !== null && (data as { type?: unknown }).type === "objects";

/** Longer than any line of an error message a person would read. */
const MAX_TEXT = 2000;
const MAX_STACK = 4000;

const number = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

const count = (value: unknown): number | undefined =>
  Number.isSafeInteger(value) && (value as number) >= 0 ? (value as number) : undefined;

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
  const position = count(frame);
  const isPicture = typeof ImageBitmap !== "undefined" && image instanceof ImageBitmap;
  if (keys.length !== 3 || position === undefined || !isPicture) return "malformed";
  return { frame: position, image };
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
        : { type: "ready", width, height };
    }
    case "failed":
      return { type: "failed", message: text(message.message) ?? "" };
    case "seeked": {
      const request = count(message.request);
      const frame = count(message.frame);
      return request === undefined || frame === undefined
        ? undefined
        : { type: "seeked", request, frame, stateful: message.stateful === true };
    }
    case "needs-replay": {
      const request = count(message.request);
      const frame = count(message.frame);
      return request === undefined || frame === undefined
        ? undefined
        : { type: "needs-replay", request, frame };
    }
    case "position":
    case "progress": {
      const frame = count(message.frame);
      return frame === undefined ? undefined : { type: message.type, frame };
    }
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
    case "handles": {
      const frame = count(message.frame);
      const { handles } = message;
      return frame === undefined || !Array.isArray(handles)
        ? undefined
        : { type: "handles", frame, handles };
    }
    case "texts": {
      const request = count(message.request);
      if (request === undefined || !Array.isArray(message.texts)) return undefined;
      const texts = message.texts.slice(0, TEXT_LIMITS.count).flatMap((value: unknown) => {
        if (typeof value !== "object" || value === null) return [];
        const item = value as Record<string, unknown>;
        const words = text(item.text, TEXT_LIMITS.characters);
        const x = number(item.x);
        const y = number(item.y);
        const width = number(item.width);
        const height = number(item.height);
        if (!words || x === undefined || y === undefined) return [];
        if (width === undefined || height === undefined || width < 0 || height < 0) return [];
        return [{ text: words, x, y, width, height }];
      });
      return {
        type: "texts",
        request,
        texts,
        more: message.more === true || message.texts.length > TEXT_LIMITS.count,
      };
    }
    case "pong": {
      const nonce = count(message.nonce);
      return nonce === undefined ? undefined : { type: "pong", nonce };
    }
    default:
      return undefined;
  }
}
