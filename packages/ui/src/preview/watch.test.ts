import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COMPOSITOR_RULES, CompositorWatch } from "./watch.ts";

function setup() {
  const pings: number[] = [];
  const silent = vi.fn();
  const watch = new CompositorWatch((nonce) => pings.push(nonce), silent);
  return { watch, pings, silent };
}

const visibility = { visibilityState: "visible" };

beforeEach(() => {
  vi.useFakeTimers();
  visibility.visibilityState = "visible";
  vi.stubGlobal("document", visibility);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("watching the compositor", () => {
  it("gives a page that loads time, for a slow network", () => {
    const { silent } = setup();
    vi.advanceTimersByTime(COMPOSITOR_RULES.limitMs.hello - 1000);
    expect(silent).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2000);
    expect(silent).toHaveBeenCalledTimes(1);
    // That one never got going, which is not the same as one that stopped.
    expect(silent).toHaveBeenCalledWith("hello");
  });

  it("says that one that got going stopped while it ran", () => {
    const { watch, silent } = setup();
    watch.ready();
    vi.advanceTimersByTime(COMPOSITOR_RULES.limitMs.running + 1000);
    expect(silent).toHaveBeenCalledWith("running");
  });

  it("asks a running one whether it is there, and is happy with an answer", () => {
    const { watch, pings, silent } = setup();
    watch.ready();
    for (let round = 0; round < 200; round += 1) {
      vi.advanceTimersByTime(200);
      for (const nonce of pings.splice(0)) watch.pong(nonce);
    }
    expect(silent).not.toHaveBeenCalled();
    watch.dispose();
  });

  it("takes a late answer for one, and has no more patience for the next", () => {
    const { watch, pings, silent } = setup();
    watch.ready();
    vi.advanceTimersByTime(COMPOSITOR_RULES.limitMs.running - 1000);
    watch.pong(pings[0] as number);
    vi.advanceTimersByTime(COMPOSITOR_RULES.limitMs.running - 1000);
    expect(silent).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2000);
    expect(silent).toHaveBeenCalledTimes(1);
  });

  it("notices one that stopped answering, once", () => {
    const { watch, silent } = setup();
    watch.ready();
    vi.advanceTimersByTime(COMPOSITOR_RULES.limitMs.running + 1000);
    expect(silent).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60000);
    expect(silent).toHaveBeenCalledTimes(1);
  });

  it("an answer to nothing does not count", () => {
    const { watch, silent } = setup();
    watch.ready();
    for (let round = 0; round < 100; round += 1) {
      vi.advanceTimersByTime(200);
      watch.pong(12345);
    }
    expect(silent).toHaveBeenCalledTimes(1);
  });

  it("does not count while the page is hidden, when the browser holds everything back", () => {
    const { watch, silent } = setup();
    watch.ready();
    visibility.visibilityState = "hidden";
    vi.advanceTimersByTime(60000);
    expect(silent).not.toHaveBeenCalled();
    watch.dispose();
  });

  describe("next to another one that hangs", () => {
    it("has the same said of it where it is quiet too, long before its own limit", () => {
      const { watch, silent } = setup();
      watch.ready();
      vi.advanceTimersByTime(4000);
      watch.othersHang();
      expect(silent).toHaveBeenCalledTimes(1);
      expect(silent).toHaveBeenCalledWith("running");
      watch.othersHang();
      vi.advanceTimersByTime(60000);
      expect(silent).toHaveBeenCalledTimes(1);
    });

    it("goes where it did not say hello yet, which it is not going to", () => {
      const { watch, silent } = setup();
      watch.othersHang();
      expect(silent).toHaveBeenCalledWith("running");
    });

    it("goes on where it answers: it is somewhere else", () => {
      const { watch, pings, silent } = setup();
      watch.ready();
      for (let round = 0; round < 50; round += 1) {
        vi.advanceTimersByTime(200);
        for (const nonce of pings.splice(0)) watch.pong(nonce);
      }
      watch.othersHang();
      expect(silent).not.toHaveBeenCalled();
      watch.dispose();
    });
  });

  it("stops when it is told to", () => {
    const { watch, silent } = setup();
    watch.dispose();
    vi.advanceTimersByTime(120000);
    expect(silent).not.toHaveBeenCalled();
  });
});
