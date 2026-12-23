import { describe, expect, it } from "vitest";
import { LevelWatch } from "./level.ts";
import { microphoneProblem } from "./microphone.ts";
import { DEFAULT_VOICE, parseVoice } from "./settings.ts";
import { clockName, takeTime } from "./time.ts";

const BLOCK = 0.02;
const level = (decibels: number) => 10 ** (decibels / 20);

describe("how loud the microphone is", () => {
  const after = (seconds: number, decibels: number, watch = new LevelWatch()) => {
    let reading = watch.note(level(decibels), BLOCK);
    for (let time = BLOCK; time < seconds; time += BLOCK)
      reading = watch.note(level(decibels), BLOCK);
    return reading;
  };

  it("says when speech is too quiet or breaks up, and nothing while it is right", () => {
    expect(after(1, -12).word).toBe("good");
    expect(after(1, -35).word).toBe("quiet");
    expect(after(0.1, 0).word).toBe("loud");
  });

  it("does not take a pause for a quiet voice", () => {
    const watch = new LevelWatch();
    after(1, -12, watch);
    expect(after(1, -40, watch).word).toBe("good");
    // Nobody speaks: only the room is there.
    expect(after(5, -58, watch).word).toBe("good");
  });

  it("keeps saying that it broke up for a moment", () => {
    const watch = new LevelWatch();
    after(0.02, 0, watch);
    expect(after(1, -12, watch).word).toBe("loud");
    expect(after(3, -12, watch).word).toBe("good");
  });

  it("says so when nothing comes at all", () => {
    const watch = new LevelWatch();
    let reading = watch.note(0, BLOCK);
    expect(reading.word).toBe("good");
    for (let time = 0; time < 2.5; time += BLOCK) reading = watch.note(0, BLOCK);
    expect(reading.word).toBe("none");
  });
});

describe("why there is no microphone", () => {
  it("follows what browsers throw", () => {
    const error = (name: string, message = "") => new DOMException(message, name);
    expect(microphoneProblem(error("NotAllowedError", "Permission denied"))).toBe("denied");
    expect(microphoneProblem(error("NotAllowedError", "Permission denied by system"))).toBe(
      "system",
    );
    expect(microphoneProblem(error("NotFoundError"))).toBe("none");
    expect(microphoneProblem(error("NotReadableError"))).toBe("busy");
    expect(microphoneProblem(error("AbortError"))).toBe("busy");
    expect(microphoneProblem(error("NotSupportedError", "Not supported"))).toBe("unsupported");
  });
});

describe("how people record", () => {
  it("comes back as it was, and what makes no sense as it is by default", () => {
    const saved = { version: 1, ...DEFAULT_VOICE, device: "a", adjust: 30, countdown: false };
    expect(parseVoice(saved)).toEqual({
      ...DEFAULT_VOICE,
      device: "a",
      adjust: 30,
      countdown: false,
    });
    expect(
      parseVoice({ version: 1, adjust: 9999, autoGainControl: "yes", scriptSpeed: 1 }),
    ).toEqual({ ...DEFAULT_VOICE, adjust: 500, scriptSpeed: 80 });
    expect(parseVoice({ version: 2 })).toBeUndefined();
    // Evening out the level is up to people.
    expect(DEFAULT_VOICE.autoGainControl).toBe(false);
  });
});

it("times and names voices as people read them", () => {
  expect([takeTime(0.9), takeTime(72), takeTime(1805)]).toEqual(["0:00", "1:12", "30:05"]);
  expect(clockName(new Date(2026, 11, 22, 9, 5, 7).getTime())).toBe("2026-12-22 09.05.07");
});
