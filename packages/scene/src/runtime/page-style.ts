/**
 * What the styles of a page could do to its elements. The browser takes a while for every value that
 * it is asked for, and a title can have hundreds of letters. Most properties are not in any style of
 * a page, so nobody has to ask any of its elements for them.
 */

export const isSet = (value: string, unset = "none") => value !== "" && value !== unset;

/** Things with a size of their own in a line of text. All else in there has no transform. */
const REPLACED =
  "img,svg,video,canvas,iframe,object,embed,input,textarea,select,button,progress,meter";

/** What an element can say that it is going to change, to be a stacking context from the start. */
const willChange = (...names: readonly string[]) => {
  const NAMES = new RegExp(`(?:^|[\\s,])(?:-webkit-)?(?:${names.join("|")})(?=,|$)`);
  return ({ willChange: said }: CSSStyleDeclaration) => NAMES.test(said);
};

type Test = (style: CSSStyleDeclaration) => boolean;

/** Whether a property has a value that makes a stacking context, by the names that styles list. */
const ANYWHERE: Readonly<Record<string, Test>> = {
  filter: (style) => isSet(style.filter),
  "backdrop-filter": (style) => isSet(style.backdropFilter),
  "clip-path": (style) => isSet(style.clipPath),
  "mask-image": (style) => isSet(style.maskImage),
  "-webkit-mask-box-image-source": (style) =>
    isSet(style.getPropertyValue("-webkit-mask-box-image-source")),
  "-webkit-box-reflect": (style) => isSet(style.getPropertyValue("-webkit-box-reflect")),
  "mix-blend-mode": (style) => isSet(style.mixBlendMode, "normal"),
  isolation: (style) => style.isolation === "isolate",
  "view-transition-name": (style) => isSet(style.getPropertyValue("view-transition-name")),
  "will-change": willChange("opacity", "filter", "backdrop-filter"),
};

/** The same for those that do nothing to a part of a line of text. */
const ON_BOXES: Readonly<Record<string, Test>> = {
  transform: (style) => isSet(style.transform),
  translate: (style) => isSet(style.translate),
  rotate: (style) => isSet(style.rotate),
  scale: (style) => isSet(style.scale),
  perspective: (style) => isSet(style.perspective),
  "transform-style": (style) => style.transformStyle === "preserve-3d",
  "offset-path": (style) => isSet(style.offsetPath),
  "offset-position": (style) => /\d/.test(style.getPropertyValue("offset-position")),
  contain: (style) => !isRow(style) && /paint|layout|strict|content/.test(style.contain),
  "content-visibility": (style) => !isRow(style) && isSet(style.contentVisibility, "visible"),
  "will-change": willChange(
    "transform(?:-style)?|translate|rotate|scale|perspective|offset-path|contain|clip-path",
    "mask(?:-image|-box-image)?|box-reflect|isolation|mix-blend-mode|position|view-transition-name",
  ),
};

/** Parts of a table that are only there for its cells. */
const isRow = ({ display }: CSSStyleDeclaration) =>
  /^table-(?:(?:row|header|footer|column)-group|row|column)$/.test(display);

const CONTEXTS = new Set([...Object.keys(ANYWHERE), ...Object.keys(ON_BOXES)]);

/** What else is worth to know about, see `PageStyle.has`. */
const OTHERS = ["opacity", "position", "z-index"] as const;

const WANTED = new Set<string>([...CONTEXTS, ...OTHERS]);

/** What an animation makes a stacking context for as long as it is there, whatever its value. */
const ANIMATED = new Set([
  "opacity",
  "transform",
  "translate",
  "rotate",
  "scale",
  "filter",
  "backdropFilter",
  "clipPath",
]);

/** What animations do to one element, or to a pseudo-element of it. */
interface Moving {
  /** A stacking context for good. */
  stays: boolean;
  /** Those that will end take their time for that. */
  lasts: boolean;
  /** What will not be there any more once they ended, by the names of styles. */
  readonly passing: Set<string>;
}

/** What an effect changes, and whether that is still so once it is over. */
interface Changing {
  readonly names: readonly string[];
  readonly stays: boolean;
  /** Whether it is over before people would miss what it hides. */
  readonly isShort: boolean;
  /** Those of them that only bring something to where the page has it, and that soon. */
  readonly moves: readonly string[];
}

/** As long as that may take, in milliseconds. */
const SOON = 1000;

const MOVING = new Set(["transform", "translate", "rotate", "scale"]);

/** Whether one of these leaves something where it is. */
function isStill(name: string, value: string | undefined): boolean {
  if (value === undefined || !isSet(value)) return true;
  if (name === "scale") return /^1(?: 1)*$/.test(value);
  // Nothing but zeros, whatever their units. As a scale, that would leave nothing of it.
  if (!/[1-9]|scale|matrix/.test(value)) return true;
  try {
    return name === "transform" && new DOMMatrixReadOnly(value).isIdentity;
  } catch {
    return false;
  }
}

const known = new WeakMap<AnimationEffect, Changing>();

const cssName = (name: string) => name.replaceAll(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

function changesOf(animation: Animation, effect: KeyframeEffect): Changing {
  const before = known.get(effect);
  if (before) return before;
  const frames = effect.getKeyframes();
  const names = [...new Set(frames.flatMap((frame) => Object.keys(frame)))].filter((name) =>
    ANIMATED.has(name),
  );
  const timing = effect.getComputedTiming();
  const { activeDuration, direction = "", endTime, fill = "", iterations } = timing;
  const last = frames.at(-1) as Readonly<Record<string, string>> | undefined;
  const stays =
    animation instanceof CSSTransition
      ? // A transition is only on the way to what the style says without it.
        names.some((name) => name !== "opacity" && isSet(last?.[name] ?? ""))
      : iterations === Number.POSITIVE_INFINITY || fill === "forwards" || fill === "both";
  const ends = [direction.includes("reverse") ? frames[0] : frames.at(-1)];
  // Without a fill it is back at its place in the end, wherever it went.
  if (!(animation instanceof CSSTransition) && !/forwards|both/.test(fill)) ends.push(frames[0]);
  const isQuick = iterations === 1 && Number(activeDuration) <= SOON;
  const moves = names.filter(
    (name) =>
      isQuick &&
      MOVING.has(name) &&
      ends.some((frame) => isStill(name, frame?.[name] as string | undefined)),
  );
  const found = { names, stays, isShort: Number(endTime) <= SOON, moves };
  known.set(effect, found);
  return found;
}

/** Each element that something is animated on. Asking them one by one takes far longer. */
function movingIn(found: readonly Animation[]) {
  const moving = new Map<Element, Map<string, Moving>>();
  for (const animation of found) {
    const effect = animation.effect as KeyframeEffect | null;
    if (!effect?.target) continue;
    const { names, stays, isShort } = changesOf(animation, effect);
    const parts = moving.get(effect.target) ?? new Map<string, Moving>();
    moving.set(effect.target, parts);
    const part = effect.pseudoElement ?? "";
    const its = parts.get(part) ?? { stays: false, lasts: false, passing: new Set() };
    parts.set(part, its);
    if (names.length === 0) continue;
    if (stays) {
      its.stays = true;
      continue;
    }
    for (const name of names) its.passing.add(cssName(name));
    if (!isShort || animation.playState !== "running" || animation.playbackRate !== 1) {
      its.lasts = true;
    }
  }
  return moving;
}

/**
 * What is animated on each element itself, and not on its `::before`. For the animations of one
 * element, the browser goes through those of the whole page: with a few hundred of them, to ask
 * that for each word takes longer than the picture.
 */
export function animationsBy(found: readonly Animation[]) {
  const those = new Map<Element, Animation[]>();
  for (const animation of found) {
    const { effect } = animation;
    if (!(effect instanceof KeyframeEffect) || !effect.target || effect.pseudoElement) continue;
    const its = those.get(effect.target) ?? [];
    its.push(animation);
    those.set(effect.target, its);
  }
  return those;
}

/** Whether one of the animations of an element has to do with how much of it shows. */
export const canFadeBy = (animations: readonly Animation[]) =>
  animations.some(
    (animation) =>
      animation.effect instanceof KeyframeEffect &&
      changesOf(animation, animation.effect).names.includes("opacity"),
  );

/**
 * What the animations of an element bring to its place in the page on this frame. Of one that waits
 * or stands still, people see where it is, and not where it will be. If they do not see it, it
 * `canWait` anywhere.
 */
export const movesBy = (animations: readonly Animation[], canWait = false): readonly string[] =>
  animations.flatMap((animation) => {
    const { effect, playbackRate, playState } = animation;
    if (!(effect instanceof KeyframeEffect) || playState !== "running" || playbackRate !== 1) {
      return [];
    }
    const { delay = 0, localTime } = effect.getComputedTiming();
    return canWait || Number(localTime) >= delay ? changesOf(animation, effect).moves : [];
  });

/** What all of the rules of a page have. */
interface Rules {
  /** Which of the properties that matter they set, or undefined if nobody knows. */
  readonly names: ReadonlySet<string> | undefined;
  /** What may have a `::before` or an `::after`, or undefined if everything may. */
  readonly pseudos: string | undefined;
}

const UNKNOWN: Rules = { names: undefined, pseudos: undefined };

/** A quotation has quotation marks from the browser. */
const QUOTE = "q";

const PSEUDO = /::?(?:before|after)\b/;

const isValid = (selector: string) => {
  try {
    document.documentElement.matches(selector);
    return true;
  } catch {
    return false;
  }
};

/** One more rule to look at costs about as much as what this saves on a few elements. */
const RULES = 100;

/** With more than this to match, as for the icons of a whole library, asking the element is faster. */
const MAX_PSEUDOS = 200;

/**
 * Looks at the rules again for every picture. Code can change any of them, and nothing says so. With
 * more rules than elements that takes longer than to ask the elements.
 */
function rulesOf(elements: number): Rules {
  const names = new Set<string>();
  const pseudos = new Set([QUOTE]);
  let left = RULES + elements;
  let isEverywhere = false;
  /** Gives up by throwing, as the browser does for rules from elsewhere. */
  const look = (rules: CSSRuleList, around: string) => {
    left -= rules.length;
    if (left < 0) throw new Error("Too many rules");
    for (const rule of rules as Iterable<CSSRule>) {
      const { style, selectorText, cssRules, styleSheet } = rule as CSSStyleRule & CSSImportRule;
      if (rule instanceof CSSFontFaceRule) continue;
      // `@import` comes with a sheet of its own.
      if (styleSheet) look(styleSheet.cssRules, "");
      const selector = selectorText?.replaceAll("&", `:is(${around || "*"})`) ?? around;
      if (style) {
        for (let index = 0; index < style.length; index += 1) {
          const name = style[index] as string;
          if (name === "all") throw new Error("Everything is in it");
          if (WANTED.has(name)) names.add(name);
          if (name !== "content") continue;
          // What `:scope` is, nobody can tell from outside.
          if (selector.includes(":scope")) isEverywhere = true;
          else if (PSEUDO.test(selector)) pseudos.add(selector);
        }
      }
      if (cssRules) look(cssRules, selector);
    }
  };
  try {
    for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets]) {
      look(sheet.cssRules, "");
    }
  } catch {
    return UNKNOWN;
  }
  if (isEverywhere || pseudos.size > MAX_PSEUDOS) return { names, pseudos: undefined };
  // What is left of `.card::after` is all that can have one, and of `::after` that is everything.
  const those = [...pseudos].flatMap((selector) =>
    selector
      .replaceAll(new RegExp(`(^|[\\s>+~,(])${PSEUDO.source}`, "g"), "$1*")
      .replaceAll(new RegExp(PSEUDO.source, "g"), ""),
  );
  const selector = those.join(",");
  return { names, pseudos: isValid(selector) ? selector : undefined };
}

/** Whether something on the page may be blended with what is behind it. */
export const mayBlend = () =>
  (rulesOf(document.getElementsByTagName("*").length).names?.has("mix-blend-mode") ?? true) ||
  document.querySelector("[style*=mix-blend-mode]") !== null;

/** Elements that the browser has styles for, or whose styles are not among those of the page. */
const hasOwnStyle = (element: Element) =>
  !(element instanceof HTMLElement) ||
  element.localName === "dialog" ||
  element.localName.includes("-") ||
  element.shadowRoot !== null ||
  element.hasAttribute("popover");

/**
 * Whether something is a stacking context, and if so for how long: for good, for a while, or only
 * until a short animation is over.
 */
export type Closing = "stays" | "lasts" | "passes" | undefined;

export interface PageStyle {
  /** Whether the style of an element may have anything for one of these. */
  readonly has: (element: Element, name: (typeof OTHERS)[number]) => boolean;
  /** Whether an element may have a `::before` or an `::after` to see. */
  readonly hasPseudos: (element: Element) => boolean;
  /** The same but for its position. An `opacity` is not for good: code may be fading it. */
  readonly closes: (element: Element, style: CSSStyleDeclaration, pseudo?: string) => Closing;
}

/** For one picture: this knows nothing of what changes on the page. */
export function readPageStyle(animations: readonly Animation[]): PageStyle {
  const { names, pseudos } = rulesOf(document.getElementsByTagName("*").length);
  const moving = movingIn(animations);
  /** What to ask an element for, or undefined for everything. */
  const namesFor = (element: Element): ReadonlySet<string> | undefined => {
    const { parentElement: parent } = element;
    if (!names || moving.has(element) || hasOwnStyle(element)) return undefined;
    // What is slotted has styles from in there as well.
    if (parent?.shadowRoot) return undefined;
    const { style } = element as HTMLElement;
    if (style.length === 0) return names;
    const its = new Set(names);
    for (let index = 0; index < style.length; index += 1) {
      const name = style[index] as string;
      if (name === "all") return undefined;
      if (WANTED.has(name)) its.add(name);
    }
    return its;
  };
  let last: { element: Element; names: ReadonlySet<string> | undefined } | undefined;
  const lookUp = (element: Element) => {
    if (last?.element !== element) last = { element, names: namesFor(element) };
    return last.names;
  };
  return {
    has: (element, name) => lookUp(element)?.has(name) ?? true,
    hasPseudos: (element) =>
      pseudos === undefined ||
      hasOwnStyle(element) ||
      element.parentElement?.shadowRoot != null ||
      element.matches(pseudos),
    closes: (element, style, pseudo = "") => {
      const its = moving.get(element)?.get(pseudo);
      if (its?.stays) return "stays";
      const wanted = pseudo === "" ? lookUp(element) : undefined;
      if (wanted?.size === 0) return undefined;
      const isInLine =
        /^(?:inline|ruby)$/.test(style.display) && (pseudo !== "" || !element.matches(REPLACED));
      for (const name of wanted ?? CONTEXTS) {
        if (!ANYWHERE[name]?.(style) && (isInLine || !ON_BOXES[name]?.(style))) continue;
        if (!its?.passing.has(name)) return "stays";
      }
      const isFaint = (wanted?.has("opacity") ?? true) && Number(style.opacity) < 1;
      if (its?.lasts || (isFaint && !its?.passing.has("opacity"))) return "lasts";
      return (its?.passing.size ?? 0) > 0 ? "passes" : undefined;
    },
  };
}
