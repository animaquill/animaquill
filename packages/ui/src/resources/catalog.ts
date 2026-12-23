import { missingIn, type MissingResource, type UsedResource } from "@animaquill/core";
import type { EffectMedia, TransitionMedia } from "@animaquill/schema";
import type { TFunction } from "i18next";
import { useMemo, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useProject, useSession, useWorkbench } from "../app/context.ts";
import { builtInEffects, type EffectItem } from "./effects.ts";
import { projectResources, type ProjectItem } from "./project-resources.ts";
import type { Resource } from "./resources.ts";
import { builtInTransitions, type TransitionItem } from "./transitions.ts";

/** What is known of each resource, wherever it is from. */
export type ResourceItem =
  | { readonly kind: "project"; readonly item: ProjectItem }
  | { readonly kind: "transition"; readonly item: TransitionItem }
  | { readonly kind: "effect"; readonly item: EffectItem }
  /** Something that clips use, which is not there. */
  | { readonly kind: "missing"; readonly missing: MissingResource };

export const as = <T, D>(resource: Resource<T>, data: D): Resource<D> => ({ ...resource, data });

const ofProject = new WeakMap<Resource<ProjectItem>, Resource<ResourceItem>>();

/** A resource of the project in the catalog: the same one for as long as it stays the same there. */
function inCatalog(resource: Resource<ProjectItem>): Resource<ResourceItem> {
  let item = ofProject.get(resource);
  if (!item) {
    item = as(resource, { kind: "project", item: resource.data });
    ofProject.set(resource, item);
  }
  return item;
}

/** Something that is missing, as a resource of the list. */
function missingResource(t: TFunction, missing: MissingResource): Resource<ResourceItem> {
  const source = { kind: "project" } as const;
  const data: ResourceItem = { kind: "missing", missing };
  const base = { source, tags: [] as readonly string[], data };
  switch (missing.kind) {
    case "asset":
    case "scene":
    case "sound":
      return {
        ...base,
        id: `missing:${missing.kind}:${missing.id}`,
        type: missing.kind === "asset" ? "file" : missing.kind,
        name: (t as (key: string, options: object) => string)(
          `library.missingName.${missing.kind}`,
          { id: missing.id },
        ),
        keywords: [missing.id],
      };
    case "effect":
      return { ...base, id: `missing:effect:${missing.type}`, type: "effect", name: missing.type };
    case "transition":
      return {
        ...base,
        id: `missing:transition:${missing.use}:${missing.ref.type}`,
        type: `transition.${missing.use}`,
        name: missing.ref.type,
      };
  }
}

/** What a resource is, for where it is used. */
export function usedOf(data: ResourceItem): UsedResource | undefined {
  switch (data.kind) {
    case "project":
      return { kind: data.item.kind, id: data.item.id };
    case "transition":
      return {
        kind: "transition",
        use: data.item.use,
        ref: data.item.pick.name,
        media: data.item.media,
      };
    case "effect":
      return { kind: "effect", type: data.item.type };
    case "missing":
      return undefined;
  }
}

export interface ResourceCatalog {
  /** Built in: transitions of pictures, and of sound, which people know as fades. */
  readonly transitions: readonly Resource<ResourceItem>[];
  readonly fades: readonly Resource<ResourceItem>[];
  readonly effects: readonly Resource<ResourceItem>[];
  readonly soundEffects: readonly Resource<ResourceItem>[];
  /** What the project has itself. */
  readonly own: readonly Resource<ResourceItem>[];
  /**
   * Assets whose file is missing, then what clips use that is not there at all.
   */
  readonly gone: readonly Resource<ResourceItem>[];
  readonly byId: ReadonlyMap<string, Resource<ResourceItem>>;
}

/**
 * Every resource there is for the open project: built in, its own, and what it misses. Each list
 * stays the same object for as long as what it comes from does. Finding what is missing goes
 * through every clip, which takes a while in a large project: without `missing` it is left out.
 */
export function useResourceCatalog({ missing: withMissing = true } = {}): ResourceCatalog {
  const { missingFiles } = useWorkbench();
  const { t } = useTranslation();
  const { store } = useSession();
  const project = useProject(store);
  const missing = useSyncExternalStore(missingFiles.subscribe, missingFiles.getSnapshot);
  const transitionsOf = (media: TransitionMedia) =>
    builtInTransitions(t, media).map((resource) =>
      as(resource, { kind: "transition", item: resource.data } as ResourceItem),
    );
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- transitionsOf only reads t
  const transitions = useMemo(() => transitionsOf("picture"), [t]);
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- transitionsOf only reads t
  const fades = useMemo(() => transitionsOf("sound"), [t]);
  const effectsOf = (media: EffectMedia) =>
    builtInEffects(t, media).map((resource) =>
      as(resource, { kind: "effect", item: resource.data } as ResourceItem),
    );
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- effectsOf only reads t
  const effects = useMemo(() => effectsOf("picture"), [t]);
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- effectsOf only reads t
  const soundEffects = useMemo(() => effectsOf("sound"), [t]);
  const own = useMemo(
    () => (project ? projectResources(project, project.manifest.id).map(inCatalog) : []),
    [project],
  );
  const references = useMemo(
    () => (project && withMissing ? missingIn(project) : []),
    [project, withMissing],
  );
  const gone = useMemo(
    () => [
      ...own.filter(
        ({ data }) =>
          data.kind === "project" && data.item.kind === "asset" && missing.has(data.item.id),
      ),
      ...references.map((each) => missingResource(t, each)),
    ],
    [own, missing, references, t],
  );
  const byId = useMemo(
    () =>
      new Map(
        [...transitions, ...fades, ...effects, ...soundEffects, ...own, ...gone].map((resource) => [
          resource.id,
          resource,
        ]),
      ),
    [transitions, fades, effects, soundEffects, own, gone],
  );
  return { transitions, fades, effects, soundEffects, own, gone, byId };
}
