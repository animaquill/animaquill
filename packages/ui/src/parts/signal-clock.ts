/** Often enough to look alive, and seldom enough to cost nothing beside a preview that plays. */
const FRAME_MS = 1000 / 24;

type Listener = (seconds: number) => void;

const listeners = new Set<Listener>();
let frame = 0;
let last = 0;

function tick(now: number): void {
  frame = requestAnimationFrame(tick);
  if (now - last < FRAME_MS - 2) return;
  last = now;
  for (const listener of listeners) listener(now / 1000);
}

/** One clock for every signal on the page, which runs while there is one. */
export function onSignalFrame(listener: Listener): () => void {
  listeners.add(listener);
  if (listeners.size === 1) frame = requestAnimationFrame(tick);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) cancelAnimationFrame(frame);
  };
}
