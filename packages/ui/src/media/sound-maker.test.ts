import type { SoundLoad } from "@animaquill/scene";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CompositorProcess, REST_AFTER_HANG_MS } from "../preview/process.ts";
import { SoundMaker } from "./sounds.ts";

type Listener = (event: unknown) => void;

interface FakeFrame {
  readonly contentWindow: { postMessage: ReturnType<typeof vi.fn> };
  readonly setAttribute: () => void;
  readonly remove: ReturnType<typeof vi.fn>;
}

let listeners: Listener[] = [];
/** Those that were put in the page, the last one last. */
let frames: FakeFrame[] = [];

const last = () => frames.at(-1) as FakeFrame;
const answer = (data: unknown, { contentWindow: source } = last()) => {
  for (const listener of listeners) listener({ source, data });
};
const asked = ({ contentWindow } = last()): { type: string; request?: number }[] =>
  contentWindow.postMessage.mock.calls.map(([message]) => message);

const forget = (listener: Listener) => {
  listeners = listeners.filter((known) => known !== listener);
};

beforeEach(() => {
  vi.useFakeTimers();
  listeners = [];
  frames = [];
  vi.stubGlobal(
    "addEventListener",
    (_: string, listener: Listener, options?: { readonly signal?: AbortSignal }) => {
      listeners.push(listener);
      options?.signal?.addEventListener("abort", () => forget(listener));
    },
  );
  vi.stubGlobal("removeEventListener", (_: string, listener: Listener) => forget(listener));
  vi.stubGlobal("document", {
    createElement: (): FakeFrame => ({
      contentWindow: { postMessage: vi.fn() },
      setAttribute: () => {},
      remove: vi.fn(),
    }),
    body: { append: (frame: FakeFrame) => frames.push(frame) },
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const LOAD = {
  limitMs: 60_000,
  channels: 1,
  sampleRate: 48_000,
  seconds: 1,
} as unknown as SoundLoad;

function setup() {
  const process = new CompositorProcess();
  const maker = new SoundMaker({
    url: "/compositor.html",
    setup: () => ({
      origins: [],
      last: undefined,
      compositor: "https://box.example",
      run: false,
    }),
    onRetired: () => {},
    process,
  });
  return { process, run: maker.run(LOAD, () => {}) };
}

/** The compositor of now says hello, and hears what is wanted of it. */
async function comeUp() {
  answer({ type: "ready" });
  await vi.advanceTimersByTimeAsync(0);
}

describe("a sound made by code", () => {
  it("is asked for once its compositor knows where scenes run", async () => {
    const { run } = setup();
    await comeUp();
    expect(asked().map(({ type }) => type)).toEqual(["setup", "sound-make"]);
    answer({ type: "sound-failed", request: asked()[1]?.request, reason: "failed" });
    expect(await run.outcome).toEqual({ ok: false, reason: "failed" });
    expect(listeners).toEqual([]);
  });

  it("says that nothing came of it, and the next one gets a new compositor", async () => {
    const { run } = setup();
    await comeUp();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(await run.outcome).toEqual({ ok: false, reason: "silent" });
    expect(last().remove).toHaveBeenCalled();
  });

  it("starts over when its compositor hangs along with the preview, once", async () => {
    const { process, run } = setup();
    await comeUp();
    process.hangs();
    expect(last().remove).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(REST_AFTER_HANG_MS);
    expect(frames).toHaveLength(2);
    await comeUp();
    expect(asked().map(({ type }) => type)).toEqual(["setup", "sound-make"]);
    process.hangs();
    await vi.advanceTimersByTimeAsync(REST_AFTER_HANG_MS);
    expect(await run.outcome).toEqual({ ok: false, reason: "silent" });
    expect(frames).toHaveLength(2);
  });

  it("does not start over what nobody wants any more", async () => {
    const { process, run } = setup();
    await comeUp();
    run.cancel();
    expect(asked().at(-1)?.type).toBe("sound-cancel");
    process.hangs();
    await vi.advanceTimersByTimeAsync(REST_AFTER_HANG_MS);
    expect(await run.outcome).toBeUndefined();
    expect(frames).toHaveLength(1);
  });
});
