import type { TimelineAction } from "../timeline/actions.ts";
import type { TimelineEditor } from "../timeline/editor.ts";
import type { ActionRegistry } from "../workbench/actions.ts";
import type { LayoutController } from "../workbench/layout.ts";
import type { VoiceRecorder } from "./recorder.ts";

/** How long the preview can be out of sight while panels move. */
const MOVING_MS = 200;

/** R records, as in the sound programs people know. The bar shows on the preview, which opens. */
export function registerVoiceActions(
  actions: ActionRegistry,
  voice: VoiceRecorder,
  timeline: TimelineEditor,
  layout: Pick<LayoutController, "getSnapshot" | "openPanel" | "subscribe">,
): void {
  const add = (id: TimelineAction, key: string, run: () => void, enabled: () => boolean) =>
    actions.register({
      id: `timeline.${id}`,
      title: (t) => t("timeline.command", { action: t(`timeline.action.${id}`) }),
      run,
      keys: [key],
      enabled: () => timeline.model !== undefined && enabled(),
      // With what else goes on the timeline: the menu itself has to fit on a small screen.
      menu: {
        name: "timeline",
        group: "more",
        last: true,
        submenu: { id: "add", title: (t) => t("timeline.submenu.add"), part: "voice" },
        title: (t) => t(`timeline.action.${id}`),
      },
    });
  const isShown = () => layout.getSnapshot().visible.has("preview");
  // In sight already it stays as it is, and the keys go on being for the timeline.
  const show = () => {
    if (!isShown()) layout.openPanel("preview");
  };
  add(
    "recordVoice",
    "r",
    () => {
      show();
      voice.toggle();
    },
    () => true,
  );
  add(
    "retakeVoice",
    "shift+r",
    () => {
      show();
      voice.retake();
    },
    () => voice.getSnapshot().canRetake || voice.getSnapshot().phase === "recording",
  );

  // Nobody is listened to without seeing it: with the preview gone the bar is too, and with it the
  // button that stops. What was said so far goes on the timeline.
  let looking: ReturnType<typeof setTimeout> | undefined;
  layout.subscribe(() => {
    if (isShown() || !voice.getSnapshot().open) return;
    clearTimeout(looking);
    // A panel that moves, or a layout that changes, has it gone for a moment.
    looking = setTimeout(() => {
      if (!isShown()) voice.close();
    }, MOVING_MS);
  });
}
