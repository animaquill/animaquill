import type { WindowMemory } from "@animaquill/host";
import type { TimelineEditor } from "../timeline/editor.ts";
import type { LayoutController } from "../workbench/layout.ts";
import { captionTracksOf } from "./rows.ts";

const PANEL = "captions";
const CLOSED_KEY = "captions.closed";

/**
 * Puts the list of captions beside the keyframes as soon as a timeline has a track for them, behind
 * what shows there. Once people closed it, it stays closed in this window until they open it.
 */
export function appearWithCaptions(
  timeline: Pick<TimelineEditor, "subscribe" | "getSnapshot">,
  layout: Pick<LayoutController, "subscribe" | "getSnapshot" | "addPanel">,
  memory: WindowMemory,
): void {
  let before = layout.getSnapshot();
  let state: unknown;
  let has = false;
  const look = () => {
    const now = layout.getSnapshot();
    if (now.open.has(PANEL)) {
      if (!before.open.has(PANEL)) memory.write(CLOSED_KEY, "");
    } else if (
      before.open.has(PANEL) &&
      before.layout === now.layout &&
      // Only that one went: another layout, or this one put back, changes more.
      now.open.size === before.open.size - 1 &&
      [...now.open].every((type) => before.open.has(type))
    ) {
      memory.write(CLOSED_KEY, "1");
    }
    before = now;
    const { model } = timeline.getSnapshot();
    if (model?.state !== state) {
      state = model?.state;
      has = captionTracksOf(model?.state).length > 0;
    }
    if (!has || now.open.size === 0 || now.open.has(PANEL)) return;
    if (memory.read(CLOSED_KEY) === "1") return;
    layout.addPanel(PANEL, ["keyframes", "timeline"]);
  };
  timeline.subscribe(look);
  layout.subscribe(look);
  look();
}
