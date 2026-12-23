import { describe, expect, it } from "vitest";
import { percentOf, waitText, type ShownJob } from "./job-text.ts";

const t = ((key: string, options?: { percent?: number }) =>
  options?.percent === undefined ? key : `${key} ${options.percent}`) as never;
const job: ShownJob = { done: 50, total: 200, stopping: false, paused: false };

describe("how far an export is, in words", () => {
  it("is only all of it once all of it is there", () => {
    expect(percentOf(job)).toBe(25);
    expect(percentOf({ done: 1999, total: 2000 })).toBe(99);
    expect(percentOf({ done: 0, total: 0 })).toBe(0);
  });

  it("says what it waits for, the one that matters most first", () => {
    expect(waitText(t, job)).toBeUndefined();
    expect(waitText(t, { ...job, measuring: 0.456 })).toBe("export.video.measuring 45");
    expect(waitText(t, { ...job, hidden: true })).toBe("export.queue.status.hidden");
    expect(waitText(t, { ...job, writing: true })).toBe("export.video.writing 0");
    expect(waitText(t, { ...job, writing: true, written: 0.25 })).toBe("export.video.writing 25");
    expect(waitText(t, { ...job, hidden: true, stopping: true })).toBe("export.video.stopping");
  });
});
