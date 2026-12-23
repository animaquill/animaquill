import type { KeyboardEvent } from "react";
import type { TimelineEditor } from "../timeline/editor.ts";
import type { TextTyping } from "./typing.ts";

/**
 * Enter types into the one text that is selected, on the picture and on the timeline alike, with
 * all of it chosen, so that typing replaces it. Says whether it does.
 */
export function typesOnEnter(
  { typing, timeline }: { readonly typing: TextTyping; readonly timeline: TimelineEditor },
  event: KeyboardEvent,
): boolean {
  if (event.key !== "Enter" || event.nativeEvent.isComposing || event.defaultPrevented)
    return false;
  if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return false;
  if (event.target !== event.currentTarget) return false;
  const [clip, another] = timeline.getSnapshot().selection;
  return clip !== undefined && another === undefined && typing.start(clip, { select: "all" });
}
