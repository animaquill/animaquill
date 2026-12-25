import type zhCN from "../i18n/zh-CN.json";
import type { ActionRegistry } from "../workbench/actions.ts";
import type { ObjectFocus } from "./focus.ts";
import type { PositionNudge } from "./nudge.ts";

type OverlayAction = keyof typeof zhCN.overlay.action;

/** How far the keys with Shift go, as arrow keys in a number of the properties do. */
const FAR = 10;

const DIRECTIONS = [
  ["Left", "left", -1, 0],
  ["Right", "right", 1, 0],
  ["Up", "up", 0, -1],
  ["Down", "down", 0, 1],
] as const;

/**
 * Moving what is selected on the picture with keys. The arrows alone move the playhead, and with Alt
 * the clips in time, so these are the ones with Ctrl. Returns the ids of the actions that move.
 */
export function registerOverlayActions(
  actions: ActionRegistry,
  nudge: PositionNudge,
  focus: ObjectFocus,
  hasTimeline: () => boolean,
): ReadonlySet<string> {
  const ids = new Set<string>();
  const add = (id: OverlayAction, x: number, y: number, key: string) => {
    ids.add(`overlay.${id}`);
    actions.register({
      id: `overlay.${id}`,
      title: (t) => t("overlay.command", { action: t(`overlay.action.${id}`) }),
      run: () => nudge.press(x, y),
      keys: [key],
      repeats: true,
      // Also with nothing to move: Cmd+Left is Back in a browser on a Mac.
      enabled: hasTimeline,
      palette: false,
    });
  };
  for (const [name, key, x, y] of DIRECTIONS) add(`move${name}`, x, y, `mod+${key}`);
  for (const [name, key, x, y] of DIRECTIONS) {
    add(`move${name}Far`, x * FAR, y * FAR, `mod+shift+${key}`);
  }
  // Something in a scene cannot be deleted, as code draws it, and its clip must not go instead. On
  // the timeline the key that deletes knows about it as well: `registerTimelineActions`.
  actions.register({
    id: "overlay.reset",
    title: (t) => t("overlay.command", { action: t("overlay.action.reset") }),
    run: () => focus.reset(),
    keys: ["delete", "backspace"],
    scope: "preview",
    enabled: () => focus.canReset,
    palette: false,
  });
  return ids;
}
