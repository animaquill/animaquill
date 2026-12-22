import { svgStartIn } from "./picture-format.ts";

/** What an SVG file is as a picture. */
export interface SvgFacts {
  /** Whole pixels. */
  readonly width: number;
  readonly height: number;
  /**
   * The drawing as it gets drawn: with its size, and standing still. A picture has no clock that
   * the timeline could set, so what moves in it by itself would show another moment each time.
   */
  readonly markup: string;
  /** Whether something in it would move. */
  readonly moves: boolean;
  /** Whether it shows other files, which an image cannot load. They are left out of the markup. */
  readonly outside: boolean;
  /**
   * The fonts its text asks for: for each choice, the names in the order it wants them. Without those
   * that come with the file, and general ones such as `sans-serif`.
   */
  readonly fonts: readonly (readonly string[])[];
}

const PIXELS: Readonly<Record<string, number>> = {
  "": 1,
  px: 1,
  pt: 96 / 72,
  pc: 16,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  q: 96 / 101.6,
  em: 16,
  rem: 16,
  ex: 8,
};

/** A length in pixels. Undefined for a share of something, which a file alone has nothing of. */
export function svgLength(text: string | null | undefined): number | undefined {
  const found = /^\s*\+?(\d*\.?\d+(?:e[+-]?\d+)?)\s*([a-z]*)\s*$/i.exec(text ?? "");
  const unit = found && PIXELS[(found[2] ?? "").toLowerCase()];
  const pixels = Number(found?.[1]) * (unit || Number.NaN);
  return Number.isFinite(pixels) && pixels > 0 ? pixels : undefined;
}

/** The size browsers give what says nothing of its own. */
const DEFAULT = { width: 300, height: 150 };
/** Below this, whole pixels would change the shape of a drawing that only says its proportions. */
const SMALLEST = 10;
const LARGEST = 100_000;

/** How large a drawing is, from what its first element says. */
export function svgSize(says: {
  readonly width?: string | null;
  readonly height?: string | null;
  readonly viewBox?: string | null;
}): { readonly width: number; readonly height: number } {
  const box = (says.viewBox ?? "")
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  const [, , across = 0, down = 0] = box;
  const hasBox = box.length === 4 && box.every(Number.isFinite) && across > 0 && down > 0;
  let width = svgLength(says.width);
  let height = svgLength(says.height);
  if (hasBox && width === undefined && height === undefined) {
    const least = Math.min(across, down);
    const scale = least < SMALLEST ? 10 ** Math.ceil(Math.log10(SMALLEST / least)) : 1;
    width = across * scale;
    height = down * scale;
  } else if (hasBox) {
    width ??= ((height as number) * across) / down;
    height ??= (width * down) / across;
  }
  const whole = (value: number) => Math.min(Math.max(Math.round(value), 1), LARGEST);
  return { width: whole(width ?? DEFAULT.width), height: whole(height ?? DEFAULT.height) };
}

const GENERAL =
  /^(?:serif|sans-serif|monospace|cursive|fantasy|system-ui|math|emoji|fangsong|ui-[\w-]+|-apple-system|BlinkMacSystemFont|inherit|initial|unset|revert|revert-layer|var\(.*)$/i;

/** The names in a list of fonts, without general ones. */
export const fontNames = (list: string): readonly string[] =>
  list
    .replace(/!important/i, "")
    .split(",")
    .map((name) => name.trim().replace(/^(["'])(.*)\1$/, "$2"))
    .filter((name) => name !== "" && !GENERAL.test(name));

const FONT_FACE = /@font-face\s*\{[^}]*\}/gi;
const FAMILY = /(?:^|[\s;{])font-family\s*:\s*([^;}]+)/gi;
/** The names come last in it, right after the size. */
const SHORTHAND =
  /(?:^|[\s;{])font\s*:[^;}]*?[\d.](?:px|pt|em|rem|ex|%|mm|cm|in|pc)(?:\s*\/\s*[\w.%]+)?\s+([^;}]+)/gi;

/** The lists of fonts that CSS asks for, and the names of those that come with it. */
export function fontsInCss(css: string): {
  readonly lists: readonly string[];
  readonly own: readonly string[];
} {
  const plain = css.replaceAll(/\/\*[\s\S]*?\*\//g, " ");
  const listsIn = (text: string, pattern: RegExp) =>
    [...text.matchAll(pattern)].map((found) => found[1] as string);
  const rules = plain.replaceAll(FONT_FACE, " ");
  return {
    lists: [...listsIn(rules, FAMILY), ...listsIn(rules, SHORTHAND)],
    own: (plain.match(FONT_FACE) ?? [])
      .flatMap((face) => listsIn(face, FAMILY))
      .flatMap((list) => fontNames(list)),
  };
}

/** The text of an XML file in the encoding that it says it has. */
export function xmlText(bytes: Uint8Array): string {
  const mark = bytes[0] === 0xff ? "utf-16le" : bytes[0] === 0xfe ? "utf-16be" : undefined;
  const start = String.fromCharCode(...bytes.subarray(0, 200));
  const said = /^(?:\xEF\xBB\xBF)?\s*<\?xml[^>]*?\sencoding\s*=\s*["']([\w.:-]+)["']/.exec(
    start,
  )?.[1];
  // One that says UTF-16 without the mark of it can be read as text this far, so it is not.
  const encoding = mark ?? (said && !/^utf-?16/i.test(said) ? said : "utf-8");
  try {
    return new TextDecoder(encoding).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

/** What an inline style says of the size. Read as text: a page can keep styles from working. */
const styled = (style: string, property: "width" | "height"): string | undefined =>
  new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;!]+)`, "i").exec(style)?.[1];

const SVG = "http://www.w3.org/2000/svg";
/** What moves in a drawing without CSS. */
const MOVERS = "animate, animateTransform, animateMotion, animateColor, set";
const PICTURES = "image, feImage, use, img";
const XLINK = "http://www.w3.org/1999/xlink";
const STILL = "*{animation:none!important;transition:none!important}";

const OPENING = /<svg(?=[\s/>])(?:[^>"']|"[^"]*"|'[^']*')*>/y;

/**
 * An SVG with the namespaces that one copied out of a web page does without: HTML knows them, and
 * a file has to name them.
 */
export function withNamespaces(text: string): string {
  const start = svgStartIn(text);
  if (start === undefined) return text;
  OPENING.lastIndex = start;
  const opening = OPENING.exec(text)?.[0];
  if (opening === undefined) return text;
  const names = opening.replaceAll(/"[^"]*"|'[^']*'/g, '""');
  const missing = [
    ...(/\sxmlns\s*=/.test(names) ? [] : [` xmlns="${SVG}"`]),
    ...(!text.includes("xlink:") || /\sxmlns:xlink\s*=/.test(names)
      ? []
      : [` xmlns:xlink="${XLINK}"`]),
  ];
  const at = start + "<svg".length;
  return text.slice(0, at) + missing.join("") + text.slice(at);
}

/** Reads an SVG file. Undefined when it is broken, which browsers do not draw either. */
export function readSvg(bytes: Uint8Array): SvgFacts | undefined {
  const drawing = new DOMParser().parseFromString(withNamespaces(xmlText(bytes)), "image/svg+xml");
  const root = drawing.documentElement as unknown as SVGSVGElement;
  if (root.localName !== "svg" || root.namespaceURI !== SVG) return undefined;
  if (drawing.querySelector("parsererror")) return undefined;

  const style = root.getAttribute("style") ?? "";
  const { width, height } = svgSize({
    width: styled(style, "width") ?? root.getAttribute("width"),
    height: styled(style, "height") ?? root.getAttribute("height"),
    viewBox: root.getAttribute("viewBox"),
  });
  const css = [...root.querySelectorAll("style")].map((sheet) => sheet.textContent).join("\n");

  const fonts: (readonly string[])[] = [];
  const hasText = [...root.querySelectorAll("text, foreignObject")].some(
    (text) => text.textContent.trim() !== "",
  );
  if (hasText) {
    const { lists, own } = fontsInCss(css);
    const asked = new Set(lists);
    for (const element of [root, ...root.querySelectorAll("[font-family], [style]")]) {
      const attribute = element.getAttribute("font-family");
      if (attribute !== null) asked.add(attribute);
      for (const list of fontsInCss(element.getAttribute("style") ?? "").lists) asked.add(list);
    }
    const comes = new Set(own.map((name) => name.toLowerCase()));
    const seen = new Set<string>();
    for (const list of asked) {
      const names = fontNames(list);
      const key = names.join("\n").toLowerCase();
      if (names.length === 0 || seen.has(key)) continue;
      seen.add(key);
      if (!names.some((name) => comes.has(name.toLowerCase()))) fonts.push(names);
    }
  }

  const movers = root.querySelectorAll(MOVERS);
  const moves = movers.length > 0 || /@keyframes\b/i.test(css);
  for (const mover of movers) mover.remove();
  for (const script of root.querySelectorAll("script")) script.remove();
  // Browsers would draw the sign of a broken image in their place.
  const others = [...root.querySelectorAll(PICTURES)].filter((shown) => {
    const from =
      shown.getAttribute("href") ??
      shown.getAttributeNS(XLINK, "href") ??
      shown.getAttribute("src");
    return from !== null && !/^\s*(?:#|data:|$)/i.test(from);
  });
  for (const other of others) other.remove();
  if (moves) {
    const still = drawing.createElementNS(SVG, "style");
    still.textContent = STILL;
    root.append(still);
  }
  root.setAttribute("width", String(width));
  root.setAttribute("height", String(height));
  if (styled(style, "width") !== undefined || styled(style, "height") !== undefined)
    root.setAttribute("style", `${style};width:${width}px;height:${height}px`);
  return {
    width,
    height,
    markup: new XMLSerializer().serializeToString(root),
    moves,
    outside: others.length > 0,
    fonts,
  };
}
