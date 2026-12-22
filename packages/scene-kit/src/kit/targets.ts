import type { Target } from "aq/kit";
import { complain } from "./complain.ts";

/** All elements something is about, each once, in the order they were given. */
export function elementsOf(target: Target | null | undefined): Element[] {
  if (typeof target === "string") return [...document.querySelectorAll(target)];
  if (target instanceof Element) return [target];
  if (target === null || target === undefined) return [];
  return [...new Set([...target].flatMap((one) => elementsOf(one)))];
}

const NAMED = /^[a-zA-Z][\w-]*$/;

function nameOf(target: unknown): string {
  if (typeof target !== "string") return `the target is ${String(target)}`;
  // `splitText("title")` is what one writes for an element with that id.
  const hint =
    NAMED.test(target) && document.getElementById(target) ? `; did you mean "#${target}"?` : "";
  return `nothing on the page matches "${target}"${hint}`;
}

/** The elements, and a word about it when there are none. `who` is what the scene called. */
export function someElements(target: Target, who: string): Element[] {
  const elements = elementsOf(target);
  if (elements.length === 0) complain(`${who}: ${nameOf(target)}`);
  return elements;
}

export function oneElement(target: Target, who: string): Element | undefined {
  return someElements(target, who)[0];
}
