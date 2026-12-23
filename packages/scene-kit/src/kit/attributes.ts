import type { Ease, TweenOptions, TweenProperties } from "aq/kit";
import { complain } from "./complain.ts";
import { digitsOf } from "./format.ts";
import { spring } from "./math.ts";
import { countUp, runNumber } from "./numbers.ts";
import { sway } from "./overlay.ts";
import { drawPath, followPath } from "./paths.ts";
import { aq, clipDuration, onPageReady, unit } from "./runtime.ts";
import { springs } from "./springs.ts";
import { fitText, splitText } from "./text.ts";
import { isLate, stagger, timeline } from "./timeline.ts";
import { ownOpacity } from "./track.ts";

/**
 * The usual moves, written as attributes: `<p data-in="rise">`. Nothing here moves anything by
 * itself. Each attribute is one of the calls of the kit, with the values one would give it, so that
 * a scene can use both, also for the same element.
 */

type Named = Readonly<Record<string, unknown>>;

const ENTRANCES = ["rise", "fade", "left", "right", "pop", "wipe", "blur"] as const;
type Entrance = (typeof ENTRANCES)[number];
const SPLITS = { char: "chars", word: "words", line: "lines" } as const;
const LOOPS = ["float", "pulse", "spin"] as const;

/** What makes an element one of those that come one after the other. */
const MOVES = ["in", "draw", "count", "along"] as const;
const ANY = [...MOVES, "out", "loop", "param", "fit"].map((name) => `[data-${name}]`).join(", ");
/** Those, and what a scene would hardly have for something else. */
const CHECKED = `${ANY}, [data-split], [data-stagger], [data-settle]`;
/** What only says how another one goes, and those that take it. */
const NEEDS: Readonly<Record<string, readonly string[]>> = {
  split: ["in"],
  stagger: ["in", "draw"],
  settle: ["along"],
  turn: ["along"],
  from: ["count"],
  period: ["loop"],
};
/** What one easily writes instead. */
const MEANT: Readonly<Record<string, string>> = {
  delay: "at",
  start: "at",
  duration: "for",
  easing: "ease",
};

/** Seconds from one element to the next, where none says when it comes. */
const STEP = 0.15;
/** Everything of a split text has started after this, however long it is. */
const SPREAD = 0.9;
const GAPS = { char: 0.05, word: 0.08, line: 0.14 } as const;
/** Seconds that something takes to leave, and before the end at which it is gone, see `leave`. */
const EXIT = 0.5;
const LAST_FRAME = 0.04;
/** How high something hops when it gets there, in u, and how high each hop after it is. */
const HOP = 60;
const HOPS = [1, 0.36, 0.1] as const;
/** Seconds up for a hop of 60 u. */
const RISE = 0.2;

type Moving = HTMLElement | SVGElement;

const nameOf = (element: Element) =>
  `<${element.localName}${element.id === "" ? "" : ` id="${element.id}"`}>`;

const wrong = (element: Moving, name: string, takes: string) =>
  complain(`${nameOf(element)} data-${name}="${element.dataset[name]}": it takes ${takes}`);

/** One of a few words, or nothing for anything else, which it says. */
function wordOf<T extends string>(element: Moving, name: string, words: readonly T[]) {
  const { [name]: value } = element.dataset;
  if (value === undefined) return undefined;
  const found = words.find((word) => word === value.trim());
  if (!found) wrong(element, name, words.join(", "));
  return found;
}

const AMOUNT = /^\s*([+-]?)(\d+(?:\.\d+)?|\.\d+)(m?s)?\s*$/;

/** A number, for seconds also as CSS has it. Without a value it is `empty`. */
function amountOf(element: Moving, name: string, takes: string, empty?: number) {
  const { [name]: value } = element.dataset;
  if (value === undefined) return undefined;
  if (value.trim() === "" && empty !== undefined) return empty;
  const [, sign, digits, inUnit] = AMOUNT.exec(value) ?? [];
  if (digits === undefined) {
    wrong(element, name, takes);
    return undefined;
  }
  return (Number(digits) / (inUnit === "ms" ? 1000 : 1)) * (sign === "-" ? -1 : 1);
}

const secondsOf = (element: Moving, name: string) => {
  const seconds = amountOf(element, name, "seconds, such as 0.6");
  if (seconds !== undefined && seconds > 60 && name !== "period") {
    complain(
      `${nameOf(element)} data-${name}="${element.dataset[name]}" is in seconds; for ${seconds} ms write ${seconds / 1000}`,
    );
  }
  return seconds;
};

function easeOf(element: Moving): Ease | undefined {
  const name = element.dataset["ease"]?.trim();
  if (name === undefined) return undefined;
  return Object.hasOwn(springs, name) ? springs[name as keyof typeof springs] : name;
}

const clip = (left: string, right: string) => `inset(-50% ${right} -50% ${left})`;
const WHOLE = clip("-20%", "-20%");
const blur = (radius: number) => `blur(${radius * unit()}px)`;

/** From nothing to what is there. The pieces of a text go by their own size. */
function entranceOf(kind: Entrance, opacity: number, isPiece: boolean): TweenProperties {
  const far = (u: number, em: string) => [isPiece ? em : u, 0] as const;
  const fade = { opacity: [0, opacity] as const };
  if (kind === "rise") return { y: far(50, "0.7em"), ...fade };
  if (kind === "left") return { x: far(-70, "-0.8em"), ...fade };
  if (kind === "right") return { x: far(70, "0.8em"), ...fade };
  if (kind === "pop") return { scale: [isPiece ? 0.2 : 0.6, 1], ...fade };
  if (kind === "wipe") return { clipPath: [clip("0%", "100%"), WHOLE] };
  if (kind === "blur") return { filter: [blur(18), blur(0)], ...fade };
  return fade;
}

/** The same way on, to nothing. */
function exitOf(kind: Entrance, opacity: number): TweenProperties {
  const fade = { opacity: [opacity, 0] as const };
  if (kind === "rise") return { y: [0, -40], ...fade };
  if (kind === "left") return { x: [0, -70], ...fade };
  if (kind === "right") return { x: [0, 70], ...fade };
  if (kind === "pop") return { scale: [1, 0.7], ...fade };
  if (kind === "wipe") return { clipPath: [WHOLE, clip("100%", "0%")] };
  if (kind === "blur") return { filter: [blur(0), blur(18)], ...fade };
  return fade;
}

/** What a list shows of its own, and not what comes on its own. */
const itemsOf = (element: Moving) =>
  [...element.children].filter(
    (child) => !/^(script|style|defs|template)$/.test(child.localName) && !child.matches(ANY),
  );

function enter(element: Moving, at: number): void {
  const kind = wordOf(element, "in", ENTRANCES);
  if (!kind) return;
  const split = wordOf(element, "split", Object.keys(SPLITS) as (keyof typeof SPLITS)[]);
  const gap = secondsOf(element, "stagger");
  const duration = secondsOf(element, "for");
  const ease =
    easeOf(element) ??
    (kind !== "pop"
      ? undefined
      : duration === undefined
        ? springs.pop
        : spring({ bounce: 0.35, duration }));
  const options: TweenOptions = {
    ...(duration !== undefined && { duration }),
    ...(ease !== undefined && { ease }),
  };
  let parts: readonly Element[] = [element];
  let delay = 0;
  if (split && element instanceof SVGElement) {
    complain(`${nameOf(element)} data-split takes the text of HTML apart, and this is SVG`);
  } else if (split) {
    ({ [SPLITS[split]]: parts } = splitText(element));
    delay = gap ?? Math.min(GAPS[split], SPREAD / Math.max(parts.length - 1, 1));
  } else if (gap !== undefined) {
    parts = itemsOf(element);
    delay = gap;
    if (parts.length === 0) {
      complain(
        `${nameOf(element)} data-stagger: it has no elements in it to come one after the other; for its text add data-split="char", "word" or "line"`,
      );
    }
  }
  if (parts.length === 0) return;
  const isPiece = split !== undefined && parts[0] !== element;
  // All parts of one are alike, and a move has one set of values.
  const opacity = isPiece ? 1 : ownOpacity(parts[0] as Element);
  const tween = { ...entranceOf(kind, opacity, isPiece), ...options };
  timeline().add(parts, delay === 0 ? tween : { ...tween, delay: stagger(delay) }, at);
}

function exit(element: Moving): void {
  const kind = wordOf(element, "out", ENTRANCES);
  if (!kind) return;
  timeline().add(
    element,
    { ...exitOf(kind, ownOpacity(element)), duration: EXIT, ease: "inCubic" },
    Math.max(clipDuration() - LAST_FRAME - EXIT, 0),
  );
}

/** When a line or a way starts, how long it takes and how it goes. */
function wayOf(element: Moving, at: number) {
  const duration = secondsOf(element, "for");
  const ease = easeOf(element);
  return { at, ...(duration !== undefined && { duration }), ...(ease !== undefined && { ease }) };
}

const LINES = "path, line, circle, ellipse, rect, polyline, polygon";

function draw(element: Moving, at: number): void {
  const lines = element.matches(LINES) ? [element] : [...element.querySelectorAll(LINES)];
  if (lines.length === 0) {
    complain(`${nameOf(element)} data-draw: there is no line of SVG in it`);
    return;
  }
  const gap = secondsOf(element, "stagger") ?? (lines.length > 1 ? STEP : 0);
  drawPath(lines, { ...wayOf(element, at), stagger: gap });
}

/** The hyphen of COVID-19 is no minus. */
const NUMBER = /(?:(?<![\p{L}\p{N}])-)?\d[\d,]*(?:\.\d+)?/u;

/** The first text in an element that has all of `words` in it. */
function textWith(element: Element, words: string): Text | undefined {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode as Text;
    if (text.data.includes(words)) return text;
  }
  return undefined;
}

/** Only the number runs. What is around it stays as it is, such as a small unit with its own style. */
function count(element: Moving, at: number): void {
  const [written = ""] = NUMBER.exec(element.textContent) ?? [];
  const given = amountOf(
    element,
    "count",
    "the number it gets to, or none for the one in its text",
    NaN,
  );
  const inText = Number(written.replaceAll(",", ""));
  const to = given === undefined || Number.isNaN(given) ? inText : given;
  const from = amountOf(element, "from", "a number") ?? 0;
  if (written === "") {
    if (given === undefined) return;
    if (Number.isNaN(given) || element.querySelector(":not(wbr, br)")) {
      complain(`${nameOf(element)} data-count: there is no number in its text`);
    } else countUp(element, { from, to, ...wayOf(element, at) });
    return;
  }
  const text = textWith(element, written);
  if (!text) {
    complain(
      `${nameOf(element)} data-count: ${written} is in more than one element; put it in one, <b data-count>${written}</b>`,
    );
    return;
  }
  // It ends as it is written: 1957 is a year, 1,957 a number, and 3.50 keeps its last digit.
  const start = text.data.indexOf(written);
  const [, digits = ""] = to === inText ? written.split(".") : [];
  runNumber([{ put: (...parts) => text.replaceWith(...parts) }], {
    from,
    to,
    prefix: text.data.slice(0, start),
    suffix: text.data.slice(start + written.length),
    separator: written.includes(",") ? "," : "",
    digits: Math.max(digits.length, digitsOf(to)),
    ...wayOf(element, at),
  });
}

function along(element: Moving, at: number): void {
  const { along: path = "" } = element.dataset;
  let way: Element | null = null;
  try {
    way = document.querySelector(path);
  } catch {
    // No selector, which is said below.
  }
  if (!way) {
    wrong(element, "along", 'the path it follows, such as "#road", and nothing matches that');
    return;
  }
  const hop = amountOf(element, "settle", "how high it hops at the end, in u, or nothing", HOP);
  const options = wayOf(element, at);
  const { duration = 1.2, ease = hop === undefined ? "inOutCubic" : "inQuad" } = options;
  followPath(element, way, { at, duration, ease, rotate: element.dataset["turn"] !== undefined });
  if (hop === undefined || hop === 0) return;
  const hops = HOPS.flatMap((share) => {
    const long = RISE * Math.sqrt((share * Math.abs(hop)) / HOP);
    return [
      { to: -hop * share, duration: long, ease: "outQuad" },
      { to: 0, duration: long, ease: "inQuad" },
    ];
  });
  timeline().add(element, { y: hops }, at + duration);
}

function loop(element: Moving): void {
  const kind = wordOf(element, "loop", LOOPS);
  const period = secondsOf(element, "period");
  if (kind === "float") sway(element, { y: 10, period: period ?? 5 });
  if (kind === "pulse") sway(element, { scale: 0.04, period: period ?? 2.5 });
  if (kind === "spin") {
    timeline().add(
      element,
      { rotate: [0, 360], duration: period ?? 12, ease: "linear", loop: true },
      0,
    );
  }
}

/** The sizes of type are in pixels, and what `fitText` takes is in u. */
const sizeOf = (element: Moving) =>
  Math.round(Number.parseFloat(getComputedStyle(element).fontSize) / unit());

function fit(element: HTMLElement): void {
  const max = amountOf(element, "fit", "the largest size of its type, in u, or nothing", 0);
  if (max === undefined) return;
  const largest = max === 0 ? sizeOf(element) : max;
  fitText(element, { max: largest, min: Math.min(44, largest) });
}

function write(element: Moving): void {
  const { param = "" } = element.dataset;
  const value = (globalThis as unknown as { aq: typeof aq }).aq.param(param.trim());
  if (typeof value === "string" || typeof value === "number") element.textContent = String(value);
  else {
    wrong(
      element,
      "param",
      value === undefined
        ? "the id of a param of scene.json, and there is none of that id"
        : "a param that is a text or a number",
    );
  }
}

/** Says what does nothing, which nobody would find by looking at the picture. */
function checkNames(element: Moving): void {
  const { dataset } = element;
  for (const [name, by] of Object.entries(NEEDS)) {
    if (dataset[name] === undefined || by.some((one) => dataset[one] !== undefined)) continue;
    complain(
      `${nameOf(element)} data-${name} goes with ${by.map((one) => `data-${one}`).join(" or ")}, which it does not have`,
    );
  }
  for (const [name, meant] of Object.entries(MEANT)) {
    if ((dataset as Named)[name] !== undefined && dataset[meant] === undefined) {
      complain(`${nameOf(element)} data-${name} does nothing; write data-${meant}`);
    }
  }
}

/** When an element comes: its own time, or a bit after the one before it in the page. */
function startOf(element: Moving, before: number | undefined): number {
  const next = before === undefined ? 0 : before + STEP;
  const at = amountOf(element, "at", 'seconds, such as 1.2, or "+0.3" after the one before');
  // As if it were not there, so that one sees the element all the same.
  if (at === undefined || isLate(at, `${nameOf(element)} data-at="${element.dataset["at"]}"`)) {
    return next;
  }
  return element.dataset["at"]?.trim().startsWith("+") ? (before ?? 0) + at : at;
}

/** Does what all the attributes of the page say, once the code of the scene has built it. */
function followAttributes(): void {
  const elements = [...document.querySelectorAll<Moving>(ANY)];
  const has = (name: string) => elements.filter(({ dataset }) => dataset[name] !== undefined);
  for (const element of document.querySelectorAll<Moving>(CHECKED)) checkNames(element);
  // Text first, then its size, and only then can it be taken apart.
  for (const element of has("param")) write(element);
  for (const element of has("fit")) if (element instanceof HTMLElement) fit(element);
  const starts = new Map<Moving, number>();
  let before: number | undefined;
  for (const element of elements) {
    if (!MOVES.some((name) => element.dataset[name] !== undefined)) continue;
    before = startOf(element, before);
    starts.set(element, before);
  }
  // Numbers as well before the text around them is taken apart.
  for (const element of has("count")) count(element, starts.get(element) ?? 0);
  for (const element of elements) {
    const at = starts.get(element);
    if (at !== undefined) {
      if (element.dataset["in"] !== undefined) enter(element, at);
      if (element.dataset["draw"] !== undefined) draw(element, at);
      if (element.dataset["along"] !== undefined) along(element, at);
    }
    if (element.dataset["loop"] !== undefined) loop(element);
    if (element.dataset["out"] !== undefined) exit(element);
  }
}

onPageReady({
  isNeeded: () => document.querySelector(ANY) !== null,
  build: followAttributes,
});
