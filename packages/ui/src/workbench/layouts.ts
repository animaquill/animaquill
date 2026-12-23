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
 * The layouts that come with the editor, the first for who has none yet. They also name panels that
 * are not there yet: history, notes, music, recording, versions and the terminal, which are
 * placeholders. Each shows up in its place once it is ready, see `LayoutController`. Transitions,
 * fades and effects are in the assets, under what comes with the editor; panels of their own open
 * from the view menu.
 */
export const layouts: readonly LayoutPreset[] = [
  {
    // Named for AI alone once: people's arrangements of it are kept by this id.
    id: "ai",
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
                  ...left("assets", "properties", "history", "notes"),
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
        row(
          [22, left("assets")],
          [52, top("preview", "music", "recording", "versions")],
          [26, right("properties", "chat", "history", "notes")],
        ),
      ],
      [40, left("timeline", "keyframes", "problems", "terminal")],
    ),
  },
  {
    id: "animate",
    title: (t) => t("layout.animate"),
    // The preview and the code side by side, to see a change while making it.
    layout: column(
      [
        50,
        row(
          [21, left("assets")],
          [28, top("preview")],
          [28, top("code")],
          [23, right("properties", "chat", "history")],
        ),
      ],
      [50, left("keyframes", "timeline", "problems")],
    ),
  },
  {
    id: "audio",
    title: (t) => t("layout.audio"),
    layout: column(
      [
        55,
        row(
          [18, left("assets")],
          [36, top("music", "recording", "preview")],
          // The faders and meters stay in sight beside what a selected track shows.
          [26, right("mixer")],
          [20, right("properties", "history")],
        ),
      ],
      [45, left("timeline", "keyframes", "problems")],
    ),
  },
];
