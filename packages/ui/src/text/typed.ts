import {
  plannedFonts,
  type ProjectState,
  type RenderLayer,
  type RenderPlan,
  type TextContent,
} from "@animaquill/core";
import { withText, type ShownText } from "@animaquill/render";
import type { PropertyValue } from "@animaquill/schema";
import type { PreviewedValues } from "../properties/writer.ts";

/**
 * What people are typing into a text shows before it is in the project: on top of the plan, in the
 * picture and in what the editor draws over it, as what a drag tries out does.
 */

/** A text as people have it now, and the colors they gave it meanwhile. */
export interface Typed {
  readonly content: TextContent;
  readonly values: ReadonlyMap<string, PropertyValue | undefined>;
}

/** By clip. The same object for as long as nothing of it changes. */
export type TypedTexts = ReadonlyMap<string, Typed>;

export const NOTHING_TYPED: TypedTexts = new Map();

const FONTS = ["text.font", "text.second.font"];

/**
 * What a layer shows while its text is typed: the text as it is so far, all of it there. One that
 * comes in letter by letter would not show what is typed at its start.
 */
export function shownTextOf(
  state: Pick<ProjectState, "assets">,
  layer: RenderLayer,
  { content }: Typed,
): ShownText | undefined {
  const { source, channels } = layer;
  if (source.kind !== "text") return undefined;
  const names = FONTS.flatMap((path) => {
    const channel = channels[path];
    return channel?.kind === "still" ? [[path, channel.value] as const] : [];
  });
  const fonts = plannedFonts(state, Object.fromEntries(names), content);
  // Without the motions of its characters: it stands as it does once it has come, and where the
  // caret has them.
  const { kind, maxWidth, pictureWidth } = source;
  return { source: { kind, maxWidth, pictureWidth, ...content, fonts, popped: 0 } };
}

/**
 * What a layer says while people drag by how much its words pop: one of them is all the way up. By
 * itself it only is for a moment, and they would see nothing of what they do.
 */
export function poppedTextOf({ source, enter, exit }: RenderLayer): ShownText | undefined {
  if (source.kind !== "text" || !source.words) return undefined;
  return { source: { ...source, popped: 1 }, ...(enter && { enter }), ...(exit && { exit }) };
}

/** What a layer says without anything typed, to go back to. */
export function settledTextOf({ source, enter, exit }: RenderLayer): ShownText | undefined {
  if (source.kind !== "text") return undefined;
  return { source, ...(enter && { enter }), ...(exit && { exit }) };
}

/** A plan with what is typed in it. */
export function withTyped(
  state: Pick<ProjectState, "assets">,
  plan: RenderPlan,
  typed: TypedTexts,
): RenderPlan {
  if (typed.size === 0) return plan;
  const layers = plan.layers.map((layer) => {
    const own = typed.get(layer.id);
    const text = own && shownTextOf(state, layer, own);
    return text ? withText(layer, text) : layer;
  });
  return { ...plan, layers };
}

const merged = new WeakMap<PreviewedValues, { typed: TypedTexts; values: PreviewedValues }>();

/** What shows on top of the properties: the colors of what is typed, and over them what is tried. */
export function withTypedValues(previewed: PreviewedValues, typed: TypedTexts): PreviewedValues {
  if ([...typed.values()].every(({ values }) => values.size === 0)) return previewed;
  const before = merged.get(previewed);
  if (before?.typed === typed) return before.values;
  const values = new Map(previewed);
  for (const [clip, own] of typed) {
    if (own.values.size > 0)
      values.set(clip, new Map([...own.values, ...(values.get(clip) ?? [])]));
  }
  merged.set(previewed, { typed, values });
  return values;
}
