import { useEffect, useRef } from "react";
import { useWorkbench } from "../app/context.ts";
import type { PropertyOf } from "./writer.ts";

/**
 * Tells `PropertyWriter` that people work with the properties of a row: which ones last, and whether
 * the keyboard is in the row now.
 */
export function useRowOf(cells: readonly PropertyOf[]) {
  const { properties } = useWorkbench();
  const inside = useRef(false);
  // A row that goes with the keyboard in it says nothing about that, and one can be about the same
  // with another list after a change.
  useEffect(() => {
    if (inside.current) properties.enter(cells);
    return () => properties.leave(cells);
  }, [properties, cells]);
  return {
    onFocusCapture: () => {
      inside.current = true;
      properties.enter(cells);
    },
    onBlurCapture: () => {
      inside.current = false;
      properties.leave(cells);
    },
    onPointerDownCapture: () => properties.noteProperties(cells),
  };
}
