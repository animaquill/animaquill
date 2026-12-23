import { TEXT_STYLE_NAMES } from "@animaquill/core";
import { useRef, useState, type DragEvent } from "react";
import { useWorkbench } from "../app/context.ts";
import { worldAt } from "../overlay/world-at.ts";
import { mediaDrag } from "../timeline/media-drag.ts";
import { TEXT_DRAG_TYPE } from "./text-drag.ts";

const carriesText = (event: DragEvent) => event.dataTransfer.types.includes(TEXT_DRAG_TYPE);

/**
 * The picture takes a style that people drag from the text tab: a new text at the playhead, with its
 * middle where they let go. `dropping` is true while one is over it.
 */
export function usePictureDrop() {
  const workbench = useWorkbench();
  const [dropping, setDropping] = useState(false);
  /** How many elements in here the drag is over: it enters the next one before it leaves the last. */
  const inside = useRef(0);
  const leave = () => {
    inside.current = 0;
    setDropping(false);
  };
  return {
    dropping,
    events: {
      onDragEnter: (event: DragEvent) => {
        if (!carriesText(event)) return;
        event.preventDefault();
        inside.current += 1;
        setDropping(true);
      },
      onDragOver: (event: DragEvent) => {
        if (!carriesText(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
      },
      onDragLeave: (event: DragEvent) => {
        if (!carriesText(event)) return;
        inside.current -= 1;
        if (inside.current <= 0) leave();
      },
      onDrop: (event: DragEvent) => {
        if (!carriesText(event)) return;
        event.preventDefault();
        event.stopPropagation();
        leave();
        const [pick] = mediaDrag.current();
        mediaDrag.end();
        const style = TEXT_STYLE_NAMES.find((name) => name === pick?.id);
        if (pick?.kind !== "text" || pick.text === undefined) return;
        const box = event.currentTarget.getBoundingClientRect();
        const point = { x: event.clientX - box.left, y: event.clientY - box.top };
        const at = worldAt(workbench, box, point);
        void workbench.text.add(pick.text, style, at);
      },
    },
  };
}
