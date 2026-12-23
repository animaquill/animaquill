import { formatTime, parseTime } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import {
  formatOffset,
  formatTimecode,
  frameAt,
  frameContaining,
  frameRate,
  frameSeconds,
  frameTime,
  parseTimecode,
} from "./frames.ts";

describe("the frame a moment falls in", () => {
  it.each([
    ["0", "30", 0],
    ["1/30", "30", 1],
    ["0.342", "30", 10],
    ["0.35", "30", 10],
    ["0.366", "30", 10],
    ["11/30", "30", 11],
    ["1001/30000", "30000/1001", 1],
    ["0.0333", "30000/1001", 0],
    ["1001/15000", "30000/1001", 2],
  ])("%s at %s is frame %d", (time, fps, frame) => {
    expect(frameContaining(parseTime(time), frameRate(fps))).toBe(frame);
  });

  it("goes down also before zero", () => {
    expect(frameContaining(parseTime("-1/60"), frameRate("30"))).toBe(-1);
    expect(frameContaining(parseTime("-1/30"), frameRate("30"))).toBe(-1);
  });

  it("stays right far into a project", () => {
    const rate = frameRate("30000/1001");
    expect(frameContaining(frameTime(9_000_000, rate), rate)).toBe(9_000_000);
  });
});

describe("frames", () => {
  it("rounds to the nearest frame", () => {
    const rate = frameRate("30");
    expect(frameAt(1, rate)).toBe(30);
    expect(frameAt(1.016, rate)).toBe(30);
    expect(frameAt(1.018, rate)).toBe(31);
  });

  it("gives exact times, also where a float would not", () => {
    expect(formatTime(frameTime(1, frameRate("30000/1001")))).toBe("1001/30000");
    expect(formatTime(frameTime(30, frameRate("30")))).toBe("1");
    expect(formatTime(frameTime(1, frameRate("30")))).toBe("1/30");
  });

  it("goes back and forth without drifting", () => {
    const rate = frameRate("30000/1001");
    for (const frame of [0, 1, 29, 30, 1799, 107_892]) {
      expect(frameAt(frameSeconds(frame, rate), rate)).toBe(frame);
    }
  });
});

describe("how far something moved", () => {
  it.each([
    [0, "0:00/00"],
    [42, "+0:01/12"],
    [-15, "−0:00/15"],
  ])("%d frames is %s", (frames, text) => {
    expect(formatOffset(frames, frameRate("30"))).toBe(text);
  });
});

describe("timecode", () => {
  it.each([
    [0, "30", "0:00/00"],
    [29, "30", "0:00/29"],
    [30, "30", "0:01/00"],
    [3960, "30", "2:12/00"],
    [3989, "30", "2:12/29"],
    [108_000, "30", "1:00:00/00"],
    [111_965, "30", "1:02:12/05"],
    [59, "60", "0:00/59"],
    [24, "24", "0:01/00"],
    [30, "30000/1001", "0:01/00"],
    [125, "120", "0:01/005"],
  ])("frame %i at %s is %s", (frame, fps, text) => {
    expect(formatTimecode(frame, frameRate(fps))).toBe(text);
  });
});

describe("typing a time", () => {
  it.each([
    ["0:01/15", 45],
    ["1/15", 45],
    ["2:12/05", 3965],
    ["2:12", 3960],
    ["1:02:12/05", 111_965],
    ["00:00:01:15", 45],
    ["01:00:00:00", 108_000],
    ["5", 150],
    ["2.5", 75],
    [" 3 ", 90],
  ])("%s is frame %i", (text, frame) => {
    expect(parseTimecode(text, frameRate("30"))).toBe(frame);
  });

  it.each(["", "abc", "1:2:3:4:5", "1:", "-1", "1/", "/5", "1:2:3:4/5"])(
    "%s is no time",
    (text) => {
      expect(parseTimecode(text, frameRate("30"))).toBeUndefined();
    },
  );

  it("reads back what it writes", () => {
    const rate = frameRate("30000/1001");
    expect(parseTimecode(formatTimecode(1234, rate), rate)).toBe(1234);
  });
});
