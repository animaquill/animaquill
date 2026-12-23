/**
 * Draws the still pictures of a tab one after the other, in between what the page has to do, as
 * dozens of them at once would hold it up at each change of what they show. One whose shaders are
 * being compiled gets another turn a little later.
 */

import type { Drawn } from "./transition-preview.ts";

const waiting = new Set<() => Drawn>();
/** Those that were not ready, until they wait again. */
const resting = new Set<() => Drawn>();
let scheduled = false;

/** Longer than this, and what waits gets its turn even while the page is busy, in milliseconds. */
const LATEST_MS = 300;
/** Until one that was not ready gets another turn, in milliseconds. */
const AGAIN_MS = 60;

function next(run: () => void): void {
  if (typeof requestIdleCallback === "function") requestIdleCallback(run, { timeout: LATEST_MS });
  else setTimeout(run);
}

function drawOne(): void {
  scheduled = false;
  const [draw] = waiting;
  if (!draw) return;
  waiting.delete(draw);
  schedule();
  if (draw() !== "later") return;
  resting.add(draw);
  setTimeout(() => {
    if (!resting.delete(draw)) return;
    waiting.add(draw);
    schedule();
  }, AGAIN_MS);
}

function schedule(): void {
  if (scheduled || waiting.size === 0) return;
  scheduled = true;
  next(drawOne);
}

/** Runs `draw` when its turn comes. What this gives calls it off. */
export function drawSoon(draw: () => Drawn): () => void {
  waiting.add(draw);
  schedule();
  return () => {
    waiting.delete(draw);
    resting.delete(draw);
  };
}
