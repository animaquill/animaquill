import { describe, expect, it } from "vitest";
import { percentOf, waitText, type ShownJob } from "./job-text.ts";

const t = ((key: string, { pass, percent }: { pass?: number; percent?: number } = {}) =>
  [key, pass, percent].filter((each) => each !== undefined).join(" ")) as never;
const job: ShownJob = { done: 50, total: 200, stopping: false, paused: false };

describe("how far an export is, in words", () => {
  it("is only all of it once all of it is there", () => {
    expect(percentOf(job)).toBe(25);
    expect(percentOf({ done: 1999, total: 2000 })).toBe(99);
    expect(percentOf({ done: 0, total: 0 })).toBe(0);
  });

  it("says what it waits for, the one that matters most first", () => {
    expect(waitText(t, job)).toBeUndefined();
    const measuring = { done: 0.456, pass: 1 };
    expect(waitText(t, { ...job, measuring })).toBe("export.video.measuring 45");
    // It starts over then, and says so.
    const again = { ...job, measuring: { ...measuring, pass: 2 } };
    expect(waitText(t, again)).toBe("export.video.measuringAgain 2 45");
    expect(waitText(t, { ...job, hidden: true })).toBe("export.queue.status.hidden");
    expect(waitText(t, { ...job, writing: true })).toBe("export.video.writing 0");
    expect(waitText(t, { ...job, writing: true, written: 0.25 })).toBe("export.video.writing 25");
    expect(waitText(t, { ...job, hidden: true, stopping: true })).toBe("export.video.stopping");
  });
});
