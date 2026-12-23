/**
 * `aq/kit`: motion, type, figures, camera, themes and layout for the scenes of AnimaQuill.
 *
 * Rules that hold for all of it:
 *
 * - Times are seconds on the clock of the clip, 0 at its start. `duration: 0.8`, never 800.
 * - Lengths are in `u`, 1/1080 of the short side of the picture, so that one number looks the same
 *   in 16:9, 9:16, 1:1 and 4:3. In CSS it is `calc(72 * var(--u))`. Inside an SVG they are the units
 *   of its viewBox.
 * - A frame depends on its time and nothing else: jumping back and forth always gives the same
 *   picture. There is nothing to play, start or update.
 * - A target is a CSS selector, an element, or a list of those.
 *
 * The same motion can be written on elements, with nothing but the import: `data-in="rise"`,
 * `data-out`, `data-at`, `data-for`, `data-ease`, `data-split`, `data-stagger`, `data-draw`,
 * `data-count`, `data-along`, `data-settle`, `data-loop`, `data-param`, `data-fit`. Topic
 * `howto/scene-kit` of the manual lists what they take.
 *
 * Importing it also brings the styles: `data-theme` on `<html>` and the classes that start with
 * `k-`. They are in a cascade layer, so whatever the scene itself says wins.
 */
declare module "aq/kit" {
  /** The elements something is about: a selector, an element, or lists of them. */
  export type Target =
    string | Element | readonly Target[] | NodeListOf<Element> | HTMLCollectionOf<Element>;

  /**
   * How a move goes. The usual names with `in`, `out`, `inOut` in front: Quad, Cubic, Quart, Quint,
   * Sine, Expo, Circ, Back, Elastic, Bounce; also "linear" and with numbers "outBack(2)".
   * Things that come in take an `out` one, things that go an `in` one, the camera an `inOut` one.
   */
  export type Ease =
    | "linear"
    | `${"in" | "out" | "inOut" | "outIn"}${"Quad" | "Cubic" | "Quart" | "Quint" | "Sine" | "Expo" | "Circ" | "Back" | "Elastic" | "Bounce"}`
    | (string & {})
    | ((progress: number) => number)
    | Spring;

  /** A spring, to give as `ease`. It brings its own duration: `duration` next to it does nothing. */
  export interface Spring {
    readonly ease: (progress: number) => number;
    /** How long it takes to come to rest, in seconds. */
    readonly settlingDuration: number;
  }

  /** A value per target, such as what `stagger` makes. */
  export type PerTarget<T> = (target: Element, index: number, all: readonly Element[]) => T;

  /** One value, `[from, to]`, or steps one after the other. Numbers and CSS values. */
  export type Tween =
    | number
    | string
    | readonly [from: number | string, to: number | string]
    | readonly (number | string)[]
    | {
        readonly from?: number | string;
        readonly to?: number | string | readonly (number | string)[];
        /** Seconds, instead of the one of the whole. */
        readonly duration?: number;
        readonly delay?: number | PerTarget<number>;
        readonly ease?: Ease;
      }
    | readonly {
        readonly to: number | string;
        readonly duration?: number;
        readonly delay?: number;
        readonly ease?: Ease;
      }[]
    | PerTarget<number | string>;

  export interface TweenOptions {
    /** Seconds. Default 0.8. */
    readonly duration?: number | PerTarget<number>;
    /** Seconds to wait first, or `stagger(0.05)` for one after the other. Default 0. */
    readonly delay?: number | PerTarget<number>;
    /** Default "outExpo": fast at first, then a long soft landing. */
    readonly ease?: Ease;
    /** How many more times it runs, or true for as long as the clip is. Default 0. */
    readonly loop?: number | boolean;
    /** Every other run goes backwards. Default false. */
    readonly alternate?: boolean;
    /** Seconds between two runs. Default 0. */
    readonly loopDelay?: number;
    readonly reversed?: boolean;
  }

  /**
   * What can move. Any other CSS property works too, in camel case. Plain numbers for lengths, such
   * as `width`, `left` or `borderRadius`, are in u.
   */
  export interface TweenProperties {
    /** Sideways, to the right. A number is in u; "100%" is of the element itself, "1em" of its type. */
    readonly x?: Tween;
    /** Down. */
    readonly y?: Tween;
    readonly scale?: Tween;
    readonly scaleX?: Tween;
    readonly scaleY?: Tween;
    /** Degrees, clockwise. */
    readonly rotate?: Tween;
    readonly rotateX?: Tween;
    readonly rotateY?: Tween;
    readonly skewX?: Tween;
    /** Where it grows and turns from, such as "50% 100%" for its foot. It stays there from the start. */
    readonly transformOrigin?: string | PerTarget<string>;
    /** 0 to 1. */
    readonly opacity?: Tween;
    readonly color?: Tween;
    readonly backgroundColor?: Tween;
    /** Such as `["blur(12px)", "blur(0px)"]`. */
    readonly filter?: Tween;
    /** Such as `["inset(0 100% 0 0)", "inset(0 0% 0 0)"]`, which wipes something in. */
    readonly clipPath?: Tween;
    readonly [property: string]: unknown;
  }

  /**
   * When something starts: seconds from the start of the clip. Without it, when everything before is
   * done. "+=0.2" and "-=0.2" count from there, "<" is when the one before ends, "<<" when it
   * starts, and "<<+=0.2" a little after that.
   */
  export type Position = number | string | PerTarget<number>;

  export interface Timeline {
    /**
     * Moves targets. Write `[from, to]`, so that nobody has to look up where something was:
     * `.add(".card", { y: [60, 0], opacity: [0, 1], delay: stagger(0.1) }, 0.4)`
     */
    add(targets: Target, tween: TweenProperties & TweenOptions, at?: Position): Timeline;
    /** Sets values from one moment on, without a move. */
    set(targets: Target, values: TweenProperties, at?: Position): Timeline;
    /** Names a moment, to use as a position: `.label("cards", 2)`, then `.add(…, "cards+=0.3")`. */
    label(name: string, at?: Position): Timeline;
    /** Seconds until everything on it is done. What loops forever does not count. */
    readonly duration: number;
  }

  /** What every tween of a timeline has unless it says otherwise. */
  export interface TimelineDefaults {
    /** Seconds. Default 0.8. */
    readonly duration?: number;
    /** Default "outExpo". */
    readonly ease?: Ease;
  }

  /**
   * Builds the scene, and builds it again when a parameter that `build` read has another value:
   * somebody changed the title, or it has keyframes. Before that everything `build` did to the page
   * is taken back, also what it added or wrote by itself, so it can be written as if it only ever
   * ran once. Put everything in it that depends on `aq.param`.
   *
   * A value that changes with every frame does not belong in here, but in `aq.frame`.
   */
  export function scene(build: () => void): void;

  /**
   * A timeline that follows the clip by itself. A scene can have any number of them, also for the same
   * element: at any moment the move that started last has it, however they are written.
   */
  export function timeline(defaults?: TimelineDefaults): Timeline;

  export interface StaggerOptions {
    /** Which one is first: "first", "last", "center", "random" or an index. Default "first". */
    readonly from?: "first" | "last" | "center" | "random" | number;
    /** Columns and rows, for things in a grid: it spreads in both directions. */
    readonly grid?: readonly [columns: number, rows: number];
    readonly axis?: "x" | "y";
    /** What the first one starts with. Default 0. */
    readonly start?: number;
    /** How the steps are spread over the whole. Default even. */
    readonly ease?: Ease;
  }

  /**
   * One after the other: `delay: stagger(0.06)` starts each target 0.06 s after the one before. Two
   * numbers spread a range over all of them: `rotate: stagger([-8, 8])`.
   */
  export function stagger(
    step: number | readonly [number, number],
    options?: StaggerOptions,
  ): PerTarget<number>;

  /** A spring. `bounce` goes from 0, no overshoot, to 1; default 0.3. `duration` is seconds until it seems to have arrived; default 0.6. */
  export function spring(options?: {
    readonly bounce?: number;
    readonly duration?: number;
  }): Spring;

  /** Springs that are ready to use: `soft` hardly overshoots, `pop` does a little, `bouncy` a lot. */
  export const springs: {
    readonly soft: Spring;
    readonly pop: Spring;
    readonly bouncy: Spring;
  };

  export interface SplitText {
    /** One element per character. */
    readonly chars: readonly HTMLElement[];
    /** One element per word, with the punctuation that belongs to it. Never breaks inside. */
    readonly words: readonly HTMLElement[];
    /** One element per line, as it is laid out now. So make it fit first. */
    readonly lines: readonly HTMLElement[];
  }

  /**
   * Takes the text of an element apart, to move its parts. Chinese goes by words, punctuation stays
   * with its word, and what is in the element, such as `<b>` or `<br>`, stays. For more than one
   * element it is the parts of all of them, in order.
   *
   * With `mask`, each word hides what moves out of it: `y: ["100%", "0%"]` makes the characters rise
   * out of the line.
   */
  export function splitText(el: Target, options?: { readonly mask?: boolean }): SplitText;

  export interface FitTextOptions {
    /** The largest size, in u. Default 180. */
    readonly max?: number;
    /** The smallest size, in u; what still does not fit gets more lines. Default 44. */
    readonly min?: number;
    /** How many lines there may be. Default 2, and 3 in an upright picture. */
    readonly lines?: number;
  }

  /**
   * The largest type size at which the text fits the width of its element, in no more than `lines`
   * lines, and the `.k-stage` it is in fits the picture. Lines break between words. Set the text
   * first, then this, then `splitText`. Lines that are written with a line break or `<br>` stay, also
   * when there are more than `lines`. More than one element all get the same size, at which each of
   * them fits. Returns the size, in u.
   */
  export function fitText(el: Target, options?: FitTextOptions): number;

  /**
   * Makes the lines of running text break between words only. The classes for text (`.k-body`,
   * `.k-title` and so on) get this by themselves.
   */
  export function phrases(el: Target): void;

  export interface CountUpOptions {
    /** Default 0. */
    readonly from?: number;
    readonly to: number;
    /** When it starts, in seconds. Default 0. */
    readonly at?: number;
    /** Seconds. Default 1.2. */
    readonly duration?: number;
    /** Default "outExpo". */
    readonly ease?: Ease;
    /** Digits after the point. Default as many as `to` has. */
    readonly digits?: number;
    /** Between thousands. Default ","; "" for none, such as for years. */
    readonly separator?: string;
    readonly prefix?: string;
    readonly suffix?: string;
  }

  /** A number that runs up, or down, to its value. Give the element `k-num` so that it stands still. */
  export function countUp(el: Target, options: CountUpOptions): void;

  export interface PathOptions {
    /** When it starts, in seconds. Default 0. */
    readonly at?: number;
    /** Seconds. Default 1.2. */
    readonly duration?: number;
    /** Default "inOutCubic". */
    readonly ease?: Ease;
  }

  /**
   * Draws lines as if by hand. For any shape of SVG with a stroke: path, line, circle, rect,
   * polyline. An arrow head (`marker-end`) shows when the line gets there. More than one: each starts
   * `stagger` seconds after the one before, default 0.
   */
  export function drawPath(
    path: Target,
    options?: PathOptions & { readonly stagger?: number },
  ): void;

  /**
   * Moves something along a path, by its middle; a shape of SVG that is drawn around 0,0 by that
   * point. The element can be anywhere, also HTML over the SVG. With `rotate` it points where it
   * goes, for something that is drawn pointing right. Default false.
   */
  export function followPath(
    el: Target,
    path: Target,
    options?: PathOptions & { readonly rotate?: boolean },
  ): void;

  /** Turns a path into another: an element, or the text of a `d`. Both open, or both closed. */
  export function morphPath(path: Target, to: Target, options?: PathOptions): void;

  export interface ConnectOptions extends PathOptions {
    /** Default "curve". "elbow" goes in right angles. */
    readonly line?: "curve" | "straight" | "elbow";
    /** Default true. */
    readonly arrow?: boolean;
    /** Space between the line and the boxes, in u. Default 14, and less between boxes that are close. */
    readonly gap?: number;
  }

  /**
   * Draws an arrow from one element to another, for a diagram out of boxes of HTML. It leaves and
   * arrives at the sides that face each other, so it is right for boxes in a row and in a column.
   * Leave at least 80 u between them, or there is little to see of it.
   * Returns the SVG it is in, with the class `k-link`; its color is `--link`.
   */
  export function connect(from: Target, to: Target, options?: ConnectOptions): SVGSVGElement;

  export interface CameraView {
    /** How far the camera is to the right of the middle, in u of the world. */
    readonly x?: number;
    /** How far it is below the middle. */
    readonly y?: number;
    /** 1 is as it is laid out, 2 is twice as close. */
    readonly zoom?: number;
    /** How far the camera is turned, in degrees, clockwise. */
    readonly rotate?: number;
  }

  export interface CameraMove {
    /** When it starts, in seconds. Default when the move before is done. */
    readonly at?: number;
    /** Seconds. Default 1.4. */
    readonly duration?: number;
    /** Default "inOutCubic". */
    readonly ease?: Ease;
  }

  export interface Camera {
    /** Moves to a view. What it does not say stays as it is. */
    to(view: CameraView, move?: CameraMove): Camera;
    /**
     * Moves until an element fills the picture, with `padding` around it, as a share of the picture;
     * default 0.15. It comes no closer than `maxZoom`, default 4.
     */
    focus(
      el: Target,
      move?: CameraMove & { readonly padding?: number; readonly maxZoom?: number },
    ): Camera;
    /** Back to where it started: everything in view. */
    reset(move?: CameraMove): Camera;
  }

  /** The camera over a `.k-world`, a layer that can be larger than the picture. Default ".k-world". */
  export function camera(world?: Target): Camera;

  /** How far something is at a moment: 0 before `at`, 1 after `duration`. Default ease "linear". */
  export function progress(seconds: number, at: number, duration: number, ease?: Ease): number;

  /** From `a` to `b`, by a progress of 0 to 1. */
  export function mix(a: number, b: number, progress: number): number;

  /** Random numbers from 0 to 1 that are the same every time. */
  export function random(seed?: number): () => number;

  /** One particle: what it starts out with. Where it is follows from that and the time. */
  export interface Particle {
    readonly index: number;
    /** Where it starts, in pixels of CSS. */
    readonly x: number;
    readonly y: number;
    /** 0 is far away, 1 is close. */
    readonly depth: number;
    /** Each has its own, all from 0 to 1, to make anything out of. */
    readonly a: number;
    readonly b: number;
    readonly c: number;
    /** One of `colors`. */
    readonly color: string;
  }

  export interface ParticlesOptions {
    /** Default 120. */
    readonly count?: number;
    /** Another number, another arrangement. Default 1. */
    readonly seed?: number;
    /** What it looks like without `draw`. Default "dust". */
    readonly look?: "dust" | "snow" | "stars" | "bubbles" | "confetti";
    /** CSS colors, also `"var(--accent)"`. Default the accents of the theme. */
    readonly colors?: readonly string[];
    /** How fast, 1 is the usual. Default 1. */
    readonly speed?: number;
    /**
     * Draws one, in pixels of CSS. Work out the position from `particle` and `seconds`; there is no
     * position of the frame before.
     */
    readonly draw?: (
      context: CanvasRenderingContext2D,
      particle: Particle,
      seconds: number,
      size: { readonly width: number; readonly height: number; readonly u: number },
    ) => void;
  }

  /**
   * Particles on a canvas, which goes behind the page. It takes the size of the canvas as it is laid
   * out: `<canvas class="k-fill">` fills the picture.
   */
  export function particles(canvas: Target, options?: ParticlesOptions): void;

  export interface LeaveOptions {
    /** Seconds before the end of the clip at which it starts. Default 0.5. */
    readonly before?: number;
    /** Where it goes, in u. Default 0 and -30. */
    readonly x?: number;
    readonly y?: number;
    /** Default 1. */
    readonly scale?: number;
    /** Default "inCubic". */
    readonly ease?: Ease;
    /** Seconds from one target to the next. The last one is still gone at the end. Default 0. */
    readonly stagger?: number;
  }

  /**
   * Fades things out at the end of the clip, on top of whatever else moves them. It goes with the
   * clip when somebody makes it longer or shorter.
   */
  export function leave(targets: Target, options?: LeaveOptions): void;

  export interface SwayOptions {
    /** How far to each side, in u. Default 0. */
    readonly x?: number;
    /** Default 10, and 0 when anything else is given. */
    readonly y?: number;
    /** Degrees. Default 0. */
    readonly rotate?: number;
    /** 0.03 is 3 % larger and smaller. Default 0. */
    readonly scale?: number;
    /** Seconds for once there and back. Default 5. */
    readonly period?: number;
  }

  /** Keeps something gently in motion for as long as the clip is. More than one do not go in step. */
  export function sway(targets: Target, options?: SwayOptions): void;
}
