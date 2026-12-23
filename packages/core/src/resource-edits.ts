import { Id } from "@animaquill/schema";
import { z } from "zod";
import { clipPath, removeClips, timelinePath } from "./clip-edits.ts";
import { isCubeName } from "./cube.ts";
import { fail, type Draft } from "./draft.ts";
import { effectFilesOf } from "./effect-files.ts";
import { entryOf, type ProjectState } from "./model.ts";
import { sourceResourceOf } from "./uses.ts";

/**
 * What happens to the clips that use a resource of the project when it goes or another takes its
 * place: for the assets tab, and for AI, which can do the same.
 */

/** The resources of a project that clips take their content from. */
export const SourceResourceKind = z.enum(["asset", "scene", "sound"]);
type SourceResourceKind = z.output<typeof SourceResourceKind>;

const TOP: Readonly<Record<SourceResourceKind, "assets" | "scenes" | "sounds">> = {
  asset: "assets",
  scene: "scenes",
  sound: "sounds",
};

const has = (state: ProjectState, kind: SourceResourceKind, id: string) =>
  entryOf(state[TOP[kind]] as Readonly<Record<string, unknown>> | undefined, id) !== undefined;

const isIt = (source: unknown, kind: SourceResourceKind, id: string) => {
  const found = sourceResourceOf(source);
  return found?.kind === kind && found.id === id;
};

/**
 * Takes away every clip that uses a resource, and what versions change about other clips to use
 * it, so that the resource can go in the same step. Joins of the clips go with them. A clip with an
 * effect that takes an asset stays, and the effect goes without the file, which does nothing then.
 */
export function removeUses(draft: Draft, kind: SourceResourceKind, id: string): void {
  for (const [timeline, { clips, overrides }] of Object.entries(draft.state.timelines)) {
    const using = Object.values(clips).flatMap((clip) =>
      isIt(clip.source, kind, id) ? [clip.id] : [],
    );
    const gone = new Set(using);
    for (const [version, { clips: changed }] of Object.entries(overrides)) {
      for (const [clip, changes] of Object.entries(changed ?? {})) {
        if (gone.has(clip) || !changes.source || !isIt(changes.source.value, kind, id)) continue;
        const path = [...timelinePath(timeline), "overrides", version, "clips", clip, "source"];
        draft.delete(path);
      }
    }
    for (const clip of kind === "asset" ? Object.values(clips) : []) {
      if (gone.has(clip.id)) continue;
      for (const { asset, path } of effectFilesOf(clip)) {
        if (asset === id) draft.delete([...clipPath(timeline, clip.id), "properties", path]);
      }
    }
    if (using.length > 0) removeClips(draft, timeline, using);
  }
}

/** Which kinds of assets a clip of a kind can show. The sound of a video is the sound of it. */
const ASSET_KINDS: Readonly<Record<string, readonly string[]>> = {
  video: ["video"],
  image: ["image"],
  audio: ["audio", "video"],
};

export const SourceReplace = z.strictObject({
  kind: SourceResourceKind,
  /** What clips use now. It need not be there, as when a file took it away. */
  from: Id,
  to: Id,
});

/** Another source for a clip, with `to` where it had `from`. */
function replaced(source: unknown, kind: SourceResourceKind, to: string): unknown {
  const value = source as Record<string, unknown>;
  if (kind === "asset") {
    return { ...value, media: { ...(value.media as Record<string, unknown>), asset: to } };
  }
  return { ...value, [kind]: to };
}

/**
 * Every clip that uses a resource uses another one of the same kind instead, and so do versions:
 * for a resource that is missing, or one that people would rather have. Everything else about the
 * clips stays as it is.
 */
export function replaceSource(
  draft: Draft,
  { kind, from, to }: z.output<typeof SourceReplace>,
): { readonly clips: number } {
  const { state } = draft;
  if (from === to) fail("invalid-value", { rule: "replace-same", kind, id: to });
  if (!has(state, kind, to)) fail("not-found", { kind, id: to });
  const asset = kind === "asset" ? entryOf(state.assets, to) : undefined;
  const fits = (source: unknown) => {
    if (!asset) return true;
    const clipKind = (source as { readonly kind?: string }).kind ?? "";
    return ASSET_KINDS[clipKind]?.includes(asset.kind) ?? false;
  };
  const changes: { readonly path: readonly string[]; readonly value: unknown }[] = [];
  let clips = 0;
  for (const [timeline, { clips: all, overrides }] of Object.entries(state.timelines)) {
    for (const clip of Object.values(all)) {
      // An effect takes a color table, and nothing else will do.
      const files = asset && isCubeName(asset.path) ? effectFilesOf(clip) : [];
      const taken = files.filter((file) => file.asset === from);
      for (const { path } of taken) {
        const place = [...clipPath(timeline, clip.id), "properties", path];
        changes.push({ path: place, value: { asset: to } });
      }
      if (taken.length > 0) clips += 1;
      if (!isIt(clip.source, kind, from)) continue;
      if (!fits(clip.source)) {
        const sourceKind = clip.source.kind;
        fail("invalid-value", { rule: "source-kind", clip: clip.id, sourceKind, asset: to });
      }
      changes.push({
        path: [...clipPath(timeline, clip.id), "source"],
        value: replaced(clip.source, kind, to),
      });
      clips += 1;
    }
    for (const [version, { clips: changed }] of Object.entries(overrides)) {
      for (const [clip, override] of Object.entries(changed ?? {})) {
        const source = override.source?.value;
        if (!override.source || !isIt(source, kind, from)) continue;
        if (!fits(source)) {
          const sourceKind = (source as { readonly kind?: string }).kind ?? "";
          fail("invalid-value", { rule: "source-kind", clip, sourceKind, asset: to, version });
        }
        const path = [...timelinePath(timeline), "overrides", version, "clips", clip, "source"];
        changes.push({ path, value: { ...override.source, value: replaced(source, kind, to) } });
      }
    }
  }
  if (changes.length === 0) fail("not-in-use", { kind, id: from });
  for (const { path, value } of changes) draft.set(path, value);
  return { clips };
}
