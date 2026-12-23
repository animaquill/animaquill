import type { LayoutController } from "./layout.ts";

/** What the timeline says of what is selected. */
export interface SelectionSource {
  subscribe(listener: () => void): () => void;
  /** Hears when people select clips, also the ones that were selected already. */
  subscribeChoices(listener: () => void): () => void;
  getSnapshot(): { readonly selection: ReadonlySet<string> };
}

/** Where people pick clips: selected from anywhere else, they are busy with something there. */
const PICKED_IN: readonly (string | undefined)[] = ["timeline", "keyframes", "preview"];

/**
 * Where the properties share a group with the assets, a clip people pick brings them up there, and
 * picking nothing brings back what was there before. Clips that come in selected, from the assets
 * people are dragging or from AI, leave it alone, until people click them.
 */
export function followSelection(
  timeline: SelectionSource,
  layout: Pick<LayoutController, "getSnapshot" | "swapPanel">,
  // Which panel people are in is known only after the click that picks the clip went all the way.
  later: (run: () => void) => void = (run) => void setTimeout(run),
): () => void {
  let picked = timeline.getSnapshot().selection;
  /** What the properties took the place of. */
  let before: string | undefined;
  const isSame = (one: ReadonlySet<string>, other: ReadonlySet<string>) =>
    one === other || (one.size === other.size && [...one].every((clip) => other.has(clip)));
  const bringUp = () => {
    if (timeline.getSnapshot().selection.size === 0) return;
    if (!PICKED_IN.includes(layout.getSnapshot().active)) return;
    const shown = layout.swapPanel("properties", "assets");
    if (shown !== undefined) before = shown;
  };
  const stops = [
    timeline.subscribe(() => {
      const { selection } = timeline.getSnapshot();
      if (isSame(picked, selection)) return;
      picked = selection;
      if (selection.size > 0) return later(bringUp);
      if (before !== undefined && layout.getSnapshot().visible.has("properties"))
        layout.swapPanel(before, "properties");
      before = undefined;
    }),
    timeline.subscribeChoices(() => later(bringUp)),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}
