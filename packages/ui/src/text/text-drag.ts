import type { MediaPick } from "../timeline/editor.ts";
import { mediaDrag } from "../timeline/media-drag.ts";

/** What a drag of a style from the text tab carries: a new text of it. */
export const TEXT_DRAG_TYPE = "application/x-animaquill-text";

/** Starts to drag a new text, which the timeline shows where it would land. */
export function startTextDrag(data: DataTransfer, style: string, text: string): void {
  data.setData(TEXT_DRAG_TYPE, style);
  data.effectAllowed = "copy";
  const pick: MediaPick = { kind: "text", id: style, text };
  mediaDrag.start(pick);
}
