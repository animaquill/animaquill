import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TimelineEditor } from "../timeline/editor.ts";
import { ActionRegistry } from "../workbench/actions.ts";
import { Emitter } from "../workbench/emitter.ts";
import type { LayoutController, LayoutSnapshot } from "../workbench/layout.ts";
import { registerVoiceActions } from "./actions.ts";
import type { VoiceRecorder } from "./recorder.ts";

function setup() {
  const emitter = new Emitter();
  const visible = new Set(["preview", "timeline"]);
  const show = (isShown: boolean) => {
    if (isShown) visible.add("preview");
    else visible.delete("preview");
    emitter.emit();
  };
  const layout: Pick<LayoutController, "getSnapshot" | "openPanel" | "subscribe"> = {
    getSnapshot: () => ({ visible }) as unknown as LayoutSnapshot,
    openPanel: vi.fn(() => show(true)),
    subscribe: emitter.subscribe,
  };
  const state = { open: false, phase: "idle", canRetake: true };
  const voice = {
    getSnapshot: () => state,
    toggle: vi.fn(() => void (state.open = true)),
    retake: vi.fn(),
    close: vi.fn(() => void (state.open = false)),
  };
  const actions = new ActionRegistry();
  registerVoiceActions(
    actions,
    voice as unknown as VoiceRecorder,
    { model: {} } as unknown as TimelineEditor,
    layout,
  );
  const run = (id: string) => actions.get(id)?.run();
  return { layout, voice, state, show, run };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("the bar and the preview it is on", () => {
  it("shows the preview before anything is recorded, whether the bar was open or not", () => {
    const { layout, voice, state, show, run } = setup();
    run("timeline.recordVoice");
    expect(layout.openPanel).not.toHaveBeenCalled();
    expect(voice.toggle).toHaveBeenCalledTimes(1);
    for (const open of [false, true]) {
      state.open = open;
      for (const [id, done] of [
        ["timeline.recordVoice", voice.toggle],
        ["timeline.retakeVoice", voice.retake],
      ] as const) {
        show(false);
        vi.mocked(layout.openPanel).mockClear();
        done.mockClear();
        run(id);
        expect(layout.openPanel).toHaveBeenCalledWith("preview");
        expect(done).toHaveBeenCalledTimes(1);
      }
    }
  });

  it("lets go of the microphone with the preview gone, and not while panels only move", () => {
    const { voice, state, show } = setup();
    state.open = true;
    show(false);
    show(true);
    vi.runAllTimers();
    expect(voice.close).not.toHaveBeenCalled();
    show(false);
    vi.runAllTimers();
    expect(voice.close).toHaveBeenCalledTimes(1);
    show(false);
    vi.runAllTimers();
    expect(voice.close).toHaveBeenCalledTimes(1);
  });
});
