import { hasBackground, isClipped, isFiltered, isSet } from "./layers.ts";

/** What the body does to itself. All of it is in a picture of the page, but not on its canvases. */
export interface BodyEffects {
  readonly opacity: number;
  /** How it goes on what is below the page, as a canvas calls that. */
  readonly blend: GlobalCompositeOperation;
  /** Whether there is anything at all, which the background of the page then has no part in. */
  readonly any: boolean;
  /**
   * It is as large as the page and leaves a part of that free all the same, with its margins or
   * because of where it was put. A browser has the background of the page there as well.
   */
  readonly off: boolean;
  /** It has any containment. A browser then leaves its background to it, also if <html> has none. */
  readonly contained: boolean;
}

/** What <html> does to itself and to all of the page. A picture of the page has none of it. */
export interface RootEffects {
  /**
   * The background of the page is its own, and not that of the body: it has one, or it has any
   * containment, and then the page has none.
   */
  readonly background: boolean;
  readonly opacity: number;
  /** For a picture that has this many pixels to one of the page. */
  readonly filter: ((scale: number) => string) | undefined;
  /** Something that a picture cannot have. */
  readonly loses: boolean;
}

/**
 * With less than this left of it, nothing is one step of a color away from not being there. Code
 * that counts down to zero often ends a little over it.
 */
const FAINTEST = 1 / 510;

function opacityOf(style: CSSStyleDeclaration): number {
  // Code can take the body out of the page, and nothing has a style there.
  const opacity = Number(style.opacity || 1);
  return opacity < FAINTEST ? 0 : opacity;
}

/** Whether something is not where it would be anyway: what has keyframes can be there and do that. */
function isMoved({ transform, translate, rotate, scale }: CSSStyleDeclaration): boolean {
  return (
    (isSet(transform) && !new DOMMatrixReadOnly(transform).isIdentity) ||
    (isSet(translate) && /[1-9]/.test(translate)) ||
    (isSet(rotate) && Number.parseFloat(rotate.split(" ").at(-1) ?? "") !== 0) ||
    (isSet(scale) && scale.split(" ").some((part) => Number(part) !== 1))
  );
}

/** How a body lies along one side of the page: from its margins, where it was put, and its size. */
const along = (before: string, after: string, put: string, size: number, page: number) => {
  const px = (length: string) => Number.parseFloat(length) || 0;
  const [margin, other, start] = [px(before), px(after), px(before) + px(put)];
  return {
    covers: start <= 0 && start + size >= page,
    isAsLong: Math.max(margin, 0) + size + Math.max(other, 0) >= page,
  };
};

function isOff(body: HTMLElement, style: CSSStyleDeclaration): boolean {
  const { marginLeft, marginRight, marginTop, marginBottom } = style;
  const [left, top] = style.position === "static" ? ["", ""] : [style.left, style.top];
  const across = along(marginLeft, marginRight, left, body.offsetWidth, innerWidth);
  const down = along(marginTop, marginBottom, top, body.offsetHeight, innerHeight);
  return across.isAsLong && down.isAsLong && !(across.covers && down.covers);
}

/** Whether something has any containment, whatever it has that from. */
const isContained = ({ contain, contentVisibility, containerType }: CSSStyleDeclaration) =>
  isSet(contain) || isSet(contentVisibility, "visible") || containerType.includes("size");

export function bodyEffects(body: HTMLElement): BodyEffects {
  const style = getComputedStyle(body);
  const opacity = opacityOf(style);
  const { mixBlendMode } = style;
  const blended = isSet(mixBlendMode, "normal");
  // The only one that a canvas has another name for.
  const blend = mixBlendMode === "plus-lighter" ? "lighter" : mixBlendMode;
  return {
    opacity,
    blend: (blended ? blend : "source-over") as GlobalCompositeOperation,
    any:
      opacity < 1 ||
      blended ||
      isFiltered(style) ||
      isMoved(style) ||
      isClipped(style) ||
      isSet(style.maskImage),
    off: isOff(body, style),
    contained: isContained(style),
  };
}

export function rootEffects(root: Element): RootEffects {
  const style = getComputedStyle(root);
  const { filter } = style;
  // A filter that is somewhere in the page is nothing a canvas can find.
  const known = isFiltered(style) && !filter.includes("url(");
  return {
    background: hasBackground(style) || isContained(style),
    opacity: opacityOf(style),
    filter: known
      ? (scale) =>
          filter.replace(/(-?[\d.]+(?:e[-+]?\d+)?)px/g, (_, size) => `${Number(size) * scale}px`)
      : undefined,
    loses: filter.includes("url(") || isMoved(style) || isClipped(style) || isSet(style.maskImage),
  };
}
