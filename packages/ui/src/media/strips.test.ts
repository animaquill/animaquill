import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CompositorProcess, REST_AFTER_HANG_MS } from "../preview/process.ts";
import { COMPOSITOR_RULES } from "../preview/watch.ts";
import { NoHiddenCompositor } from "./hidden-compositor.ts";
import { StripMaker } from "./strips.ts";

type Listener = (event: unknown) => void;

interface FakeFrame {
  readonly contentWindow: { postMessage: ReturnType<typeof vi.fn> };
  readonly setAttribute: ReturnType<typeof vi.fn>;
  readonly remove: ReturnType<typeof vi.fn>;
}

let listeners: Listener[] = [];
/** Those that were put in the page, the last one last. */
let frames: FakeFrame[] = [];

const last = () => frames.at(-1) as FakeFrame;

beforeEach(() => {
  listeners = [];
  frames = [];
  vi.stubGlobal("addEventListener", (_: string, listener: Listener) => listeners.push(listener));
  vi.stubGlobal("removeEventListener", (_: string, listener: Listener) => {
    listeners = listeners.filter((known) => known !== listener);
  });
  vi.stubGlobal("document", {
    createElement: (): FakeFrame => ({
      contentWindow: { postMessage: vi.fn() },
      setAttribute: vi.fn(),
      remove: vi.fn(),
    }),
    body: { append: (frame: FakeFrame) => frames.push(frame) },
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** A message that goes off when somebody looks at what is in it. */
function trap(source: unknown, data: unknown) {
  let reads = 0;
  const event = {
    source,
    get data() {
      reads += 1;
      return data;
    },
  };
  return { event, reads: () => reads };
}

const say = (event: unknown) => {
  for (const listener of listeners) listener(event);
};

/** What a compositor says, and what was said to it. */
const answer = (data: unknown, { contentWindow: source } = last()) => say({ source, data });
const asked = ({ contentWindow } = last()): { type: string; request: number }[] =>
  contentWindow.postMessage.mock.calls.map(([message]) => message);

describe("a strip maker waiting for its compositor", () => {
  it("leaves what comes from anybody else unread, because reading builds a message", async () => {
    void new StripMaker("/compositor.html").make(new Blob([]), 8);
    const { event, reads } = trap({}, { type: "ready" });
    say(event);
    expect(reads()).toBe(0);
    expect(listeners).toHaveLength(1);
  });

  it("goes on when its compositor said hello", async () => {
    const maker = new StripMaker("/compositor.html");
    const made = maker.make(new Blob([]), 8);
    answer({ type: "ready" });
    await vi.waitFor(() => expect(asked()).toHaveLength(1));
    const { event, reads } = trap({}, { type: "strip", request: 1, image: undefined });
    say(event);
    expect(reads()).toBe(0);
    answer({ type: "strip", request: 1, image: undefined });
    expect(await made).toBeUndefined();
  });

  it("gives up on one that does not come up, and the next video gets a new one", async () => {
    vi.useFakeTimers();
    const maker = new StripMaker("/compositor.html");
    const failed = maker.make(new Blob([]), 8).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(COMPOSITOR_RULES.limitMs.hello);
    expect(await failed).toBeInstanceOf(NoHiddenCompositor);
    expect(last().remove).toHaveBeenCalled();
    const made = maker.make(new Blob([]), 8);
    expect(frames).toHaveLength(2);
    answer({ type: "ready" });
    await vi.advanceTimersByTimeAsync(0);
    const image = {};
    answer({ type: "strip", request: asked()[0]?.request, image });
    expect(await made).toBe(image);
  });
});

describe("a strip maker whose compositor hangs along with the preview", () => {
  beforeEach(() => vi.useFakeTimers());

  it("takes it away at once, and asks a new one for the same once the process is gone", async () => {
    const process = new CompositorProcess();
    const maker = new StripMaker("/compositor.html", process);
    const made = maker.make(new Blob([]), 8);
    answer({ type: "ready" });
    await vi.advanceTimersByTimeAsync(0);
    expect(asked()).toHaveLength(1);
    process.hangs();
    expect(last().remove).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(REST_AFTER_HANG_MS - 1);
    expect(frames).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(frames).toHaveLength(2);
    answer({ type: "ready" });
    await vi.advanceTimersByTimeAsync(0);
    const image = {};
    answer({ type: "strip", request: asked()[0]?.request, image });
    expect(await made).toBe(image);
  });

  it("does the same for one that did not come up yet", async () => {
    const process = new CompositorProcess();
    const made = new StripMaker("/compositor.html", process).make(new Blob([]), 8);
    process.hangs();
    expect(last().remove).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(REST_AFTER_HANG_MS);
    answer({ type: "ready" });
    await vi.advanceTimersByTimeAsync(0);
    answer({ type: "strip", request: asked()[0]?.request, image: undefined });
    expect(await made).toBeUndefined();
  });

  it("leaves a video alone that was there each time it hung", async () => {
    const process = new CompositorProcess();
    const made = new StripMaker("/compositor.html", process).make(new Blob([]), 8);
    for (let round = 0; round < 3; round += 1) {
      answer({ type: "ready" });
      // oxlint-disable-next-line no-await-in-loop -- one hang after the other
      await vi.advanceTimersByTimeAsync(0);
      process.hangs();
      // oxlint-disable-next-line no-await-in-loop -- see above
      await vi.advanceTimersByTimeAsync(REST_AFTER_HANG_MS);
    }
    expect(await made).toBeUndefined();
    expect(frames).toHaveLength(3);
  });
});
