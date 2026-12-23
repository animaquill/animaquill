import type { FitTextOptions, SplitText, Target } from "aq/kit";
import { complain } from "./complain.ts";
import { atRest, overflowOf } from "./layout.ts";
import { isRunning } from "./numbers.ts";
import { addPart, isUpright, noteMeasured, onBuilt, unit } from "./runtime.ts";
import { someElements } from "./targets.ts";
import { linesFor } from "./lines.ts";
import { charactersOf, isSpace, piecesOf } from "./words.ts";

/** Classes whose text breaks between words without being asked. */
const RUNNING = ".k-display, .k-title, .k-body, .k-caption, .k-eyebrow";
/** Holds what the text of an element was before it was taken apart, for whoever reads the page. */
const WHOLE = "data-k-text";

/** The texts in an element that show, in order, and together those that nothing stands between. */
function textsIn(element: Element): Text[][] {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const runs: Text[][] = [];
  while (walker.nextNode()) {
    const text = walker.currentNode as Text;
    const last = runs.at(-1);
    if (last && last.at(-1) === text.previousSibling) last.push(text);
    else runs.push([text]);
  }
  return runs.filter((run) => run.some(({ data }) => data.trim() !== ""));
}

/** Words, or a number that runs, which stays the text it is. */
type Part = string | Text;
type Piece = readonly Part[];
const wordsOf = (piece: Piece) =>
  piece.map((part) => (typeof part === "string" ? part : part.data)).join("");

/** What stays together in texts that follow each other. */
function piecesIn(texts: readonly Text[]): Piece[] {
  const ends: number[] = [];
  for (const { length } of piecesOf(wordsOf(texts))) ends.push((ends.at(-1) ?? 0) + length);
  const pieces: Piece[] = [];
  let piece: Part[] = [];
  let at = 0;
  for (const text of texts) {
    const end = at + text.length;
    while (at < end) {
      // A number that runs is not taken apart, whatever its digits are right now.
      const to = isRunning(text) ? end : Math.min(ends[0] ?? end, end);
      piece.push(
        isRunning(text) ? text : text.data.slice(at - end + text.length, to - end + text.length),
      );
      at = to;
      while (ends[0] !== undefined && ends[0] < at) ends.shift();
      if (ends[0] !== at) continue;
      ends.shift();
      pieces.push(piece);
      piece = [];
    }
  }
  return pieces;
}

/** Puts something where a few texts are. They go first, as a number of them may be in what comes. */
function replaceTexts(texts: readonly Text[], make: () => readonly (Node | string)[]): void {
  const place = document.createTextNode("");
  texts[0]?.before(place);
  for (const text of texts) text.remove();
  place.replaceWith(...make());
}

/** Whether a line break in the text of an element is one on the page. */
const keepsBreaks = (element: Element) =>
  !/^(normal|nowrap)$/.test(getComputedStyle(element).whiteSpace);

/** The line breaks around a text that is on lines of its own in the file are not meant to show. */
function trimBreaks(element: Element): void {
  if (!/^\s*\n|\n\s*$/.test(element.textContent) || !keepsBreaks(element)) return;
  const { firstChild: first, lastChild: last } = element;
  if (first instanceof Text) first.data = first.data.replace(/^\s*\n\s*/, "");
  if (last instanceof Text) last.data = last.data.replace(/\s*\n\s*$/, "");
}

/** Space that belongs to a word, as in 10 倍. */
const NBSP = "\u00a0";

function breakBetweenWords(element: Element): void {
  // Split text already breaks between words, and this may come by more than once.
  if (element.closest(`[${WHOLE}]`) || element.querySelector(`wbr, [${WHOLE}], svg`)) return;
  trimBreaks(element);
  for (const texts of textsIn(element)) {
    const parts: (Node | string)[] = [];
    let run = "";
    let isAfterSpace = true;
    for (const piece of piecesIn(texts)) {
      const space = isSpace(wordsOf(piece));
      // Space is a place to break already.
      if (!isAfterSpace && !space) {
        parts.push(run, document.createElement("wbr"));
        run = "";
      }
      isAfterSpace = space;
      for (const part of piece) {
        if (typeof part === "string") run += space ? part : part.replaceAll(" ", NBSP);
        else {
          parts.push(run, part);
          run = "";
        }
      }
    }
    parts.push(run);
    const [text] = texts;
    if (parts.length > 1 || !text || texts.length > 1) {
      replaceTexts(texts, () => parts.filter((part) => part !== ""));
    } else if (run !== text.data) text.data = run;
  }
  (element as HTMLElement).style.wordBreak = "keep-all";
}

export function phrases(target: Target): void {
  for (const element of someElements(target, "phrases")) breakBetweenWords(element);
}

const phraseAll = () => {
  for (const element of document.querySelectorAll(RUNNING)) breakBetweenWords(element);
};
phraseAll();
onBuilt(phraseAll);

const span = (className: string) => {
  const element = document.createElement("span");
  element.className = className;
  return element;
};

/** Puts what is on each line into an element of its own, along with the elements it is in. */
function linesOf(element: HTMLElement, words: readonly HTMLElement[]): HTMLElement[] {
  const lines: HTMLElement[][] = [];
  let top = Number.NEGATIVE_INFINITY;
  for (const word of words) {
    const { offsetTop, offsetHeight } = word;
    if (offsetTop > top + offsetHeight / 2) {
      lines.push([]);
      top = offsetTop;
    }
    lines.at(-1)?.push(word);
  }
  const made = lines.map((line) => {
    const holder = span("k-line");
    /** The copies of the elements around the word before, from the outside in. */
    let copies: { of: Element; copy: Element }[] = [];
    let before: Node | null = null;
    for (const word of line) {
      const around: Element[] = [];
      for (let up = word.parentElement; up && up !== element; up = up.parentElement) {
        around.unshift(up);
      }
      const same = around.findIndex((one, index) => copies[index]?.of !== one);
      copies = copies.slice(0, same === -1 ? around.length : same);
      for (const one of around.slice(copies.length)) {
        const copy = one.cloneNode(false) as Element;
        (copies.at(-1)?.copy ?? holder).append(copy);
        copies.push({ of: one, copy });
      }
      const { previousSibling } = word;
      const place = copies.at(-1)?.copy ?? holder;
      // Space between two words of a line stays, at its ends there is none.
      if (before && previousSibling instanceof Text) place.append(previousSibling.data);
      place.append(word);
      before = word;
    }
    return holder;
  });
  element.replaceChildren(...made);
  return made;
}

const split = new WeakMap<Element, SplitText>();

export function splitText(target: Target, options: { readonly mask?: boolean } = {}): SplitText {
  const all = (someElements(target, "splitText") as HTMLElement[]).map((element) =>
    splitOne(element, options),
  );
  if (all.length === 1) return all[0] as SplitText;
  return {
    chars: all.flatMap(({ chars }) => chars),
    words: all.flatMap(({ words }) => words),
    get lines() {
      return all.flatMap(({ lines }) => lines);
    },
  };
}

function splitOne(element: HTMLElement, { mask = false }: { readonly mask?: boolean }): SplitText {
  const before = split.get(element);
  if (before && element.hasAttribute(WHOLE)) return before;
  noteMeasured();
  for (const wbr of element.querySelectorAll("wbr")) wbr.remove();
  trimBreaks(element);
  element.setAttribute(WHOLE, element.textContent.trim());
  const chars: HTMLElement[] = [];
  const words: HTMLElement[] = [];
  for (const texts of textsIn(element)) {
    const pieces = piecesIn(texts);
    const partOf = (piece: Piece) => {
      const said = wordsOf(piece);
      if (isSpace(said)) return said;
      const word = span(mask ? "k-word k-mask" : "k-word");
      // A number that runs is one of them, however many digits it has.
      const all: Part[] = piece.flatMap((part): Part[] =>
        typeof part === "string" ? charactersOf(part) : [part],
      );
      for (const character of all) {
        const char = span("k-char");
        char.append(character);
        word.append(char);
        if (typeof character !== "string" || !isSpace(character)) chars.push(char);
      }
      words.push(word);
      return word;
    };
    replaceTexts(texts, () => pieces.map(partOf));
  }
  let lines: readonly HTMLElement[] | undefined;
  const result: SplitText = {
    chars,
    words,
    get lines() {
      return (lines ??= linesOf(element, words));
    },
  };
  split.set(element, result);
  return result;
}

/** How many lines the text of an element takes, however much it is scaled right now. */
function linesIn(element: Element): number {
  const range = document.createRange();
  range.selectNodeContents(element);
  const boxes = [...range.getClientRects()]
    .filter(({ width, height }) => width > 0 && height > 0)
    .toSorted((a, b) => a.top - b.top);
  let lines = 0;
  let middle = Number.NEGATIVE_INFINITY;
  for (const { top, height } of boxes) {
    if (top < middle) continue;
    lines += 1;
    middle = top + height / 2;
  }
  return lines;
}

let ruler: OffscreenCanvasRenderingContext2D | null | undefined;

/** How wide pieces of text are, as a share of the size of the type. */
function widthsOf(element: HTMLElement, pieces: readonly string[]): number[] | undefined {
  ruler ??= new OffscreenCanvas(1, 1).getContext("2d");
  if (!ruler) return undefined;
  const { fontStyle, fontWeight, fontFamily, letterSpacing, fontSize } = getComputedStyle(element);
  ruler.font = `${fontStyle} ${fontWeight} 100px ${fontFamily}`;
  const spacing = (Number.parseFloat(letterSpacing) || 0) / (Number.parseFloat(fontSize) || 1);
  return pieces.map(
    (piece) =>
      (ruler as OffscreenCanvasRenderingContext2D).measureText(piece).width / 100 +
      spacing * piece.length,
  );
}

/** Longer text is no title, and the browser does well enough. */
const LONG = 28;

/**
 * Breaks the lines where they read best, for an element with nothing but text in it. Says how large
 * the type may be for that, in u, or nothing if this is one for the browser.
 */
function breakLines(
  element: HTMLElement,
  { max, most }: { readonly max: number; readonly most: number },
): number | undefined {
  if (element.querySelector("*:not(wbr, br[data-k])") || element.textContent.includes("\n")) {
    return undefined;
  }
  // What a run before made of it, after which a font came that has other widths.
  for (const br of element.querySelectorAll("br[data-k]")) br.remove();
  const pieces = piecesIn([...element.childNodes].filter((node) => node instanceof Text));
  const isBlank = (piece: Piece | undefined) => piece !== undefined && isSpace(wordsOf(piece));
  if (isBlank(pieces[0])) pieces.shift();
  if (isBlank(pieces.at(-1))) pieces.pop();
  const words = pieces.map(wordsOf);
  const room = Math.min(
    element.clientWidth || Number.POSITIVE_INFINITY,
    element.parentElement?.clientWidth || Number.POSITIVE_INFINITY,
  );
  const widths = pieces.length > LONG ? undefined : widthsOf(element, words);
  if (!widths || !Number.isFinite(room)) return undefined;
  const best = linesFor(words, widths, { room: room / unit(), max, most });
  const parts = best.lines.flatMap(([from, to], index) => {
    const line = pieces
      .slice(from, to)
      .filter((piece, at, all) => !(isBlank(piece) && (at === 0 || at === all.length - 1)));
    const inner = line.flatMap((piece, at): readonly (Node | string)[] =>
      at > 0 && !isBlank(piece) && !isBlank(line[at - 1])
        ? [document.createElement("wbr"), ...piece]
        : piece,
    );
    if (index === 0) return inner;
    const br = document.createElement("br");
    br.dataset["k"] = "";
    return [br, ...inner];
  });
  element.replaceChildren(...parts);
  return Math.floor(best.size);
}

/** How many lines a text has because somebody wrote them that way. */
function linesGiven(element: HTMLElement): number {
  const breaks = keepsBreaks(element) ? element.textContent.trim().split("\n").length - 1 : 0;
  return 1 + breaks + element.querySelectorAll("br:not([data-k])").length;
}

/** Gives all of them the largest size at which every one of them fits. */
function fit(
  elements: readonly HTMLElement[],
  options: FitTextOptions,
  tooMuch: (stage: HTMLElement) => void,
): number {
  // It may be measured again when things are on their way already. How much room they take is a
  // matter of where they belong.
  const around = elements.flatMap((element) => {
    const stage = element.closest(".k-stage");
    return [element, ...(stage ?? element).querySelectorAll("*:not(svg *)")];
  });
  const size = atRest(around, () => largestSize(elements, options, tooMuch));
  // What puts the moves back puts back the size there was, too.
  for (const { style } of elements) style.fontSize = `${size * unit()}px`;
  return size;
}

function largestSize(
  elements: readonly HTMLElement[],
  options: FitTextOptions,
  tooMuch: (stage: HTMLElement) => void,
): number {
  const { min = 44, max: most = 180, lines = isUpright() ? 3 : 2 } = options;
  const u = unit();
  // An element that is only as wide as its text has to say first how wide it can get.
  for (const { style } of elements) style.fontSize = `${most * u}px`;
  const all = elements.map((element) => {
    // Lines that somebody wrote are there whatever the size.
    const count = Math.max(lines, linesGiven(element));
    return { element, count, size: breakLines(element, { max: most, most: count }) ?? most };
  });
  const max = Math.max(Math.min(...all.map(({ size }) => size)), min);
  const setSize = (size: number) => {
    for (const { style } of elements) style.fontSize = `${size * u}px`;
  };
  const stages = new Set(
    elements.flatMap((element) => element.closest<HTMLElement>(".k-stage") ?? []),
  );
  const isFull = (stage: HTMLElement) => overflowOf(stage) > 1;
  const fits = (size: number) => {
    setSize(size);
    for (const { element, count } of all) {
      // An element that is as wide as its text sticks out of what it is in, not out of itself.
      if (element.scrollWidth > element.clientWidth + 1 && element.clientWidth > 0) return false;
      const { parentElement: parent } = element;
      if (parent && element.offsetWidth > parent.clientWidth + 1) return false;
      if (linesIn(element) > count) return false;
    }
    return ![...stages].some(isFull);
  };
  if (fits(max)) return max;
  setSize(min);
  const before = stages.size;
  for (const stage of stages) {
    if (!isFull(stage)) continue;
    // It is not the size of this text that makes it too full, so making it small helps nobody.
    stages.delete(stage);
    tooMuch(stage);
  }
  if (stages.size < before && fits(max)) return max;
  let low = min;
  let high = max;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (fits(middle)) low = middle;
    else high = middle;
  }
  setSize(low);
  return low;
}

export function fitText(target: Target, options: FitTextOptions = {}): number {
  const elements = someElements(target, "fitText") as HTMLElement[];
  if (elements.length === 0) return options.max ?? 180;
  noteMeasured();
  for (const element of elements) breakBetweenWords(element);
  let said = false;
  const tooMuch = (stage: HTMLElement) => {
    if (said) return;
    said = true;
    const over = Math.ceil(overflowOf(stage) / unit());
    complain(
      `fitText: what is in .k-stage is ${over} u too high even with the smallest type; put less in it`,
    );
  };
  addPart({ measure: () => void fit(elements, options, tooMuch) });
  return fit(elements, options, tooMuch);
}
