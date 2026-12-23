import type { TextStyleName } from "@animaquill/core";

/**
 * The styles of texts as the text tab shows them, in groups. A tile says what it is for in its own
 * look, see `samples.ts`, so its words are the ones a new text of that style starts with.
 */
export interface StyleGroup {
  readonly id: "plain" | "fancy" | "captions";
  readonly styles: readonly TextStyleName[];
}

export const STYLE_GROUPS: readonly StyleGroup[] = [
  {
    id: "plain",
    styles: ["title", "subtitle", "lower-third", "number", "quote", "note", "light", "banner"],
  },
  {
    id: "fancy",
    styles: ["big", "variety", "comic", "round", "neon", "gold", "brush"],
  },
  { id: "captions", styles: ["caption-outline", "caption-bar", "caption-yellow"] },
];

/** Where the arrows go in a grid that is as many tiles wide, or nothing at its edges. */
export function moveInGrid(key: string, index: number, count: number, columns: number) {
  const next = {
    ArrowLeft: index - 1,
    ArrowRight: index + 1,
    ArrowUp: index - columns,
    ArrowDown: index + columns,
    Home: 0,
    End: count - 1,
  }[key];
  return next === undefined || next < 0 || next >= count ? undefined : next;
}
