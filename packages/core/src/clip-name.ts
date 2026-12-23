import { entryOf, type ClipState, type ProjectState } from "./model.ts";
import { sourceResourceOf } from "./uses.ts";

/** The last part of a path in the project: what people call a file. */
const fileOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** The name of what a clip shows or plays: its scene, its file, its sound or its timeline. */
function sourceNameOf(state: ProjectState | undefined, source: unknown): string | undefined {
  const { kind, timeline } = source as { readonly kind?: string; readonly timeline?: unknown };
  if (kind === "timeline" && typeof timeline === "string") {
    return entryOf(state?.timelines, timeline)?.name;
  }
  const resource = sourceResourceOf(source);
  if (resource?.kind === "scene") return entryOf(state?.scenes, resource.id)?.name;
  if (resource?.kind === "sound") return entryOf(state?.sounds, resource.id)?.name;
  if (resource?.kind !== "asset") return undefined;
  const asset = entryOf(state?.assets, resource.id);
  return asset && (asset.name || fileOf(asset.path));
}

/**
 * What a clip is called, wherever it is mentioned: the name somebody gave it, else the name of its
 * scene, its file or its sound, else its words, on one line. Nothing for a clip that has none of
 * these, such as a color, which goes by its kind.
 */
export function clipNameOf(
  state: ProjectState | undefined,
  clip: Pick<ClipState, "name" | "source">,
): string | undefined {
  if (clip.name) return clip.name;
  const name = sourceNameOf(state, clip.source);
  if (name) return name;
  const { text } = clip.source as { readonly text?: unknown };
  return typeof text === "string" ? text.replaceAll(/\s+/gu, " ").trim() || undefined : undefined;
}
