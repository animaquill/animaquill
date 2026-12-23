import { describe, expect, it } from "vitest";
import { StretchReader } from "./stretch-reader.ts";
import { at, MadeReader, voice, type Made } from "./test-support.ts";

/**
 * How long the table of a sound takes. On the computer of someone who edits, five minutes in stereo
 * are to take 5 seconds at most. That computer does a thousand million multiplications of a loop
 * like those of the search in about a second, so that is what this machine gets measured by: how
 * busy it is with other things then hardly matters.
 */
function thousandMillion(): number {
  const [a, b] = [new Float32Array(1000).fill(0.5), new Float32Array(1000).fill(0.25)];
  const started = performance.now();
  let sum = 0;
  for (let round = 0; round < 250_000; round += 1) {
    for (let index = 0; index < 1000; index += 1) {
      sum += (a[index] as number) * (b[index] as number);
    }
  }
  expect(sum).toBeGreaterThan(0);
  return 4 * (performance.now() - started);
}

describe("the table of five minutes in stereo", () => {
  /** Five minutes of a voice, a little different on the two sides. */
  function long(rate: number): Made {
    const minute = voice(60, rate).channels[0] as Float32Array;
    const left = new Float32Array(5 * minute.length);
    for (let start = 0; start < left.length; start += minute.length) left.set(minute, start);
    const right = left.map((sample, index) => 0.8 * sample + 0.1 * (left[index - 40] ?? 0));
    return { rate, channels: [left, right] };
  }

  it("does not take long", { timeout: 300_000 }, async () => {
    const lines: string[] = [];
    const slow: number[] = [];
    const fast: number[] = [];
    for (const rate of [48_000, 44_100]) {
      const sound = long(rate);
      for (const speed of [0.5, 1.25, 1.5, 2]) {
        const reader = new StretchReader(new MadeReader(sound), at(speed));
        const before = thousandMillion();
        let started = performance.now();
        await reader.prepare(0, 300 / speed);
        const table = performance.now() - started;
        const unit = (before + thousandMillion()) / 2;
        started = performance.now();
        for await (const _ of reader.read(0, 60)) void _;
        const minute = performance.now() - started;
        (speed < 1 ? slow : fast).push(table / unit);
        lines.push(
          `${rate} Hz, ${speed} times: table ${(table / 1000).toFixed(2)} s (${(table / unit).toFixed(1)} units), a minute of samples ${minute.toFixed(0)} ms`,
        );
      }
    }
    console.log(lines.join("\n"));
    // At half the speed there are ten minutes to work out.
    expect(Math.max(...fast)).toBeLessThan(5);
    expect(Math.max(...slow)).toBeLessThan(10);
  });
});
