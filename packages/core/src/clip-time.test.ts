import {
  ZERO,
  compare,
  formatTime,
  parseTime,
  type ClipTime,
  type PropertyValue,
} from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import {
  clockAt,
  clockMoment,
  clockRange,
  mapOfTime,
  mediaAt,
  mediaMoment,
  mostRate,
  rateAt,
  retimedClock,
  retimedValue,
  settledTime,
  stretchOf,
} from "./clip-time.ts";
import type { ClipState, ProjectState } from "./model.ts";
import { randomFrom } from "./fuzz-support.ts";
import { positionOfFrame, scenePositionOf } from "./time-map.ts";
import { momentOfSceneFrame, scenePositionAt } from "./view.ts";

const CURVE: ClipTime = {
  speed: [
    { at: "2", speed: 1 },
    { at: "4", speed: 4 },
    { at: "4", speed: 0.5 },
    { at: "6", speed: 2 },
  ],
  zero: "1",
};
const TIMES: readonly ClipTime[] = [
  { speed: 2 },
  { speed: 0.333333, zero: "7.5" },
  { speed: 1.25, reverse: true, zero: "20" },
  CURVE,
  { ...CURVE, reverse: true, zero: "9" },
];

const state = (duration: string | undefined): ProjectState =>
  ({
    assets: { film: { kind: "video", ...(duration && { info: { duration } }) } },
  }) as unknown as ProjectState;
const clip = (more: object): ClipState =>
  ({
    id: "c",
    start: "0",
    duration: "1",
    source: { kind: "video", media: { asset: "film" } },
    ...more,
  }) as unknown as ClipState;

describe("the media time of a clip", () => {
  it("goes back to the clock it came from, at any speed", () => {
    for (const time of TIMES) {
      const map = mapOfTime(time);
      for (let clock = -3; clock < 12; clock += 0.0371) {
        expect(clockAt(map, mediaAt(map, clock))).toBeCloseTo(clock, 9);
      }
    }
  });

  it("goes as fast as the speed says on the way", () => {
    for (const time of TIMES) {
      const map = mapOfTime(time);
      for (let clock = -1; clock < 8; clock += 0.173) {
        const step = 1e-6;
        const slope = (mediaAt(map, clock + step) - mediaAt(map, clock - step)) / (2 * step);
        // Right at a jump of the speed there are two.
        if (Math.abs(slope - rateAt(map, clock)) > 1e-3) {
          expect(Math.abs(mediaAt(map, clock) - 4)).toBeLessThan(1e-4);
        }
      }
      expect(mostRate(map, -1, 8)).toBeGreaterThanOrEqual(Math.abs(rateAt(map, 3)));
    }
    expect(mostRate(mapOfTime(CURVE), 0, 10)).toBe(4);
  });

  it("is the same exactly as in floats", () => {
    const random = randomFrom(3);
    for (const time of TIMES) {
      const map = mapOfTime(time);
      for (let round = 0; round < 50; round += 1) {
        const clock = parseTime(`${random.int(300)}/30`);
        const moment = mediaMoment(time, clock);
        expect(Number(moment.n) / Number(moment.d)).toBeCloseTo(
          mediaAt(map, Number(clock.n) / Number(clock.d)),
          5,
        );
        const back = clockMoment(time, moment)!;
        expect(Number(back.n) / Number(back.d)).toBeCloseTo(Number(clock.n) / Number(clock.d), 5);
        if (typeof time.speed === "number") expect(compare(back, clock)).toBe(0);
      }
    }
  });

  it("stands still at speed 0", () => {
    const still = mapOfTime({ speed: 0, zero: "3.2" });
    expect([mediaAt(still, 0), mediaAt(still, 50), rateAt(still, 1)]).toEqual([3.2, 3.2, 0]);
    expect(clockAt(still, 3.2)).toBeUndefined();
  });
});

describe("the clock range of a clip", () => {
  it("is where the media is, exactly, also before zero", () => {
    const range = (time: ClipTime | undefined, duration?: string) => {
      const { from, to } = clockRange(state(duration), clip({ ...(time && { time }) }));
      return [from && formatTime(from), to && formatTime(to)];
    };
    expect(range(undefined, "10")).toEqual(["0", "10"]);
    expect(range(undefined)).toEqual(["0", undefined]);
    expect(range({ speed: 2 }, "10")).toEqual(["0", "5"]);
    expect(range({ speed: 3, zero: "1" }, "10")).toEqual(["-1/3", "3"]);
    expect(range({ speed: 2, reverse: true, zero: "8" }, "10")).toEqual(["-1", "4"]);
    expect(range({ speed: 0, zero: "3" }, "10")).toEqual([undefined, undefined]);
  });

  it("is inside of the media with a curve, by a microsecond at most", () => {
    const { from, to } = clockRange(state("9.7"), clip({ time: CURVE }));
    for (const [edge, media] of [
      [from!, 0],
      [to!, 9.7],
    ] as const) {
      const at = mediaAt(mapOfTime(CURVE), Number(edge.n) / Number(edge.d));
      expect(Math.abs(at - media)).toBeLessThan(5e-6);
      expect(media === 0 ? at >= -1e-9 : at <= media + 1e-9).toBe(true);
    }
  });

  it("has no ends for what looks the same all the time", () => {
    expect(clockRange(state("10"), clip({ source: { kind: "color", color: "#000000" } }))).toEqual(
      {},
    );
  });
});

describe("a property at another speed", () => {
  const value: PropertyValue = {
    keys: [
      { time: "1", value: 0, interp: "bezier", out: [0.42, 0] },
      { time: "7/3", value: 1, in: [0.58, 1] },
    ],
    modifiers: [{ type: "noise", amount: 1, frequency: 3, seed: 4 }],
  };

  it("has its keys where the clip shows the same, and shakes along", () => {
    const fast = retimedValue("opacity", value, undefined, { speed: 2 });
    expect(fast).toMatchObject({
      keys: [{ time: "0.5" }, { time: "7/6" }],
      modifiers: [{ frequency: 6 }],
    });
  });

  it("is what it was once it is back, whatever was in between", () => {
    const speeds = [0.1, 0.333333, 0.7, 1.1, 1.25, 3, 7.77, 100];
    for (const speed of speeds) {
      for (const other of speeds) {
        const there = retimedValue("opacity", value, { speed }, { speed: other });
        expect(retimedValue("opacity", there, { speed: other }, { speed })).toEqual(value);
      }
    }
  });

  it("turns around with the clip inside of what it shows, and only there", () => {
    const to: ClipTime = { speed: 1, reverse: true, zero: "4" };
    expect(retimedValue("param.x", value, undefined, to)).toMatchObject({
      keys: [
        { time: "5/3", value: 1 },
        { time: "3", value: 0 },
      ],
    });
    expect(retimedValue("opacity", value, undefined, to)).toEqual(value);
  });

  it("keeps keys apart with a curve", () => {
    const close: PropertyValue = {
      keys: ["1", "1.000001", "1.000002"].map((time, index) => ({ time, value: index })),
    };
    const next = retimedValue("opacity", close, undefined, {
      speed: [
        { at: "0", speed: 90 },
        { at: "1", speed: 100 },
      ],
    });
    const times = (next as { keys: { time: string }[] }).keys.map(({ time }) => parseTime(time));
    for (let index = 1; index < times.length; index += 1) {
      expect(compare(times[index]!, times[index - 1]!)).toBeGreaterThan(0);
    }
  });

  it("says how much longer things take, and where a moment goes", () => {
    expect(formatTime(stretchOf(undefined, { speed: 4 })!)).toBe("0.25");
    expect(stretchOf(undefined, CURVE)).toBeUndefined();
    expect(formatTime(retimedClock(parseTime("6"), undefined, { speed: 4, zero: "2" }))).toBe("1");
    expect(compare(retimedClock(ZERO, undefined, { speed: 0 }), ZERO)).toBe(0);
  });
});

describe("a time as it gets saved", () => {
  it("is nothing where it says nothing", () => {
    expect(settledTime({ speed: 1 })).toBeUndefined();
    expect(settledTime({ speed: 1, zero: "0" })).toBeUndefined();
    expect(settledTime({ speed: 2, zero: "0/1" })).toEqual({ speed: 2 });
    expect(settledTime({ speed: 1, zero: "1" })).toEqual({ speed: 1, zero: "1" });
  });
});

describe("where a scene is", () => {
  const fps = { num: 30, den: 1 };

  it("is on whole frames at its own speed, and in between with another", () => {
    expect(scenePositionOf(undefined, 0.5 + 1e-9, fps)).toBe(15);
    expect(scenePositionOf(mapOfTime({ speed: 0.5 }), 1 / 30, fps)).toBe(0.5);
    expect(scenePositionOf(mapOfTime({ speed: 2 }), 7 / 30, fps)).toBe(14);
    expect(scenePositionOf(mapOfTime({ speed: 2 }), -1, fps)).toBe(0);
  });

  it("is the frame before that moment when it goes backwards", () => {
    const map = mapOfTime({ speed: 1, reverse: true, zero: "1" });
    expect([0, 1, 29].map((frame) => scenePositionOf(map, frame / 30, fps))).toEqual([29, 28, 0]);
  });

  it("is the same whoever counts the frames", () => {
    const rate = { num: 30000, den: 1001 };
    const time = { map: mapOfTime({ speed: 0.7, zero: "1.3" }), clock: 0.4 };
    for (let frame = 0; frame < 300; frame += 1) {
      const position = positionOfFrame(time, frame, rate);
      expect(position).toBeCloseTo(
        ((1.3 + 0.7 * (0.4 + (frame * 1001) / 30000)) * 30000) / 1001,
        5,
      );
    }
  });
});

describe("when a scene was on a frame of its own", () => {
  it("is found at any speed, for what went wrong on that frame", () => {
    const fps = { num: 30, den: 1 };
    const layer = { start: 10, offset: 2 };
    expect(momentOfSceneFrame(layer, 90, fps)).toBeCloseTo(11, 9);
    // Twice as fast it is at its third second after one and a half on the clock of the clip.
    const time = mapOfTime({ speed: 2 });
    const fast = { start: 10, offset: 1, time };
    expect(momentOfSceneFrame(fast, 90, fps)).toBeCloseTo(10.5, 9);
    expect(scenePositionAt(fast, 10.5, fps)).toBe(90);
    // Over again every four seconds, from its third one on: its second is only there the next time.
    const again = { start: 10, offset: 3, time: { ...mapOfTime({ speed: 1 }), loop: 4 } };
    expect(momentOfSceneFrame(again, 90, fps)).toBeCloseTo(10, 9);
    expect(momentOfSceneFrame(again, 30, fps)).toBeCloseTo(12, 9);
    expect(scenePositionAt(again, 12, fps)).toBe(30);
  });
});
