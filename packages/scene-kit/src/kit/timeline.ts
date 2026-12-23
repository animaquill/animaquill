import { stagger as animeStagger, type StaggerParams } from "animejs";
import type {
  Ease,
  PerTarget,
  Position,
  StaggerOptions,
  Target,
  Timeline,
  TimelineDefaults,
  TweenOptions,
  TweenProperties,
} from "aq/kit";
import { complain } from "./complain.ts";
import { keepTransform, letMove } from "./layout.ts";
import { easeOf } from "./math.ts";
import { clipDuration, noteMeasured, unit } from "./runtime.ts";
import { someElements } from "./targets.ts";
import { currentTrack, isMoved } from "./track.ts";

const DEFAULTS = { duration: 0.8, ease: "outExpo" } as const;

/** How long something that never stops goes on. No clip is longer. */
const FOREVER = 3600;

/** Nobody means a move of more than this, but 800 for 800 ms is an easy slip. */
const TOO_LONG = 60;

/** Says of a moment after the end of the clip that it was meant in milliseconds, when it was. */
export function isLate(at: number, what: string): boolean {
  // Only then does it matter how long the clip is, and a scene is built again when that changes. Half
  // of a clip that was cut in two has moves after its end, so that alone is no mistake.
  if (!(at > TOO_LONG) || at <= clipDuration() + TOO_LONG) return false;
  complain(
    `${what} is in seconds, and the clip ends at ${clipDuration()}; for ${at} ms write ${at / 1000}`,
  );
  return true;
}

/** What moves an element, and not what it looks like. */
const TURNS = /^(scale|rotate|skew)/;
const MOVES = /^(x|y|translate|scale|rotate|skew)/;
/** Lengths that are in u when they are plain numbers. */
const FAR: Readonly<Record<string, string>> = {
  x: "translateX",
  y: "translateY",
  z: "translateZ",
  translateX: "translateX",
  translateY: "translateY",
  translateZ: "translateZ",
};
const LENGTH =
  /^((min|max)?(width|height)|top|right|bottom|left|inset(block|inline)?(start|end)?|(row|column)?gap|(margin|padding)(top|right|bottom|left|block|inline)?(start|end)?|border(top|right|bottom|left)?((left|right)?radius|width)|outline(width|offset)|fontsize|letterspacing|wordspacing|textindent|perspective)$/;
const isLength = (name: string) => LENGTH.test(name.replaceAll("-", "").toLowerCase());

/**
 * What a scene gave for a property, ready to be used more than once: a function says the same about
 * an element each time, also when it is one of chance. Plain numbers become what `length` makes of
 * them.
 */
function settled(value: unknown, length: (number: number) => unknown): unknown {
  if (typeof value === "number") return length(value);
  if (Array.isArray(value)) return value.map((one) => settled(one, length));
  if (typeof value === "function") {
    const made = new Map<unknown, unknown>();
    return (target: unknown, ...rest: unknown[]) => {
      if (!made.has(target)) {
        const said: unknown = (value as (...args: unknown[]) => unknown)(target, ...rest);
        made.set(target, settled(said, length));
      }
      return made.get(target);
    };
  }
  if (typeof value === "object" && value !== null) {
    const result: Record<string, unknown> = { ...value };
    for (const name of ["from", "to"]) {
      if (result[name] !== undefined) result[name] = settled(result[name], length);
    }
    for (const name of ["duration", "delay"]) {
      if (result[name] !== undefined) result[name] = settled(result[name], asIs);
    }
    return result;
  }
  return value;
}
const asIs = (number: number) => number;

/** What a value ends as: "50% 100%" for `["0% 0%", "50% 100%"]`. */
function goalOf(value: unknown): unknown {
  if (Array.isArray(value)) return goalOf(value.at(-1));
  if (typeof value === "function") {
    return (...args: unknown[]) => goalOf((value as (...args: unknown[]) => unknown)(...args));
  }
  return typeof value === "object" && value !== null
    ? goalOf((value as { to?: unknown }).to)
    : value;
}

/** "cards+=0.3": what it counts from, and how far from there. */
const POSITION = /^\s*(.*?)\s*(?:([+-])=\s*([\d.]+))?\s*$/s;

const MOVED_ONLY = /^\s*translate\(\s*(-?[\d.]+)(?:[\s,]+(-?[\d.]+))?\s*\)\s*$/;

/**
 * A shape turns and grows around the corner of the drawing, and a transform in a style replaces the
 * one in its attribute. Neither is what anybody expects to see.
 */
function prepareShape(shape: SVGElement, turns: boolean): void {
  const attribute = shape.getAttribute("transform");
  if (attribute !== null) {
    const [, x, y = "0"] = MOVED_ONLY.exec(attribute) ?? [];
    if (x === undefined) {
      complain(
        `<${shape.localName} transform="${attribute}"> loses its transform when it moves: animate a <g> around it or inside it`,
      );
    } else {
      shape.removeAttribute("transform");
      shape.style.translate = `${x}px ${y}px`;
    }
  }
  if (turns && shape.style.transformOrigin === "") {
    shape.style.transformBox = "fill-box";
    shape.style.transformOrigin = "center";
  }
}

/** Has elements turn and grow around `origin` from the start, if nothing else says where. */
function placeOrigin(elements: readonly Element[], origin: unknown, isFirst: boolean): void {
  for (const [index, element] of elements.entries()) {
    const { style } = element as HTMLElement | SVGElement;
    if (isShape(element)) style.transformBox = "fill-box";
    if (!isFirst || isMoved(element, "transformOrigin")) continue;
    style.transformOrigin = String(
      typeof origin === "function"
        ? (origin as (...args: unknown[]) => unknown)(element, index, elements)
        : origin,
    );
  }
}

/** Shapes, but not the `<svg>` of a page, which is a box like any other. */
const isShape = (element: Element): element is SVGElement =>
  element instanceof SVGElement && element.ownerSVGElement !== null;

/** What says how something moves, and not where to. */
const NO_VALUE = new Set([
  "duration",
  "delay",
  "ease",
  "loop",
  "loopDelay",
  "alternate",
  "reversed",
]);

const easeFor = (ease: Ease) =>
  typeof ease === "string" ? easeOf(ease) : (ease as (progress: number) => number);

export function timeline(defaults: TimelineDefaults = {}): Timeline {
  if (typeof defaults === "function") {
    complain("timeline() takes no function: put it all in scene(() => { … }) to follow parameters");
  }
  const { duration = DEFAULTS.duration, ease = DEFAULTS.ease } = defaults;
  // All of a scene are on the same one, or one that is about the end would take the element away from
  // the one that is about the start.
  const track = currentTrack();
  /** When everything is done that ends. */
  let end = 0;
  /** When what was added last starts and is done. */
  let last = { start: 0, end: 0 };
  const labels = new Map<string, number>();

  const momentOf = (name: string): number => {
    if (name === "") return end;
    if (name === "<") return last.end;
    if (name === "<<") return last.start;
    const at = labels.get(name) ?? Number(name);
    if (!Number.isNaN(at)) return at;
    complain(
      `there is no position "${name}": use seconds, "+=0.2", "<", "<<+=0.2" or the name of a label`,
    );
    return end;
  };
  const positionOf = (at: number | string | undefined): number => {
    if (at === undefined) return end;
    if (typeof at === "number") return at;
    const [, name = "", sign, seconds] = POSITION.exec(at) ?? [];
    return momentOf(name) + (seconds === undefined ? 0 : Number(`${sign}${seconds}`));
  };

  const api: Timeline = {
    add(targets: Target, tween: TweenProperties & TweenOptions, at?: Position) {
      const elements = someElements(targets, "timeline().add");
      if (elements.length === 0) return api;
      const { loop, transformOrigin, ...given } = tween;
      const options: Record<string, unknown> = { ...given };
      const names = Object.keys(given);
      const turns = names.some((name) => TURNS.test(name));
      const shapes = isShape(elements[0] as Element);
      const u = shapes ? 1 : unit();
      const origin =
        transformOrigin === undefined
          ? undefined
          : settled(goalOf(transformOrigin), (number) => `${number * u}px`);
      // Before the shapes get theirs, and there from the start, unless it is set at a moment.
      if (origin !== undefined) placeOrigin(elements, origin, given.duration !== 0);
      if (names.some((name) => MOVES.test(name))) {
        letMove(elements);
        for (const element of elements) if (isShape(element)) prepareShape(element, turns);
        keepTransform(elements.filter((element) => element instanceof HTMLElement));
      }
      for (const name of names) {
        if (NO_VALUE.has(name)) continue;
        const far = FAR[name];
        // `x` of a shape is where it is drawn, and this is about how far it moves.
        if (far !== undefined) delete options[name];
        const length = far !== undefined ? (number: number) => number * u : asIs;
        options[far ?? name] = settled(
          given[name],
          !shapes && isLength(name) ? (number) => `${number * u}px` : length,
        );
      }
      options["duration"] = settled(given.duration ?? duration, asIs);
      if (given.delay !== undefined) options["delay"] = settled(given.delay, asIs);
      options["ease"] = easeFor(given.ease ?? ease);
      const forever = loop === true || loop === Number.POSITIVE_INFINITY;
      for (const name of ["duration", "delay"] as const) {
        // One round of what never ends may well take minutes.
        if (forever && name === "duration") continue;
        const long = given[name];
        if (typeof long === "number" && long > TOO_LONG) {
          complain(`${name}: ${long} is in seconds; for ${long} ms write ${long / 1000}`);
        }
      }
      if (typeof at === "number") isLate(at, `timeline().add(…, ${at})`);
      else if (typeof at === "string") {
        const [, name, , seconds = name] = POSITION.exec(at) ?? [];
        isLate(Number(seconds), `timeline().add(…, "${at}")`);
      }
      const once = typeof given.duration === "number" ? given.duration : duration;
      if (forever) {
        const turn = once + (given.loopDelay ?? 0);
        options["loop"] = Math.min(Math.ceil(FOREVER / Math.max(turn, 0.01)), 100_000);
      } else if (loop !== undefined) options["loop"] = loop;
      const position =
        typeof at === "function"
          ? (settled(
              (...args: Parameters<PerTarget<number>>) => positionOf(at(...args)),
              asIs,
            ) as PerTarget<number>)
          : positionOf(at);
      if (origin !== undefined) {
        // Not on its way while something grows from it: a bar would leave its ground.
        const { delay = 0 } = options;
        last = track.add(elements, { transformOrigin: origin, duration: 0, delay }, position);
      }
      if (origin === undefined || names.some((name) => !NO_VALUE.has(name))) {
        last = track.add(elements, options, position);
      }
      if (!forever) end = Math.max(end, last.end);
      return api;
    },
    set(targets: Target, values: TweenProperties, at?: Position) {
      return api.add(targets, { ...values, duration: 0, ease: "linear" }, at);
    },
    label(name: string, at?: Position) {
      labels.set(name, positionOf(typeof at === "function" ? undefined : at));
      return api;
    },
    get duration() {
      return end;
    },
  };
  return api;
}

export function stagger(
  step: number | readonly [number, number],
  { ease, ...options }: StaggerOptions = {},
): PerTarget<number> {
  // A step in a grid goes by where things are.
  noteMeasured();
  return animeStagger(
    step as number,
    {
      ...options,
      ...(ease !== undefined && { ease: easeOf(ease) }),
    } as unknown as StaggerParams,
  ) as unknown as PerTarget<number>;
}
