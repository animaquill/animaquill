import { clipNameOf, nameKeyOf, type ClipState, type ProjectState } from "@animaquill/core";
import { BUILT_IN_PROPERTIES, type PropertySpec } from "@animaquill/schema";
import type { TFunction } from "i18next";

/** Built-in properties find their names by path. What comes from a project brings its own. */
export const textOf = (t: TFunction, key: string, fallback: string): string =>
  (t as unknown as (key: string, options: { defaultValue: string }) => string)(key, {
    defaultValue: fallback,
  });

/** What kind of clip something is. A kind that a plugin brings has no word here, and shows as it is. */
export const kindNameOf = (t: TFunction, { source }: Pick<ClipState, "source">): string =>
  textOf(t, `timeline.kind.${source.kind}`, source.kind);

/** What a clip is called everywhere: its name, see `clipNameOf`, or else what kind it is. */
export const clipName = (
  t: TFunction,
  state: ProjectState | undefined,
  clip: Pick<ClipState, "name" | "source">,
): string => clipNameOf(state, clip) ?? kindNameOf(t, clip);

/** What a property is called. The properties of elements are called the same on every element. */
export const nameOf = (t: TFunction, spec: PropertySpec) =>
  spec.name ?? textOf(t, `property.name.${nameKeyOf(spec.path)}`, spec.path);

/**
 * Groups are words that code makes up as well, so only one that is a plain word can be one of the
 * groups the editor has names for. Anything else shows as it is.
 */
export const groupOf = (t: TFunction, group: string) =>
  /^[A-Za-z][A-Za-z0-9]*$/.test(group) ? textOf(t, `property.group.${group}`, group) : group;

/** What a property is called with its group, as a row by itself says it: "位置 X". */
export const fullNameOf = (t: TFunction, spec: PropertySpec): string =>
  spec.group === undefined ? nameOf(t, spec) : `${groupOf(t, spec.group)} ${nameOf(t, spec)}`;

/** The same where only its path is known. */
export function nameOfPath(t: TFunction, path: string): string {
  const spec = Object.hasOwn(BUILT_IN_PROPERTIES, path) ? BUILT_IN_PROPERTIES[path] : undefined;
  return fullNameOf(t, { type: "number", ...spec, path });
}

/** What a part of a vector is called: as code names it, and the usual x, y, z and w in capitals. */
export const partNameOf = (name: string) => (/^[xyzw]$/.test(name) ? name.toUpperCase() : name);

/** What an option of a choice is called. The ids of options are for code, not for people. */
export const optionNameOf = (t: TFunction, spec: PropertySpec, option: string): string =>
  textOf(t, `property.choice.${nameKeyOf(spec.path)}.${option}`, option);
