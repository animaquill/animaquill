/**
 * What the format had once and has no more, where a field that goes is not all there is to it: a
 * clip whose content was one of these has nothing left to show, so it goes as a whole. Reading a
 * file or a document drops all of it without a word: the format was not out yet, so this is no
 * migration and no new version. See the project format.
 */

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Whether a value is a file of a library, or has one in one of its keys. */
export function isRetiredValue(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (typeof value["library"] === "string") return true;
  const { keys } = value;
  return Array.isArray(keys) && keys.some((key) => isRecord(key) && isRetiredValue(key["value"]));
}

/**
 * Whether the source of a clip is one that the format has no more: notes of music, in music/, and
 * anything of a library.
 */
export function isRetiredSource(source: unknown): boolean {
  return (
    isRecord(source) &&
    (source["kind"] === "music" || isRetiredValue(source) || isRetiredValue(source["media"]))
  );
}

/** The same record without what a function finds undefined, or itself when nothing changes. */
function mapped(record: unknown, now: (value: unknown) => unknown): unknown {
  if (!isRecord(record)) return record;
  const entries = Object.entries(record).map(([key, value]) => [key, now(value), value] as const);
  if (entries.every(([, value, was]) => value === was)) return record;
  return Object.fromEntries(
    entries.flatMap(([key, value]) => (value === undefined ? [] : [[key, value]])),
  );
}

/** Properties without the values that are files of libraries. */
export const currentValues = (properties: unknown): unknown =>
  mapped(properties, (value) => (isRetiredValue(value) ? undefined : value));

/** The same for what a version changes of them. */
export const currentValueChanges = (properties: unknown): unknown =>
  mapped(properties, (change) => currentChange(change, isRetiredValue));

/** What a sound is, without defaults of its parameters that are files of libraries. */
export function currentSound(manifest: unknown): unknown {
  if (!isRecord(manifest)) return manifest;
  const params = currentParams(manifest["params"]);
  return params === manifest["params"] ? manifest : { ...manifest, params };
}

/** The same for a scene, which had sets of values of its parameters once as well, `presets`. */
export function currentScene(manifest: unknown): unknown {
  if (!isRecord(manifest) || !Object.hasOwn(manifest, "presets")) return currentSound(manifest);
  const { presets: _presets, ...rest } = manifest;
  return currentSound(rest);
}

function currentParams(params: unknown): unknown {
  if (!Array.isArray(params)) return params;
  if (!params.some((param) => isRecord(param) && isRetiredValue(param["default"]))) return params;
  return params.map((param: unknown) => {
    if (!isRecord(param) || !isRetiredValue(param["default"])) return param;
    const { default: _default, ...rest } = param;
    return rest;
  });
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
