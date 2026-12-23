import {
  clipOffset,
  entryOf,
  joinsInEffect,
  type JoinInEffect,
  type ProjectState,
} from "@animaquill/core";
import { add, parseTime, subtract, toSeconds } from "@animaquill/schema";
import { seconds } from "./times.ts";

/** Transitions that only mix the two pictures: where those are the same, they show nothing. */
const MIXES: ReadonlySet<string> = new Set(["fade", "fade-linear"]);
/** Less than this many seconds left out of a take is no difference anybody sees in a mix. */
const NEXT_TO = 0.1;

/** Whether both sides of a join show one thing that goes straight on over the cut. */
function goesStraightOn({ from, to }: JoinInEffect): boolean {
  const looks = ({ source, time, properties, effects }: JoinInEffect["from"]) =>
    JSON.stringify([source, time ?? null, properties ?? {}, effects ?? {}]);
  if (looks(from) !== looks(to)) return false;
  const { kind } = from.source as { readonly kind?: string };
  // These look the same whatever their clocks read.
  if (kind === "image" || kind === "color") return true;
  const ends = add(clipOffset(from), parseTime(from.duration));
  return Math.abs(toSeconds(subtract(clipOffset(to), ends))) < NEXT_TO;
}

/**
 * Joins that came or changed and that nobody will see: a dissolve on a cut within one take, whose
 * two sides are the same picture. By the ids of joins as they are after the change.
 */
export function unseenJoins(before: ProjectState, after: ProjectState): readonly string[] {
  return Object.entries(after.timelines).flatMap(([id, timeline]) => {
    const was = entryOf(before.timelines, id);
    if (was === timeline) return [];
    return joinsInEffect(timeline).flatMap((join) => {
      const { type } = join.transition as { readonly type?: string };
      if (type === undefined || !MIXES.has(type)) return [];
      if (entryOf(timeline.tracks, join.track)?.kind !== "video") return [];
      if (was?.joins?.[join.id] === timeline.joins?.[join.id]) return [];
      if (!goesStraightOn(join)) return [];
      return [
        `join ${join.id} does not show: ${join.from.id} and ${join.to.id} are one take that goes straight on over the cut at ${seconds(join.at)}, so a ${type} mixes two pictures that are the same. One that moves (push, wipe, zoom) shows there, and so does a ${type} once some of the take at the cut is trimmed away.`,
      ];
    });
  });
}
