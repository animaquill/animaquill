import type { CountUpOptions, Target } from "aq/kit";
import { digitsOf, formatNumber } from "./format.ts";
import { mix, progress } from "./math.ts";
import { addPart } from "./runtime.ts";
import { someElements } from "./targets.ts";

export function countUp(target: Target, options: CountUpOptions): void {
  const { from = 0, to, at = 0, duration = 1.2, ease = "outExpo", digits = digitsOf(to) } = options;
  const texts = someElements(target, "countUp").map((element) => {
    const text = document.createTextNode("");
    element.replaceChildren(text);
    return text;
  });
  const write = (value: number) => {
    const words = formatNumber(value, { ...options, digits });
    for (const text of texts) if (text.data !== words) text.data = words;
  };
  // What is there while the page is laid out takes the room it is going to need.
  write(to);
  addPart({ seek: (seconds) => write(mix(from, to, progress(seconds, at, duration, ease))) });
}
