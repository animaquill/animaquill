/** Where a recorded voice goes on the timeline. Nothing here touches the page. */
import { forEachBetween, type Row, type TimelineModel } from "../timeline/model.ts";

/** Clips that touch differ by this much as floats, and that is not in the way. */
const TOUCHING = 1e-6;

const canTake = (row: Row) => row.track.kind === "audio" && !row.gone && !row.track.locked;

/** The tracks a voice can go on, in the order they show. */
export const voiceRows = (model: TimelineModel): readonly Row[] => model.rows.filter(canTake);

export interface VoiceWish {
  /** The track people chose for voices, or a new one; undefined while they chose nothing. */
  readonly chosen: string | "new" | undefined;
  /** The track, or the tracks of the clips, that are selected on the timeline. */
  readonly selected: readonly string[];
  /** What a track for voices is called. */
  readonly name: string;
}

/**
 * The track voices go on: the one people chose, else the one that is selected, else one for voices,
 * else one with nothing on it yet. Nothing is for a new one.
 */
export function wantedRow(
  model: TimelineModel,
  { chosen, selected, name }: VoiceWish,
): Row | undefined {
  if (chosen === "new") return undefined;
  const rows = voiceRows(model);
  return (
    rows.find(({ id }) => id === chosen) ??
    rows.find(({ id }) => selected.includes(id)) ??
    rows.find(({ track }) => track.name === name) ??
    rows.find(({ clips }) => clips.length === 0)
  );
}

/**
 * The row a voice of a length fits on: nothing of it goes over what is there, so where something is
 * in the way it goes on a new track, which nothing is for.
 */
export function rowFor(row: Row | undefined, from: number, to: number): Row | undefined {
  let isFree = true;
  if (row)
    forEachBetween(row, from + TOUCHING, Math.max(to, from + TOUCHING * 3) - TOUCHING, () => {
      isFree = false;
    });
  return isFree ? row : undefined;
}

/** What a new track for voices is called: the first name nothing has yet, as in "配音 2". */
export function newVoiceName(model: TimelineModel, name: string): string {
  const taken = new Set(model.rows.map(({ track }) => track.name));
  if (!taken.has(name)) return name;
  let number = 2;
  while (taken.has(`${name} ${number}`)) number += 1;
  return `${name} ${number}`;
}
