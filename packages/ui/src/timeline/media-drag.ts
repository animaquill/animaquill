import type { MediaPick } from "./editor.ts";

const NOTHING: readonly MediaPick[] = [];

let dragged = NOTHING;

/**
 * What of the project is being dragged from a tab in this window. Browsers keep what a drag carries
 * to themselves until the drop, but the timeline has to show where it would land before that.
 */
export const mediaDrag = {
  start(...picks: readonly MediaPick[]): void {
    dragged = picks;
    // The tab it came from may be gone by the end, so the end is caught wherever it happens.
    addEventListener("dragend", () => mediaDrag.end(), { once: true, capture: true });
  },
  end(): void {
    dragged = NOTHING;
  },
  /** In the order they were chosen. */
  current(): readonly MediaPick[] {
    return dragged;
  },
};
