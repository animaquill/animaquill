import type { KeyboardEvent } from "react";

/**
 * Where an arrow key goes in a row of choices, of which one is in the order of Tab: the next one
 * that can be chosen, around the end. Home and End go to the first and the last. Undefined for a
 * key that does not move.
 */
export function movedTo(
  key: string,
  from: number,
  disabled: readonly boolean[],
  vertical = false,
): number | undefined {
  const count = disabled.length;
  const [back, on] = vertical ? ["ArrowUp", "ArrowDown"] : ["ArrowLeft", "ArrowRight"];
  const seek = (start: number, step: number) => {
    for (let tried = 0, at = start; tried < count; tried += 1, at += step) {
      const index = ((at % count) + count) % count;
      if (!disabled[index]) return index;
    }
    return undefined;
  };
  if (key === on) return seek(from + 1, 1);
  if (key === back) return seek(from - 1, -1);
  if (key === "Home") return seek(0, 1);
  if (key === "End") return seek(count - 1, -1);
  return undefined;
}

/** Moves along the buttons of a row with the arrow keys; `go` chooses the one it gets to. */
export function moveInRow(
  event: KeyboardEvent<HTMLElement>,
  disabled: readonly boolean[],
  go: (index: number) => void,
  vertical = false,
): void {
  const all = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-roving]")];
  const from = all.indexOf(document.activeElement as HTMLElement);
  if (from < 0) return;
  const next = movedTo(event.key, from, disabled, vertical);
  if (next === undefined) return;
  event.preventDefault();
  event.stopPropagation();
  all[next]?.focus();
  if (next !== from) go(next);
}
