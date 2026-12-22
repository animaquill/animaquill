/**
 * What the format had once and has no more, where a field that goes is not all there is to it: a
 * clip whose content was one of these has nothing left to show, so it goes as a whole. Reading a
 * file or a document drops all of it without a word: the format was not out yet, so this is no
 * migration and no new version. See the project format.
 */

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Whether the source of a clip is one that the format has no more: notes of music, in music/. */
export function isRetiredSource(source: unknown): boolean {
  return isRecord(source) && source["kind"] === "music";
}

const RETIRED_REFERENCES = ["transition", "library", "resource"];

/**
 * Whether a transition says that it is one the format has no more, instead of a `type`: one of the
 * project itself, in transitions/, or one of a library. There is nothing to show in place of it.
 */
export function isRetiredTransition(transition: unknown): boolean {
  return (
    isRecord(transition) &&
    !Object.hasOwn(transition, "type") &&
    RETIRED_REFERENCES.some((field) => Object.hasOwn(transition, field))
  );
}

/**
 * What a version changes, `{ value, base }`, without what the format has no more: undefined when it
 * changes to such a thing, and without its base when only that was one.
 */
export function currentChange(change: unknown, isRetired: (value: unknown) => boolean): unknown {
  if (!isRecord(change)) return change;
  if (isRetired(change["value"])) return undefined;
  if (!isRetired(change["base"])) return change;
  const { base: _base, ...rest } = change;
  return rest;
}

/** The mix of a timeline without the buses it had once, which leaves nothing where it was only them. */
export function withoutBuses(mix: unknown): unknown {
  if (!isRecord(mix) || !Object.hasOwn(mix, "buses")) return mix;
  const { buses: _buses, ...rest } = mix;
  return Object.keys(rest).length > 0 ? rest : undefined;
}
