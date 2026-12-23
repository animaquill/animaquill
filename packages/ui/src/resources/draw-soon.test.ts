import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { drawSoon } from "./draw-soon.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("draws one at a time in their order, goes on after one that fails, and calls them off", () => {
  const errors: unknown[] = [];
  const drawn: string[] = [];
  const draw = (name: string) => () => drawn.push(name) > 0;
  drawSoon(draw("a"));
  const off = drawSoon(draw("b"));
  drawSoon(() => {
    throw new Error("no");
  });
  drawSoon(draw("c"));
  expect(drawn).toEqual([]);
  vi.advanceTimersToNextTimer();
  expect(drawn).toEqual(["a"]);
  off();
  try {
    vi.runAllTimers();
  } catch (error) {
    errors.push(error);
    vi.runAllTimers();
  }
  expect(errors).toHaveLength(1);
  expect(drawn).toEqual(["a", "c"]);
});

it("asks one that is not ready again after a while, and lets the others go first", () => {
  const drawn: string[] = [];
  let ready = false;
  const slow = () => {
    drawn.push(ready ? "slow" : "not yet");
    return ready || ("later" as const);
  };
  const off = drawSoon(slow);
  drawSoon(() => drawn.push("quick") > 0);
  vi.advanceTimersByTime(30);
  expect(drawn).toEqual(["not yet", "quick"]);
  ready = true;
  vi.advanceTimersByTime(100);
  expect(drawn).toEqual(["not yet", "quick", "slow"]);
  vi.advanceTimersByTime(1000);
  expect(drawn).toHaveLength(3);
  // Called off while it rests, it does not come back.
  off();
  ready = false;
  const other = drawSoon(slow);
  vi.advanceTimersByTime(30);
  other();
  vi.advanceTimersByTime(1000);
  expect(drawn).toHaveLength(4);
});
