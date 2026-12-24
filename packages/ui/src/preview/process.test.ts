import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CompositorProcess, REST_AFTER_HANG_MS } from "./process.ts";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("the process of all compositors", () => {
  it("rests after a hang, until what was in it is gone", () => {
    const process = new CompositorProcess();
    expect(process.restMs).toBe(0);
    process.hangs();
    expect(process.restMs).toBe(REST_AFTER_HANG_MS);
    vi.advanceTimersByTime(REST_AFTER_HANG_MS);
    expect(process.restMs).toBe(0);
  });

  it("takes what is kept in it away at once, and has it back a little later, but not for ever", () => {
    const process = new CompositorProcess();
    const close = vi.fn();
    const open = vi.fn(() => close);
    const end = process.keep(open);
    expect(open).toHaveBeenCalledTimes(1);
    process.hangs();
    expect(close).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledTimes(1);
    // Others hear of the same hang, and say so as well.
    process.hangs();
    expect(close).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(REST_AFTER_HANG_MS);
    expect(open).toHaveBeenCalledTimes(2);
    process.hangs();
    expect(close).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(60_000);
    expect(open).toHaveBeenCalledTimes(2);
    end();
    expect(close).toHaveBeenCalledTimes(2);
  });

  it("does not bring back what ended while it rests", () => {
    const process = new CompositorProcess();
    const open = vi.fn(() => () => {});
    const end = process.keep(open);
    process.hangs();
    end();
    vi.advanceTimersByTime(60_000);
    process.hangs();
    vi.advanceTimersByTime(60_000);
    expect(open).toHaveBeenCalledTimes(1);
  });
});
