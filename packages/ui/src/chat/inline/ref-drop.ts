import { useEffect, useState, useSyncExternalStore, type DragEvent, type RefObject } from "react";
import { useWorkbench } from "../../app/context.ts";
import { ASSET_DRAG_TYPE, SCENE_DRAG_TYPE, SOUND_DRAG_TYPE } from "../../panels/AssetsPanel.tsx";
import { FILE_DRAG_TYPE } from "../../code/file-drag.ts";
import type { Workbench } from "../../workbench/workbench.ts";
import type { ChatRef } from "../refs.ts";
import { clipDrag, takeClips } from "./clip-drag.ts";
import { targetOf, type AskSubject } from "./targets.ts";

/** What a drag of the editor carries that AI can be pointed at, by its type. */
const TYPES = [
  [ASSET_DRAG_TYPE, (id: string): AskSubject => ({ kind: "asset", id })],
  [SCENE_DRAG_TYPE, (id: string): AskSubject => ({ kind: "scene", id })],
  [SOUND_DRAG_TYPE, (id: string): AskSubject => ({ kind: "sound", id })],
  [FILE_DRAG_TYPE, (path: string): AskSubject => ({ kind: "file", path })],
] as const;

const carries = (event: DragEvent) =>
  TYPES.some(([type]) => event.dataTransfer.types.includes(type));

function refsOf(workbench: Workbench, subject: AskSubject): readonly ChatRef[] {
  const state = workbench.session.store?.getState();
  if (!state) return [];
  const target = targetOf({ t: workbench.t, state, model: workbench.timeline.model }, subject);
  return target?.about.flatMap(({ ref }) => (ref ? [ref] : [])) ?? [];
}

/**
 * Taking clips dragged off the timeline as blocks, on an element that has `data-ref-drop`: only the
 * box people write in, since a clip let go anywhere else moves. Says whether some are over it now.
 */
export function useClipDrop(
  zone: RefObject<HTMLElement | null>,
  take: (refs: readonly ChatRef[]) => void,
): boolean {
  const workbench = useWorkbench();
  useEffect(() => {
    const element = zone.current;
    if (!element) return;
    return takeClips(element, () => {
      const ids = [...workbench.timeline.getSnapshot().selection];
      take(refsOf(workbench, { kind: "clips", ids }));
    });
  });
  return useSyncExternalStore(
    clipDrag.subscribe,
    () => clipDrag.over() !== undefined && clipDrag.over() === zone.current,
  );
}

/**
 * Taking what is dragged from the lists of the editor (assets, scenes, sounds, files) as blocks: the
 * events for the element they can be dropped on, and whether something is over it now.
 */
export function useRefDrop(take: (refs: readonly ChatRef[]) => void) {
  const workbench = useWorkbench();
  const [over, setOver] = useState(false);
  // On entering too: the browser goes by the last of the two.
  const allow = (event: DragEvent) => {
    if (!carries(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setOver(true);
  };
  return {
    over,
    events: {
      onDragEnter: allow,
      onDragOver: allow,
      onDragLeave: (event: DragEvent) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
      },
      onDrop: (event: DragEvent) => {
        setOver(false);
        if (!carries(event)) return;
        event.preventDefault();
        event.stopPropagation();
        const found = TYPES.flatMap(([type, subjectOf]) => {
          const id = event.dataTransfer.getData(type);
          return id === "" ? [] : [subjectOf(id)];
        })[0];
        if (found) take(refsOf(workbench, found));
      },
    },
  };
}

type DropEvents = Readonly<
  Record<"onDragEnter" | "onDragOver" | "onDragLeave" | "onDrop", (event: DragEvent) => void>
>;

/** Both ways to take a drop on one element: each only answers to what it takes. */
export const bothDrops = (one: DropEvents, other: DropEvents): DropEvents => {
  const both = (name: keyof DropEvents) => (event: DragEvent) => {
    one[name](event);
    other[name](event);
  };
  return {
    onDragEnter: both("onDragEnter"),
    onDragOver: both("onDragOver"),
    onDragLeave: both("onDragLeave"),
    onDrop: both("onDrop"),
  };
};
