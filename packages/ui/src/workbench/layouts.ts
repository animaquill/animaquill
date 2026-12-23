import type { LayoutNode, LayoutPreset, LayoutTabs, TabStrip } from "./layout.ts";

type Child = readonly [share: number, node: LayoutNode];

const row = (...children: Child[]): LayoutNode => ({ kind: "split", direction: "row", children });
const column = (...children: Child[]): LayoutNode => ({
  kind: "split",
  direction: "column",
  children,
});
const tabs =
  (strip: TabStrip, pinned = false) =>
  (...panels: string[]): LayoutTabs => ({ kind: "tabs", panels, strip, pinned });
const top = tabs("top");
const left = tabs("left");
const right = tabs("right");

/**
 * The layouts that come with the editor, the first for who has none yet. Transitions, fades and
 * effects are in the assets, under what comes with the editor; panels of their own open from the
 * view menu.
 */
export const layouts: readonly LayoutPreset[] = [
  {
    id: "create",
    title: (t) => t("layout.create"),
    // The chat has the whole right side, and nothing goes in front of it. What people pick from and
    // what they set about it take turns on the left, see `followSelection`.
    layout: row(
      [
        75,
        column(
          [
            60,
            row(
              [
                29,
                {
                  ...left("assets", "text", "properties"),
                  foldsNarrow: true,
                },
              ],
              [71, top("preview")],
            ),
          ],
          [40, left("timeline", "keyframes", "problems")],
        ),
      ],
      [25, right("chat")],
    ),
  },
  {
    id: "edit",
    title: (t) => t("layout.edit"),
    layout: column(
      [
        60,
        row([22, left("assets", "text")], [52, top("preview")], [26, right("properties", "chat")]),
      ],
      [40, left("timeline", "keyframes", "problems")],
    ),
  },
  {
    id: "animate",
    title: (t) => t("layout.animate"),
    // The code of a scene opens beside the preview once people ask for it: until then a tab for it
    // would only take room from the picture.
    layout: column(
      [
        50,
        row([22, left("assets", "text")], [52, top("preview")], [26, right("properties", "chat")]),
      ],
      [50, left("keyframes", "timeline", "problems")],
    ),
  },
  {
    id: "audio",
    title: (t) => t("layout.audio"),
    layout: column(
      [
        48,
        row(
          [18, { ...left("assets"), foldsNarrow: true }],
          [36, top("preview")],
          // The faders and meters stay in sight beside what a selected track shows.
          [26, right("mixer")],
          [20, right("properties")],
        ),
      ],
      [52, left("timeline", "keyframes", "problems")],
    ),
  },
];
