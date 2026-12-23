import type { ClipPropertyEdit, CommandCall, ProjectState } from "@animaquill/core";
import { newId, type SceneManifest, type Value } from "@animaquill/schema";
import type { SceneTemplate } from "@animaquill/scene-kit";

/**
 * Gives a clip the look of another template: the code is another, and what people put in stays, as
 * far as the new one has a parameter of the same name for it. No DOM.
 */

type Files = Readonly<Record<string, string>>;
type Params = SceneTemplate["manifest"]["params"];

const folderOf = (scene: string) => `scenes/${scene}/`;

/** The files of a scene, by their path in its folder. */
export function filesOfScene(state: ProjectState, scene: string): Files {
  const folder = folderOf(scene);
  return Object.fromEntries(
    Object.entries(state.files).flatMap(([path, text]) =>
      path.startsWith(folder) ? [[path.slice(folder.length), text]] : [],
    ),
  );
}

/** Whether somebody changed the code of a scene since it came from its template. */
export function isChanged(files: Files, original: Files): boolean {
  const names = Object.keys(files);
  return (
    names.length !== Object.keys(original).length ||
    names.some((name) => files[name] !== original[name])
  );
}

/** A value people gave, with the type of the parameter it was for. */
interface Given {
  readonly type: string;
  readonly value: Value;
}

/** By the parameter: what people gave a clip that its look now has no place for. */
export type Kept = ReadonlyMap<string, Given>;

const isValue = (value: unknown): value is Value =>
  ["string", "number", "boolean"].includes(typeof value);

export interface Restyle {
  readonly state: ProjectState;
  readonly timeline: string;
  readonly clip: string;
  /** The template it is of, and the one it gets. */
  readonly from: SceneTemplate;
  readonly to: SceneTemplate;
  /** The files of the new one. */
  readonly files: Files;
  /** What earlier looks of this clip had no place for, which comes back where there is one. */
  readonly kept?: Kept | undefined;
}

export interface Restyled {
  /** One step. */
  readonly calls: readonly CommandCall[];
  readonly kept: Kept;
}

export function restyled(options: Restyle): Restyled | undefined {
  const { state, timeline, clip: id, from, to, files } = options;
  const clip = state.timelines[timeline]?.clips[id];
  const scene = clip?.source.kind === "scene" ? (clip.source.scene as string) : undefined;
  const manifest = scene === undefined ? undefined : state.scenes[scene];
  if (!clip || scene === undefined || !manifest) return undefined;

  const { params } = to.manifest;
  const takes = (name: string, given: Given | undefined) => {
    const param = params.find((one) => one.id === name);
    return param !== undefined && given !== undefined && fits(param, given);
  };
  const typeOf = (param: string) => manifest.params?.find((one) => one.id === param)?.type ?? "";
  /** What people or AI wrote for it, in place of what the template shows as an example. */
  const given = new Map(
    (manifest.params ?? []).flatMap(({ id: param, type, default: value }) => {
      const example = from.manifest.params.find((one) => one.id === param)?.default;
      return isValue(value) && value !== example ? [[param, { type, value }] as const] : [];
    }),
  );
  const kept = new Map(options.kept);
  for (const [param, one] of given) {
    if (takes(param, one)) kept.delete(param);
    else kept.set(param, one);
  }

  // The clip has values of its own over those: they stay where they fit, keyframes and all.
  const owner = { clip: id };
  const edits: ClipPropertyEdit[] = [];
  for (const [path, value] of Object.entries(clip.properties ?? {})) {
    if (!path.startsWith("param.")) continue;
    const param = path.slice("param.".length);
    const type = typeOf(param);
    const still = isValue(value)
      ? takes(param, { type, value })
      : params.some((one) => one.id === param && one.type === type);
    if (still) {
      kept.delete(param);
      continue;
    }
    if (isValue(value)) kept.set(param, { type, value });
    edits.push({ owner, path, op: "clear" });
  }
  for (const [param, one] of kept) {
    if (!takes(param, one)) continue;
    edits.push({ owner, path: `param.${param}`, op: "set", value: one.value });
    kept.delete(param);
  }

  // Called as its template, it is called as the new one; what people named it stays.
  const nameAfter = (name: string) =>
    name.startsWith(from.name) ? to.name + name.slice(from.name.length) : name;
  const renamed =
    clip.name?.startsWith(from.name) === true ? { name: nameAfter(clip.name) } : undefined;
  const next: SceneManifest = {
    ...to.manifest,
    name: nameAfter(manifest.name),
    template: to.id,
    params: params.map((param) => {
      const one = given.get(param.id);
      return one && fits(param, one) ? { ...param, default: one.value } : param;
    }) as SceneManifest["params"],
  };
  const calls: CommandCall[] = [];
  if (isUsedElsewhere(state, scene, timeline, id)) {
    // The others keep the look they have.
    const fresh = newId("scene");
    calls.push(
      { type: "scene.add", params: { id: fresh, manifest: next, files } },
      {
        type: "clip.update",
        params: {
          timeline,
          clip: id,
          changes: { source: { ...clip.source, scene: fresh }, ...renamed },
        },
      },
    );
  } else {
    const folder = folderOf(scene);
    const update = {
      type: "scene.update",
      params: {
        scene,
        changes: next,
        ...(manifest.description !== undefined && { clear: ["description"] }),
      },
    };
    const writes = Object.entries(files).map(([name, text]) => ({
      type: "file.write",
      params: { path: folder + name, text },
    }));
    const removes = Object.keys(filesOfScene(state, scene))
      .filter((name) => !Object.hasOwn(files, name))
      .map((name) => ({ type: "file.remove", params: { path: folder + name } }));
    // The step is called after what comes first, and an entry has to be there before it is one.
    const entryIsThere = state.files[folder + next.entry] !== undefined;
    calls.push(...(entryIsThere ? [update, ...writes] : [...writes, update]), ...removes);
    if (renamed)
      calls.push({ type: "clip.update", params: { timeline, clip: id, changes: renamed } });
  }
  if (edits.length > 0) calls.push({ type: "property.edit", params: { timeline, edits } });
  return { calls, kept };
}

const fits = (param: Params[number], { type, value }: Given): boolean =>
  param.type === type && (type !== "choice" || param.options?.includes(String(value)) === true);

function isUsedElsewhere(state: ProjectState, scene: string, timeline: string, clip: string) {
  const isIt = (source: unknown) =>
    typeof source === "object" &&
    source !== null &&
    (source as { scene?: unknown }).scene === scene;
  return Object.entries(state.timelines).some(
    ([id, { clips, overrides }]) =>
      Object.values(clips).some(
        (other) => isIt(other.source) && !(id === timeline && other.id === clip),
      ) ||
      Object.values(overrides ?? {}).some(({ clips: changed }) =>
        Object.values(changed ?? {}).some(({ source }) => isIt(source?.value)),
      ),
  );
}
