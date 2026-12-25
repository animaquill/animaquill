import {
  BOX_LIMIT,
  TEXT_LIMITS,
  type SceneBox,
  type SceneRect,
  type SceneText,
} from "../protocol.ts";
import { canvasesInFront } from "./layers.ts";

/**
 * What a scene shows on the frame it is on, for AI to read what is on the picture and what is wrong
 * with it: each block of text with the box of its words in CSS pixels of the page, which is the clip
 * box (`viewOf`), how large its letters are drawn, in which color, and what of it something cuts
 * off. A block is what a person reads as one: words in an `<em>`, and letters that each have a
 * `<span>` to come in one by one, belong to the block they are in. What is hidden, transparent or
 * out of the page is left out. Only the first few, so that a page full of text costs little; how
 * many more there were is said.
 */

const SKIPPED = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "HEAD", "TITLE", "DEFS"]);
/** A page with more pieces of text than this is measured as far as that. */
const MOST_NODES = 1500;
/** Less than this of its opacity left, nothing of a text shows. */
const NOTHING_SHOWS = 0.02;
/** Letters less opaque than this next to ones that are opaque are still on their way in or out. */
const ON_ITS_WAY = 0.95;
/** Of the box of a line, which has room above and below its letters: about where the letters are. */
const INK = 0.8;
/** Turned by more than this many degrees, the box around a text says little about where it is. */
const TURNED = 3;

/** What an element and everything it is in do to what shows in it. */
interface Around {
  readonly opacity: number;
  /** What a transform of it comes to, without where it moves things. */
  readonly matrix: DOMMatrix;
  /** Something cuts a shape out of it, as a wipe does. */
  readonly masked: boolean;
  /** Decoration, as the page says itself. */
  readonly aside: boolean;
}

const round = (value: number) => Math.round(value * 10) / 10;

function linearOf(style: CSSStyleDeclaration): DOMMatrix {
  let matrix = new DOMMatrix();
  // In the order the browser applies them: `rotate`, `scale`, then `transform`.
  if (style.rotate && style.rotate !== "none") {
    const turn = /^(-?[\d.]+)deg$/.exec(style.rotate);
    // Around another axis than the one that points at the viewer: nothing simple comes of it.
    matrix = turn ? matrix.rotate(Number(turn[1])) : matrix.rotate(45);
  }
  if (style.scale && style.scale !== "none") {
    const [x = 1, y = x] = style.scale.split(" ").map(Number);
    matrix = matrix.scale(x, y);
  }
  if (style.transform && style.transform !== "none")
    matrix = matrix.multiply(new DOMMatrix(style.transform));
  const zoom = Number(style.zoom);
  if (zoom > 0 && zoom !== 1) matrix = matrix.scale(zoom, zoom);
  return new DOMMatrix([matrix.a, matrix.b, matrix.c, matrix.d, 0, 0]);
}

/** What shows in an element, from it up to the page, each worked out once. */
class Surroundings {
  readonly #known = new Map<Element, Around>();

  of(element: Element): Around {
    const known = this.#known.get(element);
    if (known) return known;
    const parent = element.parentElement;
    const outer: Around = parent
      ? this.of(parent)
      : { opacity: 1, matrix: new DOMMatrix(), masked: false, aside: false };
    const style = getComputedStyle(element);
    const inSvg = element instanceof SVGGraphicsElement && element.ownerSVGElement;
    const around: Around = {
      opacity: outer.opacity * Number(style.opacity),
      // Inside an <svg> its own coordinates say it all, see `scaleOf`.
      matrix: inSvg ? outer.matrix : outer.matrix.multiply(linearOf(style)),
      masked:
        outer.masked ||
        (style.clipPath !== "none" && style.clipPath !== "") ||
        (style.maskImage !== "none" && style.maskImage !== ""),
      aside: outer.aside || element.getAttribute("aria-hidden") === "true",
    };
    this.#known.set(element, around);
    return around;
  }
}

/** Whether nothing of an element shows, as far as its style says. */
function isHidden(element: Element): boolean {
  const style = getComputedStyle(element);
  return style.visibility === "hidden" || style.display === "none" || Number(style.opacity) === 0;
}

/** The element whose words a person reads as one with those of `element`. */
function blockOf(element: Element, root: Element): Element {
  // What aq/kit took apart to move it says so, also where each line is a block then.
  const whole = element.closest("[data-k-text]");
  if (whole && root.contains(whole)) return whole;
  for (let at: Element | null = element; at && at !== root; at = at.parentElement) {
    if (at instanceof SVGElement) {
      if (at.tagName === "text") return at;
      continue;
    }
    const { display } = getComputedStyle(at);
    if (!/^(inline|contents|ruby|none)/.test(display)) return at;
  }
  return root;
}

/** The first word of an element for whoever looks for it in the code: its id, or a class, or its tag. */
export function nameOf(element: Element): string {
  if (element.id) return `#${element.id}`;
  const [first] = element.classList;
  return first ? `.${first}` : element.tagName.toLowerCase();
}

/** How much larger letters are drawn than their font size says, and how far they are turned. */
function scaleOf(
  element: Element,
  around: Around,
): { readonly scale: number; readonly turn: number } {
  let matrix = around.matrix;
  if (element instanceof SVGGraphicsElement) {
    const own = element.getCTM();
    if (own) matrix = matrix.multiply(new DOMMatrix([own.a, own.b, own.c, own.d, 0, 0]));
  }
  const { a, b, c, d } = matrix;
  return { scale: Math.hypot(c, d), turn: Math.abs((Math.atan2(b, a) * 180) / Math.PI) };
}

const PAINTER = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });

/** A color of CSS, whatever way it is written, as red, green and blue to 255 and alpha to 1. */
function colorOf(value: string): SceneText["color"] {
  const plain = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(value);
  if (plain) {
    const [, red, green, blue, alpha = "1"] = plain;
    return [Number(red), Number(green), Number(blue), Number(alpha)];
  }
  if (!PAINTER) return undefined;
  PAINTER.clearRect(0, 0, 1, 1);
  PAINTER.fillStyle = value;
  PAINTER.fillRect(0, 0, 1, 1);
  const [red = 0, green = 0, blue = 0, alpha = 0] = PAINTER.getImageData(0, 0, 1, 1).data;
  return [red, green, blue, Math.round((alpha / 255) * 100) / 100];
}

const GENERIC =
  /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|math|emoji|fangsong|ui-[a-z-]+|-webkit-.*|-apple-system|blinkmacsystemfont|inherit|initial)$/i;
const fonts = new Map<string, boolean>();

/** Whether this browser has a font, from the page or from the computer. */
function hasFont(family: string): boolean {
  for (const face of document.fonts)
    if (face.family.replaceAll(/["']/g, "").toLowerCase() === family.toLowerCase()) return true;
  const known = fonts.get(family);
  if (known !== undefined) return known;
  let has = true;
  if (PAINTER) {
    const sample = "Hamburgefonstiv 0123 汉字永";
    has = ["monospace", "serif"].some((fallback) => {
      PAINTER.font = `72px ${fallback}`;
      const without = PAINTER.measureText(sample).width;
      PAINTER.font = `72px ${JSON.stringify(family)}, ${fallback}`;
      return PAINTER.measureText(sample).width !== without;
    });
  }
  fonts.set(family, has);
  return has;
}

/** The fonts a text asks for by name, where not one of them is there: it shows in some other font. */
function missingFonts(families: string): readonly string[] | undefined {
  const named = families
    .split(",")
    .map((name) => name.trim().replaceAll(/^["']|["']$/g, ""))
    .filter((name) => name !== "" && !GENERIC.test(name));
  if (named.length === 0 || named.some(hasFont)) return undefined;
  return named.slice(0, 4).map((name) => name.slice(0, 60));
}

/** What of a line shows. */
interface Shown {
  /** How much of it does not, as a share of it. */
  readonly share: number;
  /** The element that cuts it off, where that is not the page. */
  readonly by?: Element;
  /** What the elements it is in leave of it, wherever the page ends. */
  readonly rest: DOMRect;
}

/**
 * How much of a line does not show because something it is in is smaller than what it holds, or
 * the page ends there, and what that is.
 */
function cutOf(line: DOMRect, block: Element): Shown {
  let left = line.left;
  let top = line.top;
  let { right, bottom } = line;
  let by: Element | undefined;
  const area = line.width * line.height;
  if (area <= 0) return { share: 0, rest: line };
  const shareLeft = () => (Math.max(0, right - left) * Math.max(0, bottom - top)) / area;
  const clip = (
    box: { left: number; top: number; right: number; bottom: number },
    element?: Element,
  ) => {
    const before = shareLeft();
    left = Math.max(left, box.left);
    top = Math.max(top, box.top);
    right = Math.min(right, box.right);
    bottom = Math.min(bottom, box.bottom);
    if (shareLeft() < before - 0.02) by = element;
  };
  const root = document.body;
  /** What is placed from an element further out does not get cut by those in between. */
  let { position } = getComputedStyle(block);
  for (let at: Element | null = block; at && at !== root; at = at.parentElement) {
    const style = getComputedStyle(at);
    const holds = style.position !== "static" || style.transform !== "none";
    if (at !== block) {
      if (position === "fixed" && style.transform === "none") continue;
      if (position === "absolute" && !holds) continue;
      ({ position } = style);
    }
    const cuts =
      at instanceof SVGSVGElement
        ? style.overflow !== "visible"
        : style.overflowX !== "visible" || style.overflowY !== "visible";
    if (cuts && !style.display.startsWith("inline")) clip(at.getBoundingClientRect(), at);
  }
  const rest = new DOMRect(left, top, Math.max(0, right - left), Math.max(0, bottom - top));
  clip({ left: 0, top: 0, right: innerWidth, bottom: innerHeight });
  return { share: 1 - shareLeft(), rest, ...(by !== undefined && { by }) };
}

/** What an animation changes that has to do with where an element is, or how much of it shows. */
const PLACES =
  /^(width|height|(min|max)?(Width|Height|InlineSize|BlockSize)|inlineSize|blockSize|left|right|top|bottom|inset.*|margin.*|padding.*|transform|translate|scale|rotate|offset.*|clip.*|flex.*|gridTemplate.*)$/;

/** Whether an animation of the page moves or resizes something from `from` up to `to`. */
function isAnimated(from: Element, to: Element, onlyUnfinished: boolean): boolean {
  for (let at: Element | null = from; at; at = at.parentElement) {
    for (const animation of at.getAnimations()) {
      const { effect } = animation;
      if (!(effect instanceof KeyframeEffect)) continue;
      const now = Number(animation.currentTime ?? 0);
      if (onlyUnfinished && now >= Number(effect.getComputedTiming().endTime)) continue;
      if (effect.getKeyframes().some((frame) => Object.keys(frame).some((key) => PLACES.test(key))))
        return true;
    }
    if (at === to) break;
  }
  return false;
}

/** How far the transforms of an element and all it is in move it, without what else they do. */
function movedBy(block: Element): { readonly x: number; readonly y: number } {
  let x = 0;
  let y = 0;
  for (let at: Element | null = block; at; at = at.parentElement) {
    const { transform, translate } = getComputedStyle(at);
    if (transform && transform !== "none") {
      const { e, f } = new DOMMatrix(transform);
      x += e;
      y += f;
    }
    if (!translate || translate === "none") continue;
    const box = at.getBoundingClientRect();
    const [across = "0", down = "0"] = translate.split(" ");
    const of = (value: string, size: number) =>
      (Number.parseFloat(value) || 0) * (value.endsWith("%") ? size / 100 : 1);
    x += of(across, box.width);
    y += of(down, box.height);
  }
  return { x, y };
}

/** Text this far out is there for whoever reads the page aloud, not a mistake. */
const FAR_AWAY = 3000;

/**
 * Whether a text is laid out outside of the page and stays there. What a transform or an animation
 * holds outside waits there to come in, which is how most things come in.
 */
function isOutside(lines: readonly DOMRect[], block: Element): boolean {
  if (block instanceof SVGElement) return false;
  const past = (x: number, y: number) =>
    lines.every((line) => {
      const by = Math.max(
        line.left - x - innerWidth,
        x - line.right,
        line.top - y - innerHeight,
        y - line.bottom,
      );
      return by >= 0 && by < FAR_AWAY;
    });
  if (lines.length === 0 || !past(0, 0)) return false;
  const moved = movedBy(block);
  return past(moved.x, moved.y) && !isAnimated(block, document.documentElement, false);
}

/** Whether one of these canvases is where the middle of a line is. */
function isUnderCanvas(line: DOMRect, canvases: readonly DOMRect[]): boolean {
  const y = (line.top + line.bottom) / 2;
  return [0.25, 0.5, 0.75].every((share) => {
    const x = line.left + line.width * share;
    return canvases.some(
      (box) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom,
    );
  });
}

/** Whether something with a surface of its own lies over the middle of a line. */
function isCovered(line: DOMRect, block: Element): boolean {
  if (typeof document.elementFromPoint !== "function") return false;
  const y = (line.top + line.bottom) / 2;
  return [0.25, 0.5, 0.75].every((share) => {
    const hit = document.elementFromPoint(line.left + line.width * share, y);
    if (!hit || hit === block || block.contains(hit) || hit.contains(block)) return false;
    for (let at: Element | null = hit; at && !at.contains(block); at = at.parentElement) {
      if (/^(IMG|VIDEO|CANVAS)$/.test(at.tagName)) return true;
      if (at instanceof SVGElement) continue;
      const { backgroundColor, backgroundImage } = getComputedStyle(at);
      if (backgroundImage !== "none" || (colorOf(backgroundColor)?.[3] ?? 0) > 0.5) return true;
    }
    return false;
  });
}

/** The pieces of text of one block, while they get collected. */
interface Block {
  readonly element: Element;
  words: string;
  readonly boxes: DOMRect[];
  /** What the least and the most opaque of its letters are at. */
  faintest: number;
  opacity: number;
  masked: boolean;
}

/** Boxes of pieces of text next to each other as lines, each as high as its letters are. */
function linesOf(boxes: readonly DOMRect[]): DOMRect[] {
  const lines: { left: number; top: number; right: number; bottom: number }[] = [];
  for (const box of boxes) {
    if (box.width <= 0 || box.height <= 0) continue;
    const last = lines.at(-1);
    const height = box.height;
    const isNext =
      last &&
      Math.abs((last.top + last.bottom) / 2 - (box.top + box.bottom) / 2) < height * 0.35 &&
      box.left <= last.right + height &&
      box.right >= last.left - height;
    if (isNext) {
      last.left = Math.min(last.left, box.left);
      last.right = Math.max(last.right, box.right);
      last.top = Math.min(last.top, box.top);
      last.bottom = Math.max(last.bottom, box.bottom);
    } else lines.push({ left: box.left, top: box.top, right: box.right, bottom: box.bottom });
  }
  return lines.map(
    ({ left, top, right, bottom }) => new DOMRect(left, top, right - left, bottom - top),
  );
}

const rectOf = ({ x, y, width, height }: DOMRect): SceneRect => ({
  x: round(x),
  y: round(y),
  width: round(width),
  height: round(height),
});

/** With canvases of the page, which ones the scene hid is something that their style may not say. */
export function measureTexts(
  isHiddenCanvas: (canvas: Element) => boolean = () => false,
  root: Element | null = document.body,
): {
  readonly texts: SceneText[];
  readonly more: boolean;
} {
  const texts: SceneText[] = [];
  if (!root) return { texts, more: false };
  const around = new Surroundings();
  const blocks = new Map<Element, Block>();
  /** Blocks with letters that do not show, as before they come in. */
  const incomplete = new Set<Element>();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => {
      if (!(node instanceof Element)) return NodeFilter.FILTER_ACCEPT;
      if (SKIPPED.has(node.tagName.toUpperCase())) return NodeFilter.FILTER_REJECT;
      if (!isHidden(node)) return NodeFilter.FILTER_ACCEPT;
      const { parentElement } = node;
      const isPart =
        getComputedStyle(node).display.startsWith("inline") && node.textContent?.trim();
      if (isPart && parentElement) incomplete.add(blockOf(parentElement, root));
      return NodeFilter.FILTER_REJECT;
    },
  });
  const range = document.createRange();
  let more = false;
  let nodes = 0;
  const parts = new Map<Element, Element>();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (node.nodeType !== Node.TEXT_NODE || !parent || !node.textContent) continue;
    let element = parts.get(parent);
    if (!element) {
      element = blockOf(parent, root);
      parts.set(parent, element);
    }
    let block = blocks.get(element);
    if (!node.textContent.trim()) {
      if (block) block.words += " ";
      continue;
    }
    nodes += 1;
    if (nodes > MOST_NODES || (!block && blocks.size >= TEXT_LIMITS.count)) {
      more = true;
      break;
    }
    range.selectNodeContents(node);
    const boxes = [...range.getClientRects()];
    if (boxes.length === 0) continue;
    const { opacity, masked } = around.of(parent);
    if (!block) {
      block = { element, words: "", boxes: [], faintest: 1, opacity: 0, masked: false };
      blocks.set(element, block);
    }
    block.faintest = Math.min(block.faintest, opacity);
    block.opacity = Math.max(block.opacity, opacity);
    block.masked ||= masked;
    // Letters nobody sees yet are no words on the picture.
    if (opacity < NOTHING_SHOWS) continue;
    block.words += node.textContent;
    block.boxes.push(...boxes);
  }
  const visible = [...root.querySelectorAll("canvas")].filter(
    (canvas) =>
      canvas.width > 0 &&
      canvas.height > 0 &&
      around.of(canvas).opacity > 0.5 &&
      !isHiddenCanvas(canvas),
  );
  const canvases = canvasesInFront(document.body, visible).map((one) =>
    one.getBoundingClientRect(),
  );
  for (const { element, words, boxes, faintest, opacity, masked } of blocks.values()) {
    const text = words.replaceAll(/\s+/g, " ").trim();
    if (!text || boxes.length === 0) continue;
    const left = Math.min(...boxes.map((box) => box.left));
    const top = Math.min(...boxes.map((box) => box.top));
    const width = Math.max(...boxes.map((box) => box.right)) - left;
    const height = Math.max(...boxes.map((box) => box.bottom)) - top;
    const outer = around.of(element);
    const style = getComputedStyle(element);
    const { scale, turn } = scaleOf(element, outer);
    const size = Number.parseFloat(style.fontSize) * scale;
    const letters = linesOf(boxes).map((line) => {
      const high = Math.min(line.height, size > 0 ? size * INK : line.height);
      return new DOMRect(line.x, line.y + (line.height - high) / 2, line.width, high);
    });
    const shortened = style.textOverflow === "ellipsis" || style.webkitLineClamp !== "none";
    const shown = letters.map((line) => cutOf(line, element));
    // Of a line only what its box leaves of it is anywhere, and one it leaves nothing of is not
    // there, as those a counter rolls past.
    const lines = shown.flatMap(({ rest }, index) => {
      const { width: wide, height: high } = letters[index] as DOMRect;
      return rest.width * rest.height > wide * high * 0.02 ? [rest] : [];
    });
    if (lines.length === 0) continue;
    let cut = 0;
    let by: Element | undefined;
    if (!shortened) {
      for (const found of shown) {
        if (found.share <= cut || found.share > 0.98) continue;
        cut = found.share;
        ({ by } = found);
      }
    }
    // A box that opens up over its text, in steps as well, cuts it off only for now.
    const opening = cut > 0.02 && by !== undefined && isAnimated(element, by, true);
    const partly = faintest < ON_ITS_WAY * opacity || incomplete.has(element);
    const paint = element instanceof SVGElement ? style.fill : style.webkitTextFillColor;
    const color = colorOf(paint || style.color);
    const missing = missingFonts(style.fontFamily);
    const covered = isCovered(lines[0] as DOMRect, element);
    texts.push({
      text: text.slice(0, TEXT_LIMITS.characters),
      x: round(left),
      y: round(top),
      width: round(width),
      height: round(height),
      name: nameOf(element).slice(0, 60),
      size: round(size),
      opacity: Math.round(opacity * 100) / 100,
      lines: lines.slice(0, TEXT_LIMITS.lines).map(rectOf),
      ...(color && { color }),
      ...(cut > 0.02 && {
        cut: { share: Math.round(cut * 100) / 100, ...(by && { by: nameOf(by).slice(0, 60) }) },
      }),
      ...((partly || opening || masked || outer.masked || outer.aside || turn > TURNED) && {
        loose: true,
      }),
      ...(covered && { covered: true }),
      ...(!covered && isUnderCanvas(lines[0] as DOMRect, canvases) && { underCanvas: true }),
      ...(isOutside(lines, element) && { outside: true }),
      ...(missing && { fonts: missing }),
    });
  }
  return { texts, more };
}

/** Elements that only hold others say nothing of their own about what moves. */
const SMALLEST = 2;

/**
 * Where the elements of the page are on the frame it is on, for AI to read how they move: each with
 * the one it is in, so that what a whole group does is said once. Letters of a text on their own
 * are left out, they are many.
 */
export function measureBoxes(root: Element | null = document.body): readonly SceneBox[] {
  const boxes: SceneBox[] = [];
  if (!root) return boxes;
  const around = new Surroundings();
  const places = new Map<Element, number>();
  const names = new Map<string, number>();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, {
    acceptNode: (node) =>
      SKIPPED.has((node as Element).tagName.toUpperCase()) ||
      getComputedStyle(node as Element).display === "none"
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
  });
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (boxes.length >= BOX_LIMIT) break;
    const element = node as Element;
    const { display } = getComputedStyle(element);
    const isLetter =
      !element.id && !(element instanceof SVGElement) && display.startsWith("inline");
    if (isLetter && !element.querySelector("svg,img,video,canvas")) continue;
    const plain = nameOf(element).slice(0, 60);
    const count = (names.get(plain) ?? 0) + 1;
    names.set(plain, count);
    const box = element.getBoundingClientRect();
    let parent = element.parentElement;
    while (parent && !places.has(parent)) parent = parent.parentElement;
    const within = parent ? places.get(parent) : undefined;
    places.set(element, boxes.length);
    boxes.push({
      ...rectOf(box),
      name: count === 1 ? plain : `${plain}:${count}`,
      opacity: Math.round(around.of(element).opacity * 100) / 100,
      ...(within !== undefined && { within }),
      ...(box.width < SMALLEST && box.height < SMALLEST && { empty: true }),
    });
  }
  return boxes;
}
