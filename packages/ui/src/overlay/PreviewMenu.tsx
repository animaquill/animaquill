import { useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { formatAddress } from "@animaquill/tools";
import { useWorkbench } from "../app/context.ts";
import { PopupMenu } from "../parts/Menu.tsx";
import { aiGroupOf, withAi } from "../workbench/ai-menu.ts";
import { clipLabelOf } from "../chat/find.ts";
import type { ChatRef } from "../chat/refs.ts";
import type { Anchor } from "../chat/inline/place.ts";
import type { OverlayPointer } from "./gestures.ts";
import { boundsOf, clickedClip, elementAt, isOnGroup } from "./pick.ts";
import type { SceneElement } from "./scene-of.ts";

/**
 * The menu of the picture: what AI can do with the clip under the pointer, which is selected as a
 * click would, or with what of its scene is there, or at the playhead where there is no clip.
 */
export function usePreviewMenu(stage: RefObject<HTMLElement | null>) {
  const workbench = useWorkbench();
  const { t } = useTranslation();
  const { overlay, timeline } = workbench;
  const [at, setAt] = useState<{
    readonly x: number;
    readonly y: number;
    readonly element: SceneElement | undefined;
  }>();
  /** The address of an element is of the clip, with where its properties are. */
  const refOf = ({ clip, id, name }: SceneElement): ChatRef | undefined => {
    const state = workbench.session.store?.getState();
    const on = timeline.model?.id;
    if (!state || on === undefined) return undefined;
    return {
      label: t("chat.refs.property", {
        clip: clipLabelOf(t, state, on, clip),
        property: name,
        interpolation: { escapeValue: false },
      }),
      href: formatAddress({ kind: "object", id: clip, timeline: on, property: id }),
    };
  };
  const open = (x: number, y: number, pointer: OverlayPointer) => {
    if (overlay.isDragging || !timeline.model) return;
    overlay.hover(pointer);
    const { hovered, scene } = overlay.getSnapshot();
    const clip = clickedClip(scene, pointer, hovered, overlay.isTouch);
    const element = elementAt(scene, pointer, hovered, overlay.isTouch);
    // Nothing can be pointed at while it plays, so that is no way to select nothing either.
    const { playing, selection } = timeline.getSnapshot();
    if (!playing && !isOnGroup(scene, hovered)) {
      if (clip === undefined) timeline.clearSelection();
      else if (!selection.has(clip)) timeline.selectOnly(clip);
      overlay.focusOn(element);
    }
    setAt({ x, y, element });
  };
  const { model } = timeline;
  const ids = [...timeline.getSnapshot().selection];
  const element = at?.element;
  const ref = element && refOf(element);
  /** Around the element as it is now, else where people pointed at it. */
  const around = (point: { readonly x: number; readonly y: number }) => (): Anchor | undefined => {
    const now = overlay
      .getSnapshot()
      .scene.elements.find(({ clip, id }) => clip === element?.clip && id === element.id);
    const on = stage.current?.getBoundingClientRect();
    if (!on) return undefined;
    if (!now || now.corners.length === 0)
      return { left: point.x, top: point.y, width: 0, height: 0 };
    const { x, y, width, height } = boundsOf(now.corners);
    return { left: on.left + x, top: on.top + y, width, height };
  };
  const menu = at && model && (
    <PopupMenu
      label={t("overlay.label")}
      x={at.x}
      y={at.y}
      groups={
        ref
          ? [aiGroupOf(workbench, [ref], around(at))]
          : withAi(
              workbench,
              ids.length > 0
                ? { kind: "clips", ids }
                : { kind: "place", seconds: timeline.frame / model.rate.fps },
              [],
            )
      }
      onClose={() => setAt(undefined)}
    />
  );
  return { open, menu };
}
