import { useLayoutEffect, type RefObject } from "react";

/**
 * Selects all of a field that people start typing in, before the next key gets to it: one that
 * selects a frame later would, where frames are slow, take away what was typed meanwhile. `typing`
 * is whether the field shows what is typed yet. Returns what to do as the field gets the focus.
 */
export function useSelectAll(input: RefObject<HTMLInputElement | null>, typing: boolean) {
  useLayoutEffect(() => {
    if (typing && document.activeElement === input.current) input.current?.select();
  }, [input, typing]);

  return () => {
    const field = input.current;
    if (!field) return;
    // A finger puts the caret in only after the focus. Not once people went on in the field.
    const over = new AbortController();
    const frame = requestAnimationFrame(() => {
      over.abort();
      if (document.activeElement === field) field.select();
    });
    const leaveIt = () => {
      cancelAnimationFrame(frame);
      over.abort();
    };
    for (const event of ["keydown", "beforeinput", "compositionstart"]) {
      field.addEventListener(event, leaveIt, { signal: over.signal });
    }
  };
}
