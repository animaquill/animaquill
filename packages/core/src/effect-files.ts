import { effectOfPath, type Properties, type PropertyValue } from "@animaquill/schema";
import { entryOf, type ClipState, type ProjectState } from "./model.ts";

/** The asset that a plain value points at, if it points at one. */
const assetOfValue = (value: PropertyValue | undefined): string | undefined => {
  const asset =
    typeof value === "object" && !Array.isArray(value) && "asset" in value
      ? value.asset
      : undefined;
  return typeof asset === "string" ? asset : undefined;
};

/** A parameter of an effect of a clip that takes a file, such as the table of a `lut`. */
export interface EffectFile {
  /** Where it is among the properties of the clip. */
  readonly path: string;
  readonly effect: string;
  readonly parameter: string;
  readonly asset: string;
}

const NONE: readonly EffectFile[] = [];
const known = new WeakMap<Properties, readonly EffectFile[]>();

/**
 * The files that the effects of a clip take. Values of effects that are gone do not count: nothing
 * reads them any more. Clips that do not change keep their list.
 */
export function effectFilesOf(
  clip: Pick<ClipState, "properties" | "effects">,
): readonly EffectFile[] {
  const { properties, effects } = clip;
  if (!properties || !effects) return NONE;
  let files = known.get(properties);
  if (!files) {
    const found = Object.entries(properties).flatMap(([path, value]): EffectFile[] => {
      const asset = assetOfValue(value);
      const of = asset === undefined ? undefined : effectOfPath(path);
      return of && asset !== undefined ? [{ path, ...of, asset }] : [];
    });
    files = found.length > 0 ? found : NONE;
    known.set(properties, files);
  }
  return files.every(({ effect }) => Object.hasOwn(effects, effect))
    ? files
    : files.filter(({ effect }) => Object.hasOwn(effects, effect));
}

/** The files that an effect of a clip takes, by parameter, as far as the project has them. */
export function plannedFilesOf(
  state: Pick<ProjectState, "assets">,
  clip: Pick<ClipState, "properties" | "effects">,
  effect: string,
): Readonly<Record<string, string>> | undefined {
  const files = effectFilesOf(clip).flatMap(({ effect: of, parameter, asset }) => {
    const hash = of === effect ? entryOf(state.assets, asset)?.hash : undefined;
    return hash === undefined ? [] : [[parameter, hash] as const];
  });
  return files.length > 0 ? Object.fromEntries(files) : undefined;
}
