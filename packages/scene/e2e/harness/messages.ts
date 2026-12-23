import type { SceneFailure, SceneLoad, SceneProblem } from "../../src/index.ts";

/** What the editor page of the test says to its compositor. */
export interface OpenScene {
  /** By path. Text stays text, and what is not text comes as base64. */
  readonly files: Readonly<Record<string, string | { readonly base64: string }>>;
  readonly assets?: Readonly<Record<string, { readonly base64: string }>>;
  readonly entry: string;
  readonly stage?: "canvas" | "plain";
  readonly fps?: number;
  readonly seed?: number;
  /** Where the clip ends, in seconds of the scene. */
  readonly duration?: number;
  readonly pixelRatio?: number;
  /** How many pixels a unit of its pictures takes to begin with. The same as `pixelRatio` without. */
  readonly capture?: number;
  /** The size of the scene. 1280 by 720 without it. A larger one needs a larger page, see editor.ts. */
  readonly view?: { readonly width: number; readonly height: number };
  readonly params?: SceneLoad["params"];
  /** What the clip holds for the scene when it starts. */
  readonly values?: Readonly<Record<string, unknown>>;
  /** Looking at pictures takes time, which a test about how many there are does not have. */
  readonly closePictures?: boolean;
  /** Reads every pixel of its pictures, which takes too long for a test that plays or walks. */
  readonly comparePictures?: boolean;
  /** Keeps asking for this frame until the scene is ready, without waiting for it. */
  readonly seekAtOnce?: number;
  /** Starts with a frame of no size, like a frame in a process that has not caught up yet. */
  readonly startHidden?: boolean;
  /** See `SceneHostOptions`. */
  readonly onlyOnce?: boolean;
  readonly watchdog?: {
    readonly hello?: number;
    readonly loading?: number;
    readonly running?: number;
    readonly seekStallMs?: number;
    readonly replayBurst?: number;
    readonly replaysPerSecond?: number;
  };
  /** Closes the scene from inside the callback that tells about a failure. */
  readonly closeOnFailure?: boolean;
  /** Tighter than the real rules, to get to the limit sooner. */
  readonly messageRules?: {
    readonly burstMessages?: number;
    readonly messagesPerSecond?: number;
    readonly burstPictures?: number;
    readonly picturesPerSecond?: number;
  };
}

export interface Call {
  readonly call: number;
  readonly method: string;
  readonly args: readonly unknown[];
}

export interface Reply {
  readonly reply: number;
  readonly value?: unknown;
  readonly error?: string;
}

/** A picture that came out of a scene. */
export interface PictureInfo {
  readonly frame: number;
  readonly width: number;
  readonly height: number;
  /** The color in the middle of it, with its alpha. */
  readonly middle: readonly number[];
  /** Those at the top left and at the bottom left. */
  readonly corners: readonly (readonly number[])[];
  /** With `comparePictures`: all of its pixels as one number, to tell whether two are the same. */
  readonly hash?: number;
  /** With `comparePictures`: all of it made very small, as red, green, blue and alpha. */
  readonly small?: readonly number[];
}

/** What the test can see of a scene. */
export interface SceneInfo {
  readonly origin: string | undefined;
  readonly state: string;
  readonly capture: boolean | undefined;
  readonly problems: readonly SceneProblem[];
  readonly failures: readonly SceneFailure[];
  readonly positions: readonly number[];
  readonly pictures: readonly PictureInfo[];
  readonly frames: number;
}
