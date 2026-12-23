import { mediaAt, type TimeMap } from "@animaquill/core/time-map";
import { describe, expect, it, vi } from "vitest";
import { FASTEST_HEARD } from "./resample.ts";
import { StretchReader } from "./stretch-reader.ts";
import { shapeOf, soundGrid, StretchTable, type TableCache } from "./table.ts";
import {
  at,
  back,
  chord,
  claps,
  knotsOf,
  LoopedReader,
  MadeReader,
  noise,
  readAll,
  same,
  startOf,
  tone,
  voice,
  type Made,
} from "./test-support.ts";
import { WSOLA_VERSION } from "./wsola.ts";

// These go through a minute of sound and more.
vi.setConfig({ testTimeout: 60_000 });

const RATE = 48_000;

/** The frequency of a tone, from where it goes up through 0. */
function frequencyOf(samples: Float32Array): number {
  let first = -1;
  let last = -1;
  let count = -1;
  for (let index = 1; index < samples.length; index += 1) {
    const [a, b] = [samples[index - 1] as number, samples[index] as number];
    if (a >= 0 || b < 0) continue;
    const crossing = index - 1 + a / (a - b);
    if (first < 0) first = crossing;
    last = crossing;
    count += 1;
  }
  return (count * RATE) / (last - first);
}

/** dB of the loudness of a stretch. */
function loudness(samples: Float32Array, from: number, count: number): number {
  let sum = 0;
  for (let index = from; index < from + count; index += 1) sum += (samples[index] as number) ** 2;
  return 10 * Math.log10(sum / count + 1e-12);
}

/** When a clap starts, to a quarter of a millisecond, looking around `near` (in seconds). */
function clapAt(samples: Float32Array, near: number): number {
  const loudest = (from: number, to: number) => {
    let most = 0;
    for (let index = from; index < to; index += 1) {
      most = Math.max(most, Math.abs(samples[index] ?? 0));
    }
    return most;
  };
  const from = Math.round((near - 0.03) * RATE);
  for (let start = from; start < from + 0.06 * RATE; start += 12) {
    if (loudest(start, start + 12) > 0.2) return start / RATE;
  }
  return Number.NaN;
}

const pitchOf = (semitones: number) => 2 ** (semitones / 12);
const lengthOf = (sound: Made) => (sound.channels[0]?.length ?? 0) / sound.rate;

const RAMP = knotsOf([
  { media: 0, speed: 1 },
  { media: 20, speed: 4 },
  { media: 30, speed: 0.5 },
]);
/** As fast as two grains still have all of the sound between them, so that no clap is left out. */
const GENTLE = knotsOf([
  { media: 0, speed: 1 },
  { media: 20, speed: 2.2 },
  { media: 30, speed: 0.6 },
]);
const ramp = (zero = 0): TimeMap => ({
  zero,
  direction: 1,
  speed: 1,
  knots: RAMP,
  start: startOf(RAMP, zero),
});

describe("a sound at another speed", () => {
  const loud = loudness(tone(1000, 1).channels[0] as Float32Array, 0, 960);

  it.each([0.25, 0.5, 0.75, 1.1, 1.25, 1.5, 2, 4, 10])(
    "keeps its pitch and its loudness at %s times",
    async (speed) => {
      const seconds = Math.min(30 / speed, 40);
      const reader = new StretchReader(new MadeReader(tone(1000, 30)), at(speed));
      const [samples] = await readAll(reader, 0, seconds);
      const whole = samples as Float32Array;
      const inside = whole.subarray(4800, whole.length - 9600);
      expect(Math.abs(frequencyOf(inside) / 1000 - 1)).toBeLessThan(0.002);
      let worst = 0;
      for (let start = 0; start + 960 <= inside.length; start += 480) {
        worst = Math.max(worst, Math.abs(loudness(inside, start, 960) - loud));
      }
      expect(worst).toBeLessThan(0.5);
    },
  );

  it("gets higher without getting shorter", async () => {
    for (const speed of [1, 1.5]) {
      const options = { pitch: pitchOf(12) };
      const reader = new StretchReader(new MadeReader(tone(1000, 12)), at(speed), options);
      const seconds = 12 / speed;
      const [samples] = await readAll(reader, 0, seconds + 1);
      const whole = samples as Float32Array;
      const end = seconds * RATE;
      expect(Math.abs(frequencyOf(whole.subarray(4800, end - 4800)) / 2000 - 1)).toBeLessThan(
        0.002,
      );
      expect(loudness(whole, end - 2400, 960)).toBeGreaterThan(-12);
      expect(loudness(whole, end + 1440, 960)).toBeLessThan(-90);
    }
  });

  it("does not fold back what is too high after going up", async () => {
    // 15 kHz goes to 30 kHz, which this rate does not have.
    const reader = new StretchReader(new MadeReader(tone(15_000, 4)), at(1), { pitch: 2 });
    const [samples] = await readAll(reader, 1, 3);
    expect(loudness(samples as Float32Array, 0, 2 * RATE)).toBeLessThan(-60);
  });

  const cases: [string, Made, TimeMap, number][] = [
    ["faster", voice(50), at(1.25), 1],
    ["slower, in stereo, from another rate", chord(45, 44_100), at(0.6), 1],
    ["backwards", voice(50), back(1.5, 48.3), 1],
    ["higher", voice(50, 24_000), at(1.3), pitchOf(3)],
    ["lower and backwards", chord(45), back(0.8, 44), pitchOf(-5)],
    ["at a speed that changes", voice(50), ramp(3.21), 1],
  ];

  it.each(cases)(
    "has the same samples from wherever it starts: %s",
    async (_, sound, map, pitch) => {
      const number = sound.channels.length;
      const table = new StretchTable(new MadeReader(sound), shapeOf(map, pitch));
      const reader = () => new StretchReader(new MadeReader(sound), map, { pitch, table });
      const end = 28;
      const whole = await readAll(reader(), 0, end, number);
      expect(loudness(whole[0] as Float32Array, 0, end * RATE)).toBeGreaterThan(-40);
      // From the middle of things, also where two blocks meet, with a table that starts there.
      for (const [from, to] of [
        [0.001, 0.3],
        [7.777, 9.1],
        [15.9, 16.4],
        [19.991, 27.5],
      ] as const) {
        const first = Math.round(from * RATE);
        const start = first / RATE;
        const alone = new StretchReader(new MadeReader(sound), map, { pitch });
        const part = await readAll(alone, start, to, number);
        const wanted = whole.map((channel) => channel.subarray(first, Math.round(to * RATE)));
        expect(same(part, wanted)).toBe(true);
      }
    },
  );

  it("goes backwards through the same samples", async () => {
    const sound = voice(24);
    const forwards = await readAll(new StretchReader(new MadeReader(sound), at(1.5)), 0, 16);
    // The clock starts at the end of the sound, which is at 16 seconds at this speed.
    const reader = new StretchReader(new MadeReader(sound), back(1.5, 24));
    const backwards = await readAll(reader, 0, 16);
    expect(
      same(
        backwards.map((channel) => channel.toReversed()),
        forwards,
      ),
    ).toBe(true);
  });

  it("does not care where the clock of a clip starts", async () => {
    const sound = voice(40);
    const whole = await readAll(new StretchReader(new MadeReader(sound), at(1.25)), 0, 32);
    // Four seconds later on the clock is five seconds of the sound.
    const late = await readAll(new StretchReader(new MadeReader(sound), at(1.25, 5)), 0, 28);
    expect(
      same(
        late,
        whole.map((channel) => channel.subarray(4 * RATE)),
      ),
    ).toBe(true);
  });

  it("reads each part of the sound about once", async () => {
    const source = new MadeReader(voice(50));
    const reader = new StretchReader(source, at(1.25));
    await reader.prepare(8, 24);
    source.frames = 0;
    for await (const _ of reader.read(8, 24)) void _;
    expect(source.frames / RATE).toBeLessThan(21);
  });
});

describe("an attack", () => {
  it.each([0.5, 0.75, 1.1, 1.25, 1.5, 2])("stays in its place at %s times", async (speed) => {
    const { sound, times } = claps(45);
    const reader = new StretchReader(new MadeReader(sound), at(speed));
    const [samples] = await readAll(reader, 0, 45 / speed);
    const errors = times.map((time) => {
      const wanted = time / speed;
      return Math.abs(clapAt(samples as Float32Array, wanted) - wanted) * 1000;
    });
    expect(errors.length).toBeGreaterThan(70);
    expect(Math.max(...errors)).toBeLessThan(5);
  });

  it("stays in its place where the speed changes", async () => {
    const { sound, times } = claps(40);
    const map: TimeMap = { ...ramp(), knots: GENTLE };
    const reader = new StretchReader(new MadeReader(sound), map);
    const end = 30;
    const [samples] = await readAll(reader, 0, end);
    let checked = 0;
    for (const time of times) {
      // The moment of the clock where the media is there.
      let [low, high] = [0, 60];
      for (let step = 0; step < 50; step += 1) {
        const middle = (low + high) / 2;
        if (mediaAt(map, middle) < time) low = middle;
        else high = middle;
      }
      if (low > end - 0.1) continue;
      checked += 1;
      expect(Math.abs(clapAt(samples as Float32Array, low) - low)).toBeLessThan(0.005);
    }
    expect(checked).toBeGreaterThan(40);
  });

  it.each([
    [3, 0],
    [4, 0],
    [1.5, -12],
    [2, -12],
    [1, -24],
    [1.25, -12],
  ])("is not left out at %s times and %s semitones", async (speed, semitones) => {
    // Going down stretches less than the speed says: here grains leave out half of it and more.
    const { sound, times } = claps(24);
    const options = { pitch: pitchOf(semitones) };
    const reader = new StretchReader(new MadeReader(sound), at(speed), options);
    const [samples] = await readAll(reader, 0, 24 / speed);
    const peaks = times.map((time) => {
      const near = Math.round((time / speed) * RATE);
      const around = (samples as Float32Array).subarray(near - 720, near + 1440);
      return 20 * Math.log10(around.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0));
    });
    const middle = peaks.toSorted((a, b) => a - b)[peaks.length >> 1] as number;
    expect(middle).toBeGreaterThan(-20);
    expect(Math.min(...peaks)).toBeGreaterThan(middle - 10);
  });

  it("is heard once", async () => {
    const { sound, times } = claps(20);
    for (const speed of [0.5, 0.75, 1.25, 2]) {
      const [samples] = await readAll(
        new StretchReader(new MadeReader(sound), at(speed)),
        0,
        20 / speed,
      );
      const whole = samples as Float32Array;
      // A clap is over in 60 ms: from 70 ms after its start on it is as quiet as before it.
      for (const time of times) {
        const start = Math.round((time / speed + 0.07 / Math.min(speed, 1)) * RATE);
        expect(loudness(whole, start, 480)).toBeLessThan(-26);
      }
    }
  });
});

describe("where two blocks meet", () => {
  const steady: [string, Made][] = [
    ["a tone", tone(173.3, 46)],
    ["a chord", chord(46)],
  ];
  it.each(steady)("%s goes on as loud", async (_, sound) => {
    for (const speed of [0.5, 1.25, 2]) {
      const [samples] = await readAll(
        new StretchReader(new MadeReader(sound), at(speed)),
        0,
        lengthOf(sound) / speed,
      );
      const whole = samples as Float32Array;
      const { start } = soundGrid(shapeOf(at(speed), 1));
      for (const block of [1, 2]) {
        const from = start(block) * 480;
        // What a chord does by itself in 20 ms is not from the seam: against the same media.
        const media = sound.channels[0] as Float32Array;
        let worst = 0;
        for (let at0 = from - 4800; at0 < from + 200 * 480; at0 += 480) {
          if (at0 + 3000 > whole.length) break;
          let least = Number.POSITIVE_INFINITY;
          for (let off = -720; off <= 720; off += 60) {
            const from0 = Math.round(at0 * speed) + off;
            if (from0 < 0 || from0 + 960 > media.length) continue;
            const change = Math.abs(loudness(whole, at0, 960) - loudness(media, from0, 960));
            least = Math.min(least, change);
          }
          worst = Math.max(worst, least);
        }
        expect(worst).toBeLessThan(1);
      }
    }
  });

  it("noise and speech go on as loud", async () => {
    for (const sound of [noise(48), voice(48)]) {
      for (const speed of [0.75, 1.25, 1.5]) {
        const map = at(speed);
        const [samples] = await readAll(
          new StretchReader(new MadeReader(sound), map),
          0,
          46 / speed,
        );
        const { start } = soundGrid(shapeOf(map, 1));
        for (const block of [1, 2]) {
          const from = start(block) * 480;
          // Half a second across the seam, against the same half second of the sound.
          for (let at0 = from; at0 < from + 200 * 480; at0 += 12_000) {
            const change =
              loudness(samples as Float32Array, at0, 24_000) -
              loudness(
                sound.channels[0] as Float32Array,
                Math.round(at0 * speed),
                Math.round(24_000 * speed),
              );
            expect(Math.abs(change)).toBeLessThan(1);
          }
        }
      }
    }
  });
});

describe("what is silent", () => {
  it("is faster than a sound can be made out", async () => {
    const reader = new StretchReader(new MadeReader(tone(1000, 40)), at(FASTEST_HEARD + 1));
    const chunks = [];
    for await (const chunk of reader.read(0, 2)) chunks.push(chunk);
    expect(chunks).toEqual([]);
  });

  it("is what goes too fast in between", async () => {
    const knots = knotsOf([
      { media: 2, speed: 1 },
      { media: 30, speed: 40 },
      { media: 60, speed: 40 },
      { media: 62, speed: 1 },
    ]);
    const map: TimeMap = { zero: 0, direction: 1, speed: 1, knots, start: startOf(knots, 0) };
    const [samples] = await readAll(new StretchReader(new MadeReader(tone(440, 80)), map), 0, 8);
    const whole = samples as Float32Array;
    const moment = (media: number) => {
      const knot = knots.find((each) => each.media === media);
      return Math.round(((knot?.clock ?? 0) - (map.start ?? 0)) * RATE);
    };
    expect(loudness(whole, RATE, RATE)).toBeGreaterThan(-12);
    expect(loudness(whole, moment(30), moment(60) - moment(30))).toBeLessThan(-100);
    expect(loudness(whole, moment(62) + 480, RATE)).toBeGreaterThan(-12);
  });

  it("is before the sound and after it, and its start and end are there", async () => {
    const reader = new StretchReader(new MadeReader(tone(500, 3)), at(1.5, -1.5));
    const [samples] = await readAll(reader, 0, 5);
    const whole = samples as Float32Array;
    expect(loudness(whole, 0, RATE - 960)).toBeLessThan(-100);
    expect(loudness(whole, RATE, 960)).toBeGreaterThan(-12);
    expect(loudness(whole, 3 * RATE - 1920, 960)).toBeGreaterThan(-12);
    expect(loudness(whole, 3 * RATE + 960, RATE)).toBeLessThan(-100);
  });

  /** How many channels each chunk of a read has, and up to where they go, in seconds. */
  const chunksOf = async (reader: StretchReader, to: number) => {
    const channels = new Set<number>();
    let end = 0;
    for await (const chunk of reader.read(0, to)) {
      channels.add(chunk.channels.length);
      end = (chunk.start + (chunk.channels[0]?.length ?? 0)) / RATE;
    }
    return { channels: [...channels], end };
  };

  it("does not change how many channels there are", async () => {
    const sound = tone(440, 6, RATE, 2);
    // Before it, all of it, and after it; also where all of it is gone when the reading begins.
    for (const map of [at(1.5, -3), back(1.5, 9)]) {
      const { channels, end } = await chunksOf(new StretchReader(new MadeReader(sound), map), 10);
      expect(channels).toEqual([2]);
      // It is over at 6 seconds, and backwards a chunk can have two.
      expect(end).toBeLessThan(8.5);
    }
    const after = await chunksOf(new StretchReader(new MadeReader(sound), at(1.5, 20)), 3);
    expect(after.channels).toEqual([]);
    const knots = knotsOf([
      { media: 2, speed: 1 },
      { media: 30, speed: 40 },
      { media: 60, speed: 40 },
      { media: 62, speed: 1 },
    ]);
    const map: TimeMap = { zero: 0, direction: 1, speed: 1, knots, start: startOf(knots, 0) };
    const long = new MadeReader(tone(440, 70, RATE, 2));
    const through = await chunksOf(new StretchReader(long, map), 8);
    expect(through.channels).toEqual([2]);
    expect(through.end).toBeGreaterThan(7);
  });

  it("is a sound that has nothing", async () => {
    const [samples] = await readAll(new StretchReader(new MadeReader(tone(500, 0)), at(2)), 0, 1);
    expect(samples?.every((sample) => sample === 0)).toBe(true);
  });
});

describe("a sound that starts over at its end", () => {
  const sound = tone(440, 3, 44_100, 2);

  it.each([
    ["before its beginning", at(1.5, -30), 1],
    ["backwards through its beginning", back(1.25, 8), 1],
    ["backwards and higher", back(0.8, 5), pitchOf(4)],
  ])("goes on without an end: %s", async (_, map, pitch) => {
    const reader = () => new StretchReader(new LoopedReader(sound), map, { pitch });
    const whole = await readAll(reader(), 0, 36, 2);
    for (const channel of whole) {
      for (let start = 0; start < channel.length; start += RATE / 4) {
        expect(loudness(channel, start, RATE / 4)).toBeGreaterThan(-12);
      }
    }
    const cycles = frequencyOf((whole[0] as Float32Array).subarray(0, RATE)) / pitch;
    expect(Math.abs(cycles / 440 - 1)).toBeLessThan(0.005);
    for (const [from, to] of [
      [5.5, 7.25],
      [23, 25],
    ] as const) {
      const wanted = whole.map((channel) => channel.subarray(from * RATE, to * RATE));
      expect(same(await readAll(reader(), from, to, 2), wanted)).toBe(true);
    }
  });
});

describe("the table of a sound", () => {
  /** Keeps tables in memory, and counts. */
  class Kept implements TableCache {
    readonly tables = new Map<string, Int32Array>();
    async get(key: string) {
      return this.tables.get(key);
    }
    async set(key: string, table: Int32Array) {
      this.tables.set(key, table);
    }
  }

  it("is kept by everything that it comes from", () => {
    const keyOf = (source: string, map: TimeMap, pitch = 1, block = 0) =>
      new StretchTable(new MadeReader(tone(1, 0), source), shapeOf(map, pitch)).keyOf(block);
    const other = knotsOf([
      { media: 0, speed: 1 },
      { media: 20, speed: 4 },
      { media: 30.5, speed: 0.5 },
    ]);
    const keys = [
      keyOf("a", at(1.5)),
      keyOf("b", at(1.5)),
      keyOf("a", at(1.25)),
      keyOf("a", at(1.5), 2),
      keyOf("a", at(1.5), 1, 1),
      keyOf("a", ramp()),
      keyOf("a", { ...ramp(), knots: other }),
    ];
    expect(new Set(keys).size).toBe(keys.length);
    // Where a clip starts, and which way it goes, take other samples from the same table.
    expect(keyOf("a", at(1.5, 3))).toBe(keyOf("a", at(1.5)));
    expect(keyOf("a", back(1.5, 3))).toBe(keyOf("a", at(1.5)));
    expect(keyOf("a", ramp(3))).toBe(keyOf("a", ramp()));
    const readers = [at(1.5), at(1.5, 3), back(1.5, 3)].map(
      (map) => new StretchReader(new MadeReader(tone(1, 0)), map).key,
    );
    expect(new Set(readers).size).toBe(3);
  });

  it("changes its key with the version of the search", () => {
    expect(JSON.parse(shapeOf(at(1.5), 1).key)).toEqual([WSOLA_VERSION, 1.5, 1]);
  });

  it("is not worked out again, and gives the same samples", async () => {
    const cache = new Kept();
    const sound = voice(50);
    const first = await readAll(
      new StretchReader(new MadeReader(sound), at(1.25), { cache }),
      14,
      18,
    );
    expect(cache.tables.size).toBeGreaterThan(1);
    const source = new MadeReader(sound);
    const reader = new StretchReader(source, at(1.25), { cache });
    await reader.prepare(14, 18);
    expect(source.frames).toBe(0);
    expect(same(await readAll(reader, 14, 18), first)).toBe(true);
  });

  it("needs only the blocks that a clip touches", async () => {
    const source = new MadeReader(voice(100));
    const reader = new StretchReader(source, at(1.25));
    await reader.prepare(70, 74);
    // One block of 20 seconds and what it reaches over, where the clip is well inside of it.
    expect(source.frames / RATE).toBeLessThan(24);
    expect(reader.ready(70, 74)).toBe(true);
    expect(reader.ready(64.5, 66)).toBe(false);
  });

  it("begins with the block that is wanted first, and stops when told to", async () => {
    const source = new MadeReader(voice(100));
    const reader = new StretchReader(source, at(1.25));
    const abort = new AbortController();
    const work = reader.prepare(0, 80, 68, abort.signal);
    while (!reader.ready(66, 70)) await new Promise((resolve) => setTimeout(resolve, 1));
    expect(reader.ready(2, 4)).toBe(false);
    abort.abort();
    await work;
    expect(reader.ready(0, 80)).toBe(false);
  });
});

describe("a preview before the table is there", () => {
  it.each([
    ["forwards", at(1.25)],
    ["backwards", back(1.25, 50)],
  ])("starts from where it plays: %s", async (_, map) => {
    const source = new MadeReader(tone(1000, 50));
    const reader = new StretchReader(source, map, { missing: "start" });
    const chunks = reader.read(17, 30)[Symbol.asyncIterator]();
    await chunks.next();
    // It has not read a block of 20 seconds for that.
    expect(source.frames / RATE).toBeLessThan(16);
    await chunks.return?.(undefined);
    const [samples] = await readAll(reader, 17, 30);
    expect(Math.abs(frequencyOf(samples as Float32Array) / 1000 - 1)).toBeLessThan(0.002);
    expect(reader.ready(17, 30)).toBe(false);
    // Once the table is there, the same samples as in an export.
    await reader.prepare(17, 30);
    const exported = await readAll(new StretchReader(new MadeReader(tone(1000, 50)), map), 17, 30);
    expect(same(await readAll(reader, 17, 30), exported)).toBe(true);
  });

  it.each([
    ["forwards", at(1.25)],
    ["backwards", back(1.25, 50)],
  ])("goes over to the table once it is there, and nobody hears it: %s", async (_, map) => {
    for (const [sound, isTone] of [
      [tone(1037, 60), true],
      [voice(60), false],
    ] as const) {
      const reader = new StretchReader(new MadeReader(sound), map, { missing: "start" });
      const heard = new Float32Array(25 * RATE);
      let chunks = 0;
      let ready = Number.POSITIVE_INFINITY;
      for await (const chunk of reader.read(10, 35)) {
        heard.set(
          (chunk.channels[0] as Float32Array).subarray(0, heard.length - (chunk.start - 10 * RATE)),
          chunk.start - 10 * RATE,
        );
        chunks += 1;
        if (chunks !== 3) continue;
        // It has begun to play by the time this is done.
        await reader.prepare(10, 35);
        ready = (chunk.start + (chunk.channels[0]?.length ?? 0)) / RATE - 10;
      }
      expect(ready).toBeLessThan(8);
      const [exported] = await readAll(new StretchReader(new MadeReader(sound), map), 10, 35);
      const apart = (from: number, to: number) => {
        let most = 0;
        for (let index = from * RATE; index < to * RATE; index += 1) {
          const by = Math.abs((heard[index] as number) - ((exported as Float32Array)[index] ?? 0));
          most = Math.max(most, by);
        }
        return most;
      };
      // Where it began it is in another phase, and after a while it is the same as in an export.
      expect(apart(0, 1)).toBeGreaterThan(0.01);
      expect(apart(16, 25)).toBe(0);
      if (!isTone) continue;
      let steepest = 0;
      for (let index = 1; index < heard.length; index += 1) {
        const by = Math.abs((heard[index] as number) - (heard[index - 1] as number));
        steepest = Math.max(steepest, by);
      }
      expect(steepest).toBeLessThan(0.5 * 2 * Math.sin((Math.PI * 1037) / RATE) * 1.05);
      expect(Math.abs(frequencyOf(heard) / 1037 - 1)).toBeLessThan(0.002);
    }
  });

  it("does not stop for places that are not there further on", async () => {
    const source = new MadeReader(voice(100));
    const reader = new StretchReader(source, at(1.25), { missing: "start" });
    await reader.prepare(0, 10);
    expect(reader.ready(0, 10)).toBe(true);
    source.frames = 0;
    let most = 0;
    let read = 0;
    for await (const _ of reader.read(0, 60)) {
      most = Math.max(most, source.frames - read);
      read = source.frames;
    }
    // Never a block of 20 seconds between one chunk and the next.
    expect(most / RATE).toBeLessThan(10);
    expect(reader.ready(20, 40)).toBe(false);
  });
});
