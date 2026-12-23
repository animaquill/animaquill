import { entryOf, pathOfObject, type ObjectRef, type Path } from "@animaquill/core";
import type { PropertyValue } from "@animaquill/schema";
import { failed, objectText, type Call } from "./context.ts";
import { shortText } from "./changes.ts";
import { previewStore } from "./approve.ts";
import type { ToolResult } from "./types.ts";

/**
 * Values people try in the editor before they save them: they see them in the picture, and the
 * project has none of them. AI hears which ones where it reads what they are about, and leaves
 * those properties to the user: what one side writes would be gone once the other saves.
 */
export interface TriedValue {
  readonly timeline: string;
  readonly clip: string;
  readonly path: string;
  /** Nothing for a property that goes back to having no value of its own. */
  readonly value: PropertyValue | undefined;
}

/** How many tried values a line names. */
const MAX_NAMED = 20;

const clipRef = ({ timeline, clip }: TriedValue): ObjectRef => ({
  kind: "clip",
  id: clip,
  timeline,
});

const inWords = (call: Call, tried: readonly TriedValue[]): string => {
  const state = call.store.getState();
  const named = tried
    .slice(0, MAX_NAMED)
    .map((each) => `${objectText(state, clipRef(each))} ${each.path}=${shortText(each.value)}`);
  const more = tried.length > MAX_NAMED ? ` | and ${tried.length - MAX_NAMED} more` : "";
  return `${named.join(" | ")}${more}`;
};

/** What the user tries on what a result shows, as a line of it; nothing where they try nothing. */
export function triedLines(call: Call, among: (tried: TriedValue) => boolean): readonly string[] {
  const tried = (call.host.trying?.() ?? []).filter(among);
  return tried.length === 0
    ? []
    : [
        `the user is trying these values in the editor, not saved, so they are not in the project: ${inWords(call, tried)}`,
      ];
}

/** Whether writing a path changes a property people try: the property, in it, or all of them. */
function writes(path: Path, tried: TriedValue): boolean {
  const clip = pathOfObject(clipRef(tried));
  const property = [...clip, "properties", tried.path];
  if (path.length <= clip.length) return false;
  const length = Math.min(path.length, property.length);
  for (let index = 0; index < length; index += 1) if (path[index] !== property[index]) return false;
  return true;
}

/**
 * Why a change is not made: it writes a property the user is trying another value of. Where it
 * writes is found by running it on a store that writes nothing, and only while they try something.
 */
export async function triedResult(
  call: Call,
  run: (call: Call) => ToolResult | Promise<ToolResult>,
): Promise<ToolResult | undefined> {
  const all = call.host.trying?.() ?? [];
  const state = call.store.getState();
  const tried = all.filter(({ timeline, clip }) => {
    const on = entryOf(state.timelines, timeline);
    return on !== undefined && entryOf(on.clips, clip) !== undefined;
  });
  if (tried.length === 0) return undefined;
  const preview = previewStore(call.store);
  // What fails here fails without the preview too, and says why there.
  if ((await run({ ...call, store: preview.store, preview: true })).isError) return undefined;
  const paths = preview.found.flatMap(({ patches }) => patches.map(({ path }) => path));
  const met = tried.filter((each) => paths.some((path) => writes(path, each)));
  if (met.length === 0) return undefined;
  const them = met.length === 1 ? "this value" : "these values";
  return failed(
    `error busy: the user is trying ${them} in the editor right now, not saved yet, so this change was not made: ${inWords(call, met)}. Once the user saved or dropped them, read them again before deciding whether to change them: the user may have just chosen those values. Other properties can be changed meanwhile. Nothing was written.`,
    { trying: met.map(({ timeline, clip, path }) => ({ timeline, clip, path })) },
  );
}
