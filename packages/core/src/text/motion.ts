import type { SpeedCurve, TransitionValues } from "@animaquill/schema";
import { bezierProgress } from "../curve.ts";
import type { TextGlyph, TextLayout } from "./layout.ts";
import type { TextLayoutStyle } from "./style.ts";

/**
 * How the characters of a text come and go, one after another: where each of them is at a moment.
 * Plain numbers, worked out from the layout of the whole text, so nothing ever moves to another
 * line. All of it is part of the project format. The compositor has this file, so it brings in
 * nothing large.
 */

/** A way for a text to come or go, ready to be worked out: see `PlannedTransition`. */
export interface TextMotion {
  readonly how: { readonly type: string; readonly values?: TransitionValues };
  /** Seconds on the timeline. */
  readonly start: number;
  readonly duration: number;
  readonly curve?: SpeedCurve;
}

export interface TextMotions {
  readonly enter?: TextMotion;
  readonly exit?: TextMotion;
}

/**
 * Where something of a text is, against where it is at rest: a point of the box goes to `scale`
 * times it, plus `x` and `y`. In world units. What moves as one has the same object.
 */
export interface TextPose {
  readonly alpha: number;
  readonly scale: number;
  readonly x: number;
  readonly y: number;
  /** The standard deviation of its blur. */
  readonly blur: number;
  /** Nothing of it shows below this, in the box. */
  readonly cut?: number;
}

export const AT_REST: TextPose = { alpha: 1, scale: 1, x: 0, y: 0, blur: 0 };

/** The bar that writes. */
export interface TextCursor {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** The character it writes, or wrote last, whose color it has. */
  readonly glyph: TextGlyph;
}

export interface TextSpan {
  readonly x: number;
  readonly width: number;
}

/** A text at a moment while it comes or goes. */
export interface TextPoses {
  /** One for each glyph of the layout. */
  readonly glyphs: readonly TextPose[];
  /** Where all of them have the same one, that. */
  readonly whole?: TextPose;
  /** Of the background, where there is one behind all of the text. */
  readonly block: TextPose;
  /** Of the background of each line. */
  readonly lines: readonly TextPose[];
  /** From where to where each line goes, where its characters are further apart than at rest. */
  readonly spans?: readonly TextSpan[];
  readonly cursor?: TextCursor;
  /** The glyphs that go in front of the others. */
  readonly front?: ReadonlySet<number>;
}

/** What a moment is worked out from, besides the motions. */
export interface MovingText {
  readonly layout: TextLayout;
  readonly align: TextLayoutStyle["align"];
  /** What an order by chance goes by: the id of the clip. */
  readonly seed: string;
  /** How wide the picture is: see `TextSource`. */
  readonly pictureWidth: number;
  /** From where to where the ink of each line goes, with outlines: what a line rises out of. */
  readonly inks: () => readonly { readonly top: number; readonly bottom: number }[];
}

/** Shares this close to an end are there: times are floats. */
const CLOSE = 1e-9;

const clamp = (value: number) => Math.min(Math.max(value, 0), 1);

/** Fast first, then ever slower. */
const settle = (share: number) => 1 - (1 - share) ** 3;

/** The same, but it goes a tenth too far on its way. */
const SPRING = 1.70158;
const spring = (share: number) => 1 + (SPRING + 1) * (share - 1) ** 3 + SPRING * (share - 1) ** 2;

/** How far things go, as shares of the size of the characters. */
const RISE = 0.6;
const BLUR = 0.3;
/** The size that `text-pop` starts from. */
const SMALL = 0.3;
/** How much wider than it is `text-spread` starts, where the picture has room for that. */
const SPREAD = 0.4;
const CURSOR = { gap: 0.1, width: 0.07, above: 0.86, below: 0.12 } as const;

/** Numbers by chance that are the same for the same seed: FNV-1a, then mulberry32. */
function chance(seed: string): () => number {
  let state = 0x811c9dc5;
  for (let index = 0; index < seed.length; index += 1) {
    state = Math.imul(state ^ seed.charCodeAt(index), 0x01000193);
  }
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** What goes as one: some glyphs next to each other, all of them on one line but for `all`. */
interface Unit {
  readonly line: number;
  readonly glyphs: number[];
}

function unitsBy(by: unknown, glyphs: readonly TextGlyph[]): readonly Unit[] {
  const units: Unit[] = [];
  let last: unknown;
  glyphs.forEach((glyph, index) => {
    if (glyph.space) return;
    const key =
      by === "all" ? 0 : by === "line" ? glyph.line : by === "word" ? glyph.word : `at ${index}`;
    if (units.length === 0 || key !== last) units.push({ line: glyph.line, glyphs: [] });
    last = key;
    (units.at(-1) as Unit).glyphs.push(index);
  });
  return units;
}

/** How far each of a row is from its middle, in steps: the two around an even middle go together. */
const fromMiddle = (count: number): readonly number[] =>
  Array.from({ length: count }, (_, index) => Math.floor(Math.abs(index - (count - 1) / 2)));

/** When the turn of each unit is: 0 for the first. Some orders have several at once. */
function turnsOf(order: unknown, by: unknown, units: readonly Unit[], seed: string): number[] {
  const turns = units.map((_, index) => index);
  if (order === "backward") return turns.toReversed();
  if (order === "random") {
    const next = chance(seed);
    for (let index = turns.length - 1; index > 0; index -= 1) {
      const other = Math.floor(next() * (index + 1));
      [turns[index], turns[other]] = [turns[other] as number, turns[index] as number];
    }
    return turns;
  }
  if (order !== "center") return turns;
  if (by === "line" || by === "all") return [...fromMiddle(units.length)];
  const lines = Map.groupBy(units, ({ line }) => line);
  return [...lines.values()].flatMap(({ length }) => fromMiddle(length));
}

/** Plans never change, and the layout of a text stays while it moves. */
const timings = new WeakMap<
  TextLayout,
  Map<string, { readonly units: readonly Unit[]; readonly turns: readonly number[] }>
>();

function timingOf({ layout, seed }: MovingText, { by, order }: TransitionValues) {
  let known = timings.get(layout);
  if (!known) timings.set(layout, (known = new Map()));
  const key = `${String(by)} ${String(order)} ${order === "random" ? seed : ""}`;
  let timing = known.get(key);
  if (!timing) {
    const units = unitsBy(by, layout.glyphs);
    timing = { units, turns: turnsOf(order, by, units, seed) };
    known.set(key, timing);
  }
  return timing;
}

/** Where a glyph is without its ink: as wide as it goes, as high as its size. */
const cellOf = ({ x, width, line, font }: TextGlyph, { lines }: TextLayout) => {
  const baseline = lines[line]?.baseline ?? 0;
  return {
    left: x,
    right: x + width,
    top: baseline - 0.88 * font.size,
    bottom: baseline + 0.12 * font.size,
  };
};

/** The middle of some glyphs, by index. */
export const middleOf = (indexes: readonly number[], layout: TextLayout) => {
  const cells = indexes.map((index) => cellOf(layout.glyphs[index] as TextGlyph, layout));
  return {
    x: (Math.min(...cells.map(({ left }) => left)) + Math.max(...cells.map((c) => c.right))) / 2,
    y: (Math.min(...cells.map(({ top }) => top)) + Math.max(...cells.map((c) => c.bottom))) / 2,
  };
};

/** A size around a point that stays where it is. */
export const about = (scale: number, { x, y }: { readonly x: number; readonly y: number }) => ({
  scale,
  x: x * (1 - scale),
  y: y * (1 - scale),
});

/** The way things move, coming as well as going. */
const WAYS: Readonly<Record<string, readonly [x: number, y: number]>> = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
};

/** How much wider than at rest the lines of a text start, so that none is wider than the picture. */
function spreadOf({ layout, pictureWidth }: MovingText): number {
  const widest = Math.max(...layout.lines.map(({ width }) => width));
  return Math.min(Math.max(pictureWidth / widest - 1, 0), SPREAD);
}

/** What the characters of a line spread from. */
const originOf = ({ x, width }: TextSpan, align: MovingText["align"]) =>
  x + width * { left: 0, center: 0.5, right: 1 }[align];

/** Where a cursor stands: after what was written last, or where writing starts. */
function cursorAt(layout: TextLayout, written: number | undefined, first: number): TextCursor {
  const glyph = layout.glyphs[written ?? first] as TextGlyph;
  const { size } = glyph.font;
  const { left, right } = cellOf(glyph, layout);
  const gap = CURSOR.gap * size;
  const width = CURSOR.width * size;
  // It is on the right of what goes from left to right, and before all of it at the start.
  const isRight = glyph.rtl === (written === undefined);
  return {
    x: isRight ? right + gap : left - gap - width,
    y: (layout.lines[glyph.line]?.baseline ?? 0) - CURSOR.above * size,
    width,
    height: (CURSOR.above + CURSOR.below) * size,
    glyph,
  };
}

/** The poses one motion gives at a share of its way in, which an exit goes backward. */
function posesOf(
  text: MovingText,
  motion: TextMotion,
  share: number,
  isExit: boolean,
): TextPoses | undefined {
  const { layout, align } = text;
  const { type, values = {} } = motion.how;
  const { units, turns } = timingOf(text, values);
  if (units.length === 0) return undefined;
  const { curve } = motion;
  const curved = (value: number) => {
    const at = curve ? bezierProgress(...curve, value) : value;
    return Number.isFinite(at) ? clamp(at) : value;
  };
  const isTyped = type === "typewriter";
  const stagger = typeof values["stagger"] === "number" ? clamp(values["stagger"]) : 0;
  const last = turns.reduce((most, turn) => Math.max(most, turn), 0);
  const long = 1 / (1 + last * stagger);
  // Nothing moves on a typewriter, so its speed is that of the writing.
  const at = isTyped ? curved(share) : share;
  const shares = Array.from({ length: last + 1 }, (_, turn) => {
    const own = (at - turn * stagger * long) / long;
    if (isTyped) return own > CLOSE ? 1 : 0;
    return own >= 1 - CLOSE ? 1 : curved(clamp(own));
  });

  const spread = type === "text-spread" ? spreadOf(text) : 0;

  const made = new Map<string, TextPose>();
  /** The pose of what goes at a turn. `key` tells what else it comes from. */
  const pose = (key: string, make: () => Partial<TextPose>): TextPose => {
    let known = made.get(key);
    if (!known) made.set(key, (known = { ...AT_REST, ...make() }));
    return known;
  };
  const poseIn = (unit: Unit, number: number, index: number, own: number): TextPose => {
    const glyph = layout.glyphs[index] as TextGlyph;
    const turn = turns[number] as number;
    const near = settle(own);
    const size = unit.glyphs.reduce(
      (most, each) => Math.max(most, layout.glyphs[each]?.font.size ?? 0),
      0,
    );
    switch (type) {
      case "text-rise": {
        const [x, y] = WAYS[String(values["direction"])] ?? [0, -1];
        // It is still that far from its place as it comes, and already as far past it as it goes.
        const left = (1 - near) * RISE * size * (isExit ? 1 : -1);
        return pose(`${turn} ${size}`, () => ({ alpha: near, x: x * left, y: y * left }));
      }
      case "text-pop":
        return pose(`${turn} ${number}`, () => ({
          alpha: Math.min(own * 3, 1),
          ...about(SMALL + (1 - SMALL) * spring(own), middleOf(unit.glyphs, layout)),
        }));
      case "text-blur":
        return pose(`${turn} ${size}`, () => ({ alpha: own, blur: (1 - near) * BLUR * size }));
      case "text-reveal": {
        const { top, bottom } = text.inks()[glyph.line] ?? { top: 0, bottom: 0 };
        return pose(`${turn} ${glyph.line}`, () => ({
          // A little further than its height, so that no edge of it shows before it comes.
          y: (1 - near) * (bottom - top) * 1.1,
          cut: bottom,
        }));
      }
      case "text-spread": {
        const origin = originOf(layout.lines[glyph.line] ?? { x: 0, width: 0 }, align);
        const off = (glyph.x + glyph.width / 2 - origin) * spread * (1 - near);
        return pose(`${turn} ${index}`, () => ({ alpha: near, x: off }));
      }
      // A typewriter has only 0 and 1 here.
      default:
        return pose(`${turn}`, () => ({ alpha: own }));
    }
  };

  const glyphs: TextPose[] = layout.glyphs.map(() => AT_REST);
  units.forEach((unit, number) => {
    const own = shares[turns[number] as number] as number;
    if (own === 1) return;
    for (const index of unit.glyphs) glyphs[index] = poseIn(unit, number, index, own);
  });

  const all = new Set(units.flatMap((unit) => unit.glyphs.map((index) => glyphs[index])));
  const [whole] = all;

  // A background comes with the first of what is on it. It moves along where all of that is one.
  const follows = type === "text-rise" || type === "text-pop";
  const behind = (isOn: (glyph: TextGlyph) => boolean): TextPose => {
    let first = Infinity;
    const seen = new Set<TextPose>();
    units.forEach((unit, number) => {
      for (const index of unit.glyphs) {
        if (!isOn(layout.glyphs[index] as TextGlyph)) continue;
        first = Math.min(first, turns[number] as number);
        seen.add(glyphs[index] as TextPose);
      }
    });
    const [only, more] = seen;
    if (follows && only && !more) return only;
    const own = shares[first] ?? 0;
    return own === 1 ? AT_REST : { ...AT_REST, alpha: own };
  };

  // A background goes around its lines, with those of the characters that are furthest apart.
  const spans =
    spread > 0
      ? layout.lines.map((line, number) => {
          const nears = units.flatMap(({ glyphs: indexes }, unit) =>
            indexes.some((index) => layout.glyphs[index]?.line === number)
              ? [settle(shares[turns[unit] as number] as number)]
              : [],
          );
          const wider = spread * (1 - Math.min(1, ...nears));
          const origin = originOf(line, align);
          return { x: line.x + (line.x - origin) * wider, width: line.width * (1 + wider) };
        })
      : undefined;

  let cursor: TextCursor | undefined;
  if (isTyped && values["cursor"] === true) {
    let written: number | undefined;
    let latest = -1;
    units.forEach((unit, number) => {
      const turn = turns[number] as number;
      if (shares[turn] !== 1 || turn < latest) return;
      latest = turn;
      written = unit.glyphs.at(-1);
    });
    const first = units[turns.indexOf(0)]?.glyphs[0] ?? 0;
    cursor = cursorAt(layout, written, first);
  }
  return {
    glyphs,
    ...(whole && all.size === 1 && { whole }),
    block: behind(() => true),
    lines: layout.lines.map((_, line) => behind((glyph) => glyph.line === line)),
    ...(spans && { spans }),
    ...(cursor && { cursor }),
  };
}

/** One pose after another. Things that had the same of both have the same again. */
export function follower(): (first: TextPose, then: TextPose) => TextPose {
  const known = new Map<TextPose, Map<TextPose, TextPose>>();
  return (first, then) => {
    if (first === AT_REST) return then;
    if (then === AT_REST) return first;
    let after = known.get(first);
    if (!after) known.set(first, (after = new Map()));
    let both = after.get(then);
    if (!both) {
      const cut = Math.min(first.cut ?? Infinity, then.cut ?? Infinity);
      both = {
        alpha: first.alpha * then.alpha,
        scale: first.scale * then.scale,
        x: first.x * then.scale + then.x,
        y: first.y * then.scale + then.y,
        blur: Math.hypot(first.blur, then.blur),
        ...(cut < Infinity && { cut }),
      };
      after.set(then, both);
    }
    return both;
  };
}

/** Where lines are that spread as they come and as they go, on top of each other. */
function bothSpans(
  { lines }: TextLayout,
  comes: readonly TextSpan[] | undefined,
  goes: readonly TextSpan[] | undefined,
): readonly TextSpan[] | undefined {
  if (!comes || !goes) return comes ?? goes;
  return lines.map((line, index) => {
    const [one, other] = [comes[index] ?? line, goes[index] ?? line];
    return { x: one.x + other.x - line.x, width: one.width + other.width - line.width };
  });
}

/**
 * How far in a text is at a moment: an exit is an enter that goes backward, but for the way that
 * `text-rise` moves, which is what it says for both. 1 is at rest.
 */
function shareAt({ start, duration }: TextMotion, seconds: number, isExit: boolean): number {
  const passed = duration > 0 ? clamp((seconds - start) / duration) : seconds < start ? 0 : 1;
  const share = isExit ? 1 - passed : passed;
  return share >= 1 - CLOSE ? 1 : share;
}

/** Whether a text comes or goes at a moment, instead of just being there. */
export const isInMotion = ({ enter, exit }: TextMotions, seconds: number): boolean =>
  (enter !== undefined && shareAt(enter, seconds, false) < 1) ||
  (exit !== undefined && shareAt(exit, seconds, true) < 1);

/**
 * A text at a moment while it comes or goes, or nothing while it is just there. Where both happen at
 * once, it goes from where coming in has it.
 */
export function textPosesAt(
  text: MovingText,
  { enter, exit }: TextMotions,
  seconds: number,
): TextPoses | undefined {
  const posed = (motion: TextMotion | undefined, isExit: boolean) => {
    const share = motion ? shareAt(motion, seconds, isExit) : 1;
    return motion && share < 1 ? posesOf(text, motion, share, isExit) : undefined;
  };
  const comes = posed(enter, false);
  const goes = posed(exit, true);
  if (!comes || !goes) return comes ?? goes;
  const both = follower();
  const cursor = goes.cursor ?? comes.cursor;
  const spans = bothSpans(text.layout, comes.spans, goes.spans);
  return {
    glyphs: comes.glyphs.map((pose, index) => both(pose, goes.glyphs[index] ?? AT_REST)),
    ...(comes.whole && goes.whole && { whole: both(comes.whole, goes.whole) }),
    block: both(comes.block, goes.block),
    lines: comes.lines.map((pose, index) => both(pose, goes.lines[index] ?? AT_REST)),
    ...(spans && { spans }),
    ...(cursor && { cursor }),
  };
}

/**
 * How far past its ink at rest a text goes while it comes or goes, on every side: the same all
 * through, so that what it is drawn on does not change size from frame to frame.
 */
export function motionReach(
  { enter, exit }: TextMotions,
  { layout }: Pick<MovingText, "layout">,
  seconds: number,
): number {
  const size = layout.glyphs.reduce((most, { font }) => Math.max(most, font.size), 0);
  const reachOf = (motion: TextMotion | undefined, isExit: boolean): number => {
    if (!motion || shareAt(motion, seconds, isExit) >= 1) return 0;
    switch (motion.how.type) {
      case "typewriter":
        return (CURSOR.gap + CURSOR.width) * size;
      case "text-rise":
        return RISE * size;
      case "text-pop":
        // From the middle of all of it at most, a tenth of the way from small to large.
        return 0.05 * Math.max(layout.width, layout.height) + 0.1 * size;
      case "text-blur":
        return 3 * BLUR * size;
      case "text-spread":
        return SPREAD * layout.width;
      default:
        return 0;
    }
  };
  return reachOf(enter, false) + reachOf(exit, true);
}
