import type { RenderLayer, RenderPlan } from "./render-plan.ts";
import {
  boxOf,
  isShownAt,
  layerMatrix,
  sceneViewOf,
  shownAt,
  transformPoint,
  type Rect,
  type Size,
} from "./view.ts";

/**
 * What is wrong with a picture, as far as it can be told for sure: text on text, text cut off or
 * at the very edge, letters nobody can read, text in the color of what is behind it, fonts that are
 * not there. A picture that is as somebody meant it must not get a word here, so what could be on
 * purpose (large type that runs off the picture, a label on a photo, letters that are still coming
 * in, small print in a corner) is left alone, and so is what cannot be told.
 *
 * The compositor asks this of every moment it renders for AI, to look again at the ones with
 * something to say, and the tools ask it for the words.
 */

/** A block of text as the page of a scene says it, see `SceneText` of the scenes. */
export interface PageText extends Rect {
  readonly text: string;
  readonly name?: string;
  readonly size?: number;
  readonly opacity?: number;
  readonly color?: readonly [red: number, green: number, blue: number, alpha: number];
  readonly lines?: readonly Rect[];
  readonly cut?: { readonly share: number; readonly by?: string };
  readonly loose?: boolean;
  readonly covered?: boolean;
  readonly fonts?: readonly string[];
  /** A canvas of its page lies where it is, and is one that the picture has over the HTML. */
  readonly underCanvas?: boolean;
  /** The page lays all of it out outside of itself. */
  readonly outside?: boolean;
  /** `underCanvas`, and the picture shows no letters there: the compositor looked. */
  readonly behindCanvas?: boolean;
  /** It is somewhere else, or as opaque as before, a moment later: the compositor looked. */
  readonly moving?: boolean;
  /** How it stands out from what is behind it, from the picture, as WCAG has contrast: 1 to 21. */
  readonly contrast?: number;
}

/** The text of the scene of a clip at a moment. */
export interface LayerTexts {
  /** The clip, by id. */
  readonly layer: string;
  readonly texts: readonly PageText[];
}

/** How far from each edge of the picture text has to stay, in world units. */
export interface Insets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export type PictureSide = keyof Insets;

/** A text of a scene in the world, see `placeTexts`. */
export interface PlacedText {
  readonly layer: string;
  /** Which of the texts of its layer it is. */
  readonly index: number;
  readonly text: string;
  readonly name?: string;
  /** The box of its words, and where the letters of its first lines are. */
  readonly box: Rect;
  readonly lines: readonly Rect[];
  /** How large its letters are, in world units: the short side of the picture is 1080 of them. */
  readonly size?: number;
  /** With that of its clip, and the fades of it. */
  readonly opacity: number;
  /** Nothing certain can be said of where it is, or of how it looks. */
  readonly unsure: boolean;
  readonly said: PageText;
}

/** One thing that is wrong with a text on a picture. Sizes are in world units. */
export type PictureIssue =
  | {
      readonly kind: "overlap";
      readonly text: PlacedText;
      readonly other: PlacedText;
      /** Of the letters of the smaller one. */
      readonly share: number;
    }
  | {
      readonly kind: "cut";
      readonly text: PlacedText;
      readonly share: number;
      /** The element that cuts it, or the edge of the picture. */
      readonly by?: string;
      readonly side?: PictureSide;
    }
  | {
      readonly kind: "edge";
      readonly text: PlacedText;
      readonly side: PictureSide;
      /** How far it stays from the edge, and how far it should. */
      readonly left: number;
      readonly safe: number;
    }
  | {
      readonly kind: "small";
      readonly text: PlacedText;
      readonly size: number;
      /** More of the same scene that are as small, or smaller. */
      readonly more: number;
    }
  | { readonly kind: "contrast"; readonly text: PlacedText; readonly contrast: number }
  /** A canvas hides it, though its page has it in front. */
  | { readonly kind: "canvas"; readonly text: PlacedText }
  /** None of it is ever on the picture. */
  | { readonly kind: "outside"; readonly text: PlacedText; readonly side?: PictureSide }
  | { readonly kind: "font"; readonly text: PlacedText; readonly fonts: readonly string[] };

const SHORT_SIDE = 1080;
/** The sides of the picture, in the order they are told. */
const SIDES = ["left", "right", "top", "bottom"] as const;

/** A clip that is less opaque than this is on its way in or out, or meant to be faint. */
const SOLID = 0.95;
/** Text fainter than this is there for the look of it. */
const FAINT = 0.6;
/** Letters this large are a shape more than words, and may run off the picture. */
const HUGE = 0.3 * SHORT_SIDE;
/** Below the first nobody can read letters on a phone; below the second, only as small print. */
export const SMALL_ALWAYS = 14.5;
export const SMALL_MOSTLY = 20;
/** This much of the picture at the top and the bottom is where small print goes. */
const SMALL_PRINT = 0.15;
/** Text on text has to share this much of the letters of the smaller one. */
const OVERLAP = 0.12;
/** One text that many times larger than another is behind it on purpose. */
const BACKDROP = 3;
/** Less than this of a line is cut by rounding, or by the tail of a letter. */
const CUT = 0.12;
/** Below this, letters are about the color of what is behind them. */
const CONTRAST = 1.8;
/** Of text that the picture says nothing sure about, the edge counts from this much of the insets. */
const NEAR_EDGE = 0.4;

const area = ({ width, height }: Rect) => width * height;

function shared(a: Rect, b: Rect): number {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return width > 0 && height > 0 ? width * height : 0;
}

/** Where the texts of scenes are in the world at a moment, from where their pages laid them out. */
export function placeTexts(
  plan: Pick<RenderPlan, "layers" | "stage">,
  seconds: number,
  said: readonly LayerTexts[],
): PlacedText[] {
  const placed: PlacedText[] = [];
  for (const layer of plan.layers) {
    if (layer.source.kind !== "scene" || !isShownAt(layer, seconds)) continue;
    const texts = said.find((each) => each.layer === layer.id)?.texts;
    if (texts) placed.push(...placeOnLayer(layer, seconds, plan.stage, texts));
  }
  return placed;
}

function placeOnLayer(
  layer: RenderLayer,
  seconds: number,
  stage: Size,
  texts: readonly PageText[],
): PlacedText[] {
  const view = sceneViewOf(layer, stage);
  const box = boxOf(layer, seconds, undefined, stage);
  const matrix = layerMatrix(layer, seconds, box);
  const sx = box.width / view.width;
  const sy = box.height / view.height;
  const rect = ({ x, y, width, height }: Rect): Rect => {
    const points = [
      { x, y },
      { x: x + width, y },
      { x: x + width, y: y + height },
      { x, y: y + height },
    ].map((point) => transformPoint(matrix, { x: point.x * sx, y: point.y * sy }));
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    const left = Math.min(...xs);
    const top = Math.min(...ys);
    return { x: left, y: top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
  };
  const [a, b] = matrix;
  const turned = Math.abs(Math.atan2(b, a)) > 0.05;
  const scale = Math.hypot(matrix[2], matrix[3]) * sy;
  const shown = shownAt(layer, seconds);
  return texts.flatMap((said, index) => {
    const world = rect(said);
    if (!Number.isFinite(world.x) || !Number.isFinite(world.width)) return [];
    const opacity = shown * (said.opacity ?? 1);
    // Letters without a fill get theirs from elsewhere, such as a gradient behind them.
    const inked = opacity * (said.color?.[3] || 1);
    return [
      {
        layer: layer.id,
        index,
        text: said.text,
        ...(said.name !== undefined && { name: said.name }),
        box: world,
        lines: said.lines ? said.lines.map(rect) : [world],
        ...(said.size !== undefined && { size: said.size * scale }),
        opacity,
        unsure:
          turned || shown < SOLID || said.loose === true || said.moving === true || inked < FAINT,
        said,
      },
    ];
  });
}

/** Whether a text has words, and not only signs that make up a pattern. */
const hasWords = (text: string) => /[\p{L}\p{N}]/u.test(text);

function overlaps(texts: readonly PlacedText[]): PictureIssue[] {
  const found: PictureIssue[] = [];
  for (const [at, one] of texts.entries()) {
    for (const other of texts.slice(at + 1)) {
      if (one.said.covered || other.said.covered) continue;
      // The same words twice are a shadow or an outline.
      if (one.text === other.text || !hasWords(one.text) || !hasWords(other.text)) continue;
      const [small = 0, large = 0] = [one.size, other.size]
        .filter((size) => size !== undefined)
        .toSorted((a, b) => a - b);
      if (small > 0 && large / small >= BACKDROP) continue;
      if (one.opacity < SOLID || other.opacity < SOLID) continue;
      const both = one.lines.reduce(
        (sum, line) => sum + other.lines.reduce((part, each) => part + shared(line, each), 0),
        0,
      );
      const least = Math.min(
        one.lines.reduce((sum, line) => sum + area(line), 0),
        other.lines.reduce((sum, line) => sum + area(line), 0),
      );
      const share = least > 0 ? both / least : 0;
      if (share >= OVERLAP)
        found.push({ kind: "overlap", text: one, other, share: Math.min(1, share) });
    }
  }
  return found;
}

/** What is cut off, or too near an edge: the worst of a text, and only one of the two. */
function atEdges(text: PlacedText, stage: Size, safe: Insets | undefined, near: number) {
  const { cut } = text.said;
  if ((text.size ?? 0) >= HUGE) return undefined;
  const picture = {
    left: -stage.width / 2,
    top: -stage.height / 2,
    right: stage.width / 2,
    bottom: stage.height / 2,
  };
  /** How far the letters stay from each edge; below 0 they go past it. */
  const left = (line: Rect): Insets => ({
    left: line.x - picture.left,
    right: picture.right - (line.x + line.width),
    top: line.y - picture.top,
    bottom: picture.bottom - (line.y + line.height),
  });
  /** A line that is not on the picture at all waits there. */
  const isOff = (line: Rect, each: Insets) =>
    SIDES.some(
      (side) => each[side] <= -(side === "left" || side === "right" ? line.width : line.height),
    );
  let worst: { side: PictureSide; left: number; share: number } | undefined;
  for (const line of text.lines) {
    const each = left(line);
    if (isOff(line, each)) continue;
    for (const side of SIDES) {
      const size = side === "left" || side === "right" ? line.width : line.height;
      if (!worst || each[side] < worst.left)
        worst = { side, left: each[side], share: Math.max(0, -each[side]) / Math.max(size, 1) };
    }
  }
  if (cut && cut.share >= CUT && cut.by !== undefined)
    return { kind: "cut", text, share: cut.share, by: cut.by } as const;
  if (worst && worst.share >= CUT)
    return { kind: "cut", text, share: worst.share, side: worst.side } as const;
  // The page of the scene ends inside the picture, as where its clip is a part of it.
  if (cut && cut.share >= CUT) return { kind: "cut", text, share: cut.share } as const;
  if (!safe) return undefined;
  let edge: Extract<PictureIssue, { kind: "edge" }> | undefined;
  for (const line of text.lines) {
    const each = left(line);
    if (isOff(line, each)) continue;
    for (const side of SIDES) {
      const wanted = safe[side];
      if (each[side] >= wanted * near) continue;
      if (!edge || wanted - each[side] > edge.safe - edge.left)
        edge = { kind: "edge", text, side, left: Math.max(0, each[side]), safe: wanted };
    }
  }
  return edge;
}

function tooSmall(texts: readonly PlacedText[], stage: Size): PictureIssue[] {
  const byLayer = new Map<string, PlacedText[]>();
  for (const text of texts) {
    const { size } = text;
    if (size === undefined || size <= 0 || text.said.covered || !hasWords(text.text)) continue;
    const middle = text.box.y + text.box.height / 2;
    const isSmallPrint = Math.abs(middle) > stage.height * (0.5 - SMALL_PRINT);
    if (size >= (isSmallPrint ? SMALL_ALWAYS : SMALL_MOSTLY)) continue;
    const list = byLayer.get(text.layer) ?? [];
    byLayer.set(text.layer, list);
    list.push(text);
  }
  return [...byLayer.values()].map((list) => {
    const text = list.reduce((least, each) =>
      (each.size as number) < (least.size as number) ? each : least,
    );
    return { kind: "small", text, size: text.size as number, more: list.length - 1 };
  });
}

/** Past which edge of the picture a text is; none where only the page of its scene ends before it. */
function sideOf({ box }: PlacedText, stage: Size): PictureSide | undefined {
  if (box.x >= stage.width / 2) return "right";
  if (box.x + box.width <= -stage.width / 2) return "left";
  if (box.y >= stage.height / 2) return "bottom";
  return box.y + box.height <= -stage.height / 2 ? "top" : undefined;
}

/** Text that does not show at all, which is all there is to say of it. */
function unseen(text: PlacedText, stage: Size): PictureIssue | undefined {
  if (text.said.covered || !hasWords(text.text)) return undefined;
  if (text.said.behindCanvas) return { kind: "canvas", text };
  if (!text.said.outside || (text.size ?? 0) >= HUGE) return undefined;
  const side = sideOf(text, stage);
  return { kind: "outside", text, ...(side && { side }) };
}

/** What the picture has to have of the words of a scene for their font to be worth a word. */
const COMMON_FONTS =
  /pingfang|hiragino|heiti|songti|kaiti|stheiti|stsong|stkaiti|yahei|jhenghei|simhei|simsun|dengxian|fangsong|noto|source han|思源|微软雅黑|苹方|黑体|宋体|楷体|仿宋|等线|helvetica|arial|segoe|roboto|inter|san francisco|sf pro|sf mono|times|georgia|courier|consolas|menlo|monaco|verdana|tahoma|trebuchet|impact|cambria|calibri|futura|avenir|ubuntu|cantarell|dejavu|liberation|jetbrains|cascadia|fira|apple color emoji|emoji/i;

/**
 * What is wrong with the text of a picture. With `strict` the insets count as they are, as where
 * somebody asked for them; otherwise only text that is almost at the edge is said.
 */
export function pictureIssues(
  texts: readonly PlacedText[],
  stage: Size,
  { safe, strict = false }: { readonly safe?: Insets | undefined; readonly strict?: boolean } = {},
): PictureIssue[] {
  const certain = texts.filter(({ unsure }) => !unsure);
  const sure = certain.filter(({ said }) => !said.behindCanvas && !said.outside);
  const fonts = new Set<string>();
  return [
    ...certain.flatMap((text) => unseen(text, stage) ?? []),
    ...overlaps(sure),
    ...sure.flatMap((text) => {
      if (text.said.covered) return [];
      const found = atEdges(text, stage, safe, strict ? 1 : NEAR_EDGE);
      return found ? [found] : [];
    }),
    ...tooSmall(sure, stage),
    ...sure.flatMap((text): PictureIssue[] => {
      const { contrast, covered } = text.said;
      if (contrast === undefined || covered || contrast >= CONTRAST) return [];
      return [{ kind: "contrast", text, contrast }];
    }),
    ...sure.flatMap((text): PictureIssue[] => {
      const missing = text.said.fonts;
      const key = `${text.layer}\n${missing?.join()}`;
      // Fonts of other computers, for them: what shows here is what the author left it to.
      if (!missing || missing.some((font) => COMMON_FONTS.test(font)) || fonts.has(key)) return [];
      fonts.add(key);
      return [{ kind: "font", text, fonts: missing }];
    }),
  ];
}

/** The clips of the texts that issues are about. */
export const layersOfIssues = (issues: readonly PictureIssue[]): ReadonlySet<string> =>
  new Set(
    issues.flatMap((issue) =>
      issue.kind === "overlap" ? [issue.text.layer, issue.other.layer] : [issue.text.layer],
    ),
  );

/** Moved by less than this share of its height, or of a pixel or so, a text stands still. */
const STILL = 0.04;

/**
 * The texts of a scene with those marked that are not where they were a moment later, or not as
 * opaque, or of which another part is cut off, as where a box opens up over them: they are on their
 * way, and what is wrong with them now is over soon.
 */
export function markMoving(
  now: readonly PageText[],
  later: readonly PageText[] | undefined,
): PageText[] {
  return now.map((text) => {
    const same = later?.find(
      (each, index) =>
        each.name === text.name && (each.text === text.text || now.indexOf(text) === index),
    );
    const reach = Math.max(1.5, (text.size ?? text.height) * STILL);
    const stands =
      same !== undefined &&
      same.text === text.text &&
      Math.abs(same.x - text.x) <= reach &&
      Math.abs(same.y - text.y) <= reach &&
      Math.abs(same.width - text.width) <= reach &&
      Math.abs((same.opacity ?? 1) - (text.opacity ?? 1)) <= 0.03 &&
      Math.abs((same.cut?.share ?? 0) - (text.cut?.share ?? 0)) <= 0.005;
    return stands ? text : { ...text, moving: true };
  });
}

/** So much more a text stands out, in its color or how opaque it is, once its turn has come. */
const LIT = 2;

/** Whether a text is too much like what is behind it to be seen, as its picture has it. */
const isDim = ({ contrast }: PageText): boolean => contrast !== undefined && contrast < CONTRAST;

/** Whether any of the texts of a scene is hard to see, so that `forgiveDim` has something to do. */
export const hasDim = (texts: readonly PageText[]): boolean => texts.some(isDim);

/**
 * The texts of a scene without the contrast of those that only wait for their turn, as the number
 * of a step does, or a word that is yet to be said: at another moment they are in a color that
 * stands out from the one they have now, or far more opaque. `others` are those other moments.
 */
export function forgiveDim(
  texts: readonly PageText[],
  others: readonly (readonly PageText[])[],
): PageText[] {
  const strength = (text: PageText) => (text.color?.[3] ?? 1) * (text.opacity ?? 1);
  const isLit = (now: PageText, then: PageText) => {
    if (!now.color || !then.color || then.name !== now.name || then.text !== now.text) return false;
    if (strength(then) < strength(now) * 0.9) return false;
    const [r, g, b] = now.color;
    const [red, green, blue] = then.color;
    return (
      strength(then) >= strength(now) * LIT || contrastOf([r, g, b], [red, green, blue]) >= LIT
    );
  };
  return texts.map((text) => {
    if (!isDim(text) || !others.some((there) => there.some((then) => isLit(text, then))))
      return text;
    const { contrast: _contrast, ...rest } = text;
    return rest;
  });
}

/**
 * A plan with nothing but one clip, as its content is by itself: without what is before and behind
 * it, its transitions and effects, and how opaque it is, for looking at what the content does.
 */
export function onlyClip(plan: RenderPlan, id: string): RenderPlan {
  const layers = plan.layers
    .filter((layer) => layer.id === id)
    .map(({ enter: _enter, exit: _exit, shows: _shows, effects: _effects, ...layer }) => ({
      ...layer,
      channels: Object.fromEntries(
        Object.entries(layer.channels).filter(([path]) => path.startsWith("transform.")),
      ),
    }));
  return { ...plan, layers, joins: [] };
}

/** The insets that a kind of picture needs: 5% of the short side for titles, more where an app draws over it. */
export function safeInsets(kind: "title" | "douyin", stage: Size): Insets {
  const title = SHORT_SIDE * 0.05;
  if (kind === "title" || stage.height <= stage.width)
    return { top: title, right: title, bottom: title, left: title };
  // Its bar on top, the buttons on the right, the name and the words of the post at the bottom.
  return {
    top: stage.height * 0.07,
    right: stage.width * 0.14,
    bottom: stage.height * 0.2,
    left: title,
  };
}

/** Contrast of two colors to 255, as WCAG has it: 1 for the same, 21 for black on white. */
export function contrastOf(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
): number {
  const light = (color: readonly [number, number, number]) => {
    const [red, green, blue] = color.map((part) => {
      const value = part / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const [dark = 0, bright = 0] = [light(a), light(b)].toSorted((one, other) => one - other);
  return (bright + 0.05) / (dark + 0.05);
}

/** Of the pixels around a text, this many have to be of one color for it to be what is behind it. */
const BACKGROUND_SHARE = 0.35;

/**
 * How a text stands out from what is behind it, from the pixels it is on: the color most of them
 * have is what is behind it, and against that goes the color the style of the text says, or the
 * pixel that differs most, whichever stands out more, as an outline or a shadow can make it
 * readable too. Nothing where the pixels have no color most of them share, as on a photo.
 */
export function measuredContrast(
  pixels: ArrayLike<number>,
  color: PageText["color"],
  opacity: number,
): number | undefined {
  const count = pixels.length / 4;
  if (count < 16 || !color || color[3] === 0) return undefined;
  const bins = new Map<number, number>();
  for (let at = 0; at < pixels.length; at += 4) {
    const bin =
      ((pixels[at] as number) >> 4) * 256 +
      ((pixels[at + 1] as number) >> 4) * 16 +
      ((pixels[at + 2] as number) >> 4);
    bins.set(bin, (bins.get(bin) ?? 0) + 1);
  }
  let most = 0;
  let top = 0;
  for (const [bin, many] of bins) if (many > most) [top, most] = [bin, many];
  if (most / count < BACKGROUND_SHARE) return undefined;
  const behind: [number, number, number] = [
    (top >> 8) * 16 + 8,
    ((top >> 4) & 15) * 16 + 8,
    (top & 15) * 16 + 8,
  ];
  let best = 1;
  for (const [bin, many] of bins) {
    // A pixel or two are noise.
    if (many < Math.max(2, count * 0.004)) continue;
    const each: [number, number, number] = [
      (bin >> 8) * 16 + 8,
      ((bin >> 4) & 15) * 16 + 8,
      (bin & 15) * 16 + 8,
    ];
    best = Math.max(best, contrastOf(each, behind));
  }
  const alpha = color[3] * opacity;
  const drawn = [0, 1, 2].map(
    (part) => (color[part] as number) * alpha + (behind[part] as number) * (1 - alpha),
  ) as [number, number, number];
  return Math.round(Math.max(best, contrastOf(drawn, behind)) * 10) / 10;
}

/** Colors nearer to each other than this say nothing of whether letters show. */
const TELLS_APART = 60;
/** Letters of a few pixels are drawn at least this far from what is behind them to their color. */
const INKED = 0.35;
/** Of the place of a text, at least this much is such letters, however thin they are. */
const LEAST_INK = 0.004;

/**
 * Whether anything where a text is goes from what is behind it towards the color of its letters.
 * False only where there is nothing of the kind, as under a canvas painted all over; undefined where
 * the pixels cannot tell.
 */
export function anyInk(
  pixels: ArrayLike<number>,
  color: PageText["color"],
  opacity: number,
): boolean | undefined {
  const count = pixels.length / 4;
  if (count < 60 || !color || color[3] < 0.5) return undefined;
  // Letters take up less than half of their place, so the middle value is what is behind them.
  const behind = [0, 1, 2].map((part) => {
    const values = new Uint8Array(count);
    for (let at = 0; at < count; at += 1) values[at] = pixels[at * 4 + part] as number;
    return values.toSorted()[count >> 1] as number;
  });
  const way = behind.map((value, part) => (color[part] as number) - value);
  const length = way.reduce((sum, part) => sum + part * part, 0);
  if (length < TELLS_APART ** 2) return undefined;
  const least = INKED * color[3] * opacity * length;
  let inked = 0;
  for (let at = 0; at < pixels.length; at += 4) {
    const along = way.reduce(
      (sum, part, index) =>
        sum + part * ((pixels[at + index] as number) - (behind[index] as number)),
      0,
    );
    if (along >= least) inked += 1;
  }
  return inked >= Math.max(2, count * LEAST_INK);
}

/** A difference of a channel between two pixels next to each other that a smooth gradient has at most. */
const SMOOTH = 7;

/**
 * Whether a picture is one color or a smooth gradient, with nothing on it. It stops at the first
 * thing it finds, so a picture with something on it costs next to nothing.
 */
export function isFlat(pixels: ArrayLike<number>, width: number, height: number): boolean {
  const differs = (a: number, b: number) =>
    Math.abs((pixels[a] as number) - (pixels[b] as number)) > SMOOTH ||
    Math.abs((pixels[a + 1] as number) - (pixels[b + 1] as number)) > SMOOTH ||
    Math.abs((pixels[a + 2] as number) - (pixels[b + 2] as number)) > SMOOTH;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      if (x > 0 && differs(at, at - 4)) return false;
      if (y > 0 && differs(at, at - width * 4)) return false;
    }
  }
  return true;
}

/** A color this near the one of a text is of its letters. */
const INK_NEAR = 60;
/** Of the place of the letters of a text, about this much has their color where they show. */
const INK_SHOWS = 0.03;

/**
 * Whether the letters of a text show on a picture, from the pixels where they are, without those
 * where another text is too. Nothing where too little is left to say so. All in pixels.
 */
export function inkShows(
  pixels: ArrayLike<number>,
  width: number,
  height: number,
  { lines, color }: { readonly lines: readonly Rect[]; readonly color: PageText["color"] },
  without: readonly Rect[],
): boolean | undefined {
  if (!color || color[3] < 0.5) return undefined;
  let count = 0;
  let inked = 0;
  for (const line of lines) {
    const right = Math.min(width, Math.ceil(line.x + line.width));
    const bottom = Math.min(height, Math.ceil(line.y + line.height));
    for (let y = Math.max(0, Math.floor(line.y)); y < bottom; y += 1) {
      for (let x = Math.max(0, Math.floor(line.x)); x < right; x += 1) {
        const isOther = without.some(
          (box) =>
            x >= box.x - 1 && x <= box.x + box.width && y >= box.y - 1 && y <= box.y + box.height,
        );
        if (isOther) continue;
        count += 1;
        const at = (y * width + x) * 4;
        const far = Math.max(
          Math.abs((pixels[at] as number) - color[0]),
          Math.abs((pixels[at + 1] as number) - color[1]),
          Math.abs((pixels[at + 2] as number) - color[2]),
        );
        if (far <= INK_NEAR) inked += 1;
      }
    }
  }
  if (count < 60) return undefined;
  return inked / count >= INK_SHOWS;
}
