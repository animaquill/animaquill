import type { CountUpOptions, Target } from "aq/kit";
import { digitsOf, formatNumber } from "./format.ts";
import { mix, progress } from "./math.ts";
import { addPart } from "./runtime.ts";
import { someElements } from "./targets.ts";

/** The text of numbers that run. Every frame writes into it, so nothing may put another in its place. */
const running = new WeakSet<Text>();
export const isRunning = (text: Text) => running.has(text);

/** Has a number run in the place of these texts, with the words around it in texts of their own. */
export function runNumber(
  places: readonly { readonly put: (...parts: (Node | string)[]) => void }[],
  options: CountUpOptions,
): void {
  const { from = 0, to, at = 0, duration = 1.2, ease = "outExpo", digits = digitsOf(to) } = options;
  const { separator, prefix = "", suffix = "" } = options;
  const format = { digits, ...(separator !== undefined && { separator }) };
  const texts = places.map(({ put }) => {
    // What is there while the page is laid out takes the room it is going to need.
    const text = document.createTextNode(formatNumber(to, format));
    running.add(text);
    put(...[prefix, text, suffix].filter((part) => part !== ""));
    return text;
  });
  addPart({
    seek: (seconds) => {
      const words = formatNumber(mix(from, to, progress(seconds, at, duration, ease)), format);
      for (const text of texts) if (text.data !== words) text.data = words;
    },
  });
}

export function countUp(target: Target, options: CountUpOptions): void {
  const elements = someElements(target, "countUp");
  runNumber(
    elements.map((element) => ({ put: (...parts) => element.replaceChildren(...parts) })),
    options,
  );
}
