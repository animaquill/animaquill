import { useWorkbench } from "../app/context.ts";
import type { MediaAdded, MediaPick } from "../timeline/editor.ts";
import type { ResourceItem } from "./catalog.ts";
import type { ProjectItem } from "./project-resources.ts";
import type { Resource } from "./resources.ts";

/** Whether a resource can be a clip: fonts are used by captions and scenes, other files by code. */
export const canPlace = (item: ProjectItem): boolean =>
  item.kind !== "asset" || ["video", "audio", "image"].includes(item.asset.kind);

/** The resources of the project among some that can go on the timeline, in their order. */
export const placeable = (resources: readonly Resource<ResourceItem>[]) =>
  resources.flatMap((resource) =>
    resource.data.kind === "project" && canPlace(resource.data.item)
      ? [{ resource, item: resource.data.item }]
      : [],
  );

/** Putting things of the project on the timeline: what is marked of them, or all of it. */
export interface Placing {
  /** What goes there, for a drag. */
  readonly picks: (
    resources: readonly Resource<ResourceItem>[],
    only?: MediaPick["only"],
  ) => readonly MediaPick[];
  /** Right at the playhead, one after the other. Nothing where it did not go. */
  readonly place: (
    resources: readonly Resource<ResourceItem>[],
    only?: MediaPick["only"],
  ) => MediaAdded | undefined;
}

export function usePlacing(): Placing {
  const { timeline, sourceMarks, resourceHabits } = useWorkbench();
  const picks: Placing["picks"] = (resources, only) =>
    placeable(resources).map(({ resource, item }) =>
      sourceMarks.pickOf({ kind: item.kind, id: item.id, ...(only && { only }) }, resource.length),
    );
  return {
    picks,
    place: (resources, only) => {
      const added = timeline.addSeveral(picks(resources, only));
      if (added) for (const { resource } of placeable(resources)) resourceHabits.used(resource.id);
      return added;
    },
  };
}
