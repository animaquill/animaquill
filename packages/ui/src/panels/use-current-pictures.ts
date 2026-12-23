import { useEffect, useRef, type RefObject } from "react";
import { useWorkbench } from "../app/context.ts";

/**
 * Has the small pictures of a tab show the clip people are at, for as long as the element this
 * gives is on the page, see `CurrentPictures`.
 */
export function useCurrentPictures<E extends Element>(wanted: boolean): RefObject<E | null> {
  const { currentPictures } = useWorkbench();
  const element = useRef<E>(null);
  useEffect(() => {
    if (!wanted || !element.current) return;
    return currentPictures.watch(element.current);
  }, [currentPictures, wanted]);
  return element;
}
