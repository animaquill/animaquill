import type { MediaPick } from "../timeline/editor.ts";
import { mediaDrag } from "../timeline/media-drag.ts";

/** What a drag of a scene template carries: its id. */
export const TEMPLATE_DRAG_TYPE = "application/x-animaquill-template";

/** What a drag of music or a sound effect carries: the template and the one of its sounds. */
export const SOUND_TEMPLATE_DRAG_TYPE = "application/x-animaquill-sound-template";

/** What the timeline shows while a template is dragged over it. */
export function startTemplateDrag(data: DataTransfer, pick: MediaPick): void {
  data.setData(
    pick.kind === "ready-sound" ? SOUND_TEMPLATE_DRAG_TYPE : TEMPLATE_DRAG_TYPE,
    pick.id,
  );
  data.effectAllowed = "copy";
  mediaDrag.start(pick);
}
