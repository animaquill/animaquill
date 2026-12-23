import type { PlannedFont, RenderLayer, RenderPlan, TextSource } from "@animaquill/core";
import { effectOfPath } from "@animaquill/core/view";
import type { ChannelChanges, ContentChanges } from "./index.ts";

/** What changes about a layer without a new plan. */
export interface LayerChanges {
  readonly channels: ChannelChanges;
  /** It is no curve, because it cannot change over time, but it can still be changed. */
  readonly fit?: RenderLayer["fit"];
  /** What the scene of the layer works out itself, as the clip would store it. */
  readonly content?: ContentChanges;
  /** The files that effects take, by the property that says which, by their content. */
  readonly files?: Readonly<Record<string, string | null>>;
  /** What a text is drawn with, where the name of its font changes. */
  readonly fonts?: readonly PlannedFont[];
  readonly text?: ShownText;
}

/**
 * Another text in place of the one of a layer, while people type it: all of what it says, and how it
 * comes and goes, which it does not while they do. The same as the layer had puts it back.
 */
export interface ShownText {
  readonly source: TextSource;
  readonly enter?: RenderLayer["enter"];
  readonly exit?: RenderLayer["exit"];
}

/** What is left of a map after changes. Null takes an entry away. */
function merged<T>(
  before: Readonly<Record<string, T>> | undefined,
  changes: Readonly<Record<string, T | null>>,
): Record<string, T> {
  const entries = Object.entries({ ...before, ...changes });
  return Object.fromEntries(entries.filter(([, value]) => value !== null)) as Record<string, T>;
}

/** The effects of a layer with other files. */
function withFiles(
  effects: NonNullable<RenderLayer["effects"]>,
  files: NonNullable<LayerChanges["files"]>,
): NonNullable<RenderLayer["effects"]> {
  return effects.map((effect) => {
    const own = Object.entries(files).flatMap(([path, file]) => {
      const of = effectOfPath(path);
      return of?.effect === effect.id ? [[of.parameter, file] as const] : [];
    });
    return own.length > 0
      ? { ...effect, files: merged(effect.files, Object.fromEntries(own)) }
      : effect;
  });
}

/** A layer that says something else, see `ShownText`. */
export function withText(layer: RenderLayer, { source, enter, exit }: ShownText): RenderLayer {
  if (layer.source.kind !== "text") return layer;
  const { enter: _enter, exit: _exit, ...rest } = layer;
  return { ...rest, source, ...(enter && { enter }), ...(exit && { exit }) };
}

/** A layer with new curves. Null takes a curve away, so that the default applies again. */
export function layerWith(
  before: RenderLayer,
  { channels, fit, content, files, fonts, text }: LayerChanges,
): RenderLayer {
  const layer = text ? withText(before, text) : before;
  const { source } = layer;
  return {
    ...layer,
    ...(fonts && source.kind === "text" && { source: { ...source, fonts } }),
    ...(fit === undefined ? {} : { fit }),
    channels: merged(layer.channels, channels) as typeof layer.channels,
    // A layer without a scene has nothing that would work it out.
    ...(content && layer.content && { content: merged(layer.content, content) }),
    ...(files && layer.effects && { effects: withFiles(layer.effects, files) }),
  };
}

/** A plan with new curves on one layer. What changes while somebody drags is not worth a new plan. */
export function withChannels(plan: RenderPlan, id: string, changes: LayerChanges): RenderPlan {
  const layers = plan.layers.map((layer) => (layer.id === id ? layerWith(layer, changes) : layer));
  return { ...plan, layers };
}
