import { pitchOf, StretchReader, type TimeMap } from "../../audio/src/time/index.ts";
import { at, back, chord, MadeReader, readAll, voice } from "../../audio/src/time/test-support.ts";
import { devPageOnly, expect, test } from "./support.ts";

/**
 * Sound at another speed, worked out in a worker from a file: a browser gives the samples that Node
 * does, so that the command line, the preview and the export have the same sound.
 */

test.use({ withProject: false });
devPageOnly("window.aqStretchLab");

interface Lab {
  aqStretchLab: () => Promise<typeof import("../dev/stretch-lab.ts")>;
}

const SECONDS = 45;

const CASES: { name: string; sound: "voice" | "chord"; map: TimeMap; pitch?: number }[] = [
  { name: "speech at 1.25 times", sound: "voice", map: at(1.25) },
  { name: "speech at half the speed", sound: "voice", map: at(0.5) },
  { name: "a chord in stereo from 44.1 kHz", sound: "chord", map: at(1.5) },
  { name: "speech backwards", sound: "voice", map: back(1.5, 40) },
  { name: "a chord, higher", sound: "chord", map: at(0.8), pitch: pitchOf(3) },
];

test("a browser changes the speed of a sound as Node does", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/");
  await page.waitForFunction(() => "aqStretchLab" in window);
  for (const { name, sound, map, pitch = 1 } of CASES) {
    // Across where two blocks of the table meet, for all of these.
    const from = 20 / map.speed - 2;
    const options = { sound, seconds: SECONDS, map, pitch, from, to: from + 4 };
    const there = await page.evaluate(
      async (asked) => (await (window as unknown as Lab).aqStretchLab()).stretched(asked),
      options,
    );
    const made = sound === "voice" ? voice(SECONDS) : chord(SECONDS, 44_100);
    const reader = new StretchReader(new MadeReader(made, sound), map, { pitch });
    const here = await readAll(reader, from, from + 4, made.channels.length);
    let largest = 0;
    let loudest = 0;
    here.forEach((channel, index) => {
      const theirs = there[index] ?? [];
      expect(theirs.length, name).toBe(channel.length);
      channel.forEach((sample, at0) => {
        largest = Math.max(largest, Math.abs(sample - (theirs[at0] ?? Number.NaN)));
        loudest = Math.max(loudest, Math.abs(sample));
      });
    });
    console.log(`${name}: largest difference to Node ${largest}`);
    expect(loudest, name).toBeGreaterThan(0.1);
    expect(largest, name).toBeLessThan(10 ** (-90 / 20));
  }
});

test("the table of five minutes takes a few seconds in a worker", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/");
  await page.waitForFunction(() => "aqStretchLab" in window);
  for (const speed of [1.25, 0.5]) {
    const table = await page.evaluate(
      async (asked) => (await (window as unknown as Lab).aqStretchLab()).tableTime(asked),
      { sound: "chord", seconds: 300, map: at(speed), from: 0, to: 300 / speed } as const,
    );
    // It is 5 seconds at most on the computer of someone who edits; this one may be busy.
    console.log(
      `five minutes in stereo from 44.1 kHz at ${speed} times: table in ${(table / 1000).toFixed(2)} s`,
    );
    expect(table).toBeLessThan(60_000);
  }
});
