import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TimedFrame } from "./cursor.ts";
import { FrameBudget } from "./frame-budget.ts";
import {
  ReverseReader,
  type Copying,
  type KeptFrame,
  type ReverseSource,
} from "./reverse-reader.ts";

const FPS = 30;
const SIZE = 10;

class Handle implements TimedFrame {
  readonly timestamp: number;
  readonly #open: Set<Handle>;
  constructor(timestamp: number, open: Set<Handle>) {
    this.timestamp = timestamp;
    this.#open = open;
    open.add(this);
  }
  close(): void {
    if (!this.#open.delete(this)) throw new Error("Closed twice");
  }
  get closed(): boolean {
    return !this.#open.has(this);
  }
}

class Copy extends Handle implements KeptFrame {
  readonly bytes: number;
  constructor(timestamp: number, open: Set<Handle>, bytes: number) {
    super(timestamp, open);
    this.bytes = bytes;
  }
}

interface FakeOptions {
  readonly gop: number;
  readonly count?: number;
  readonly times?: readonly number[];
  /** Frames that the file says it has and that never come out of the decoder. */
  readonly missing?: ReadonlySet<number>;
  readonly bytes?: (index: number) => number;
}

/** A video with a key frame every `gop` frames, and a count of everything that is open. */
class FakeVideo implements ReverseSource<Handle> {
  readonly times: readonly number[];
  readonly gop: number;
  readonly samplesOpen = new Set<Handle>();
  readonly copiesOpen = new Set<Handle>();
  readonly missing: ReadonlySet<number>;
  readonly bytes: (index: number) => number;
  decoders = 0;
  mostDecoders = 0;
  mostSamples = 0;
  mostCopies = 0;
  decoded = 0;
  reads = 0;
  copies = 0;
  failing: Error | undefined;
  off = 0;

  constructor({ gop, count = 900, times, missing = new Set(), bytes = () => SIZE }: FakeOptions) {
    this.gop = gop;
    this.times = times ?? Array.from({ length: count }, (_, index) => index / FPS);
    this.missing = missing;
    this.bytes = bytes;
  }

  #lastBefore(seconds: number): number {
    return this.times.findLastIndex((time) => time < seconds - 1e-6);
  }

  async rounding() {
    return this.off;
  }

  async first() {
    return this.times[0];
  }

  async stretchBefore(seconds: number) {
    const index = this.#lastBefore(seconds);
    if (index < 0) return undefined;
    const key = index - (index % this.gop);
    return this.times.slice(key, key + this.gop);
  }

  samples(times: readonly number[]): AsyncGenerator<Handle | null, void, unknown> {
    const indices = times.map((time) => this.times.indexOf(time));
    /** The next frame to decode, from the key frame on. */
    let next = (indices[0] as number) - ((indices[0] as number) % this.gop);
    let out: number | undefined;
    let ended = false;
    this.reads += 1;
    // Otherwise a test about a question that never gets its answer would not end either.
    if (this.reads > 5000) throw new Error("It reads without end");
    this.decoders += 1;
    this.mostDecoders = Math.max(this.mostDecoders, this.decoders);
    const end = () => {
      if (!ended) this.decoders -= 1;
      ended = true;
    };
    const read = async (): Promise<IteratorResult<Handle | null, void>> => {
      await Promise.resolve();
      const wanted = indices.shift();
      if (this.failing || ended || wanted === undefined) {
        end();
        if (this.failing) throw this.failing;
        return { value: undefined, done: true };
      }
      for (; next <= wanted; next += 1) {
        this.decoded += 1;
        if (!this.missing.has(next)) out = next;
      }
      if (out === undefined) return { value: null, done: false };
      const value = new Handle(this.times[out] as number, this.samplesOpen);
      this.mostSamples = Math.max(this.mostSamples, this.samplesOpen.size);
      return { value, done: false };
    };
    const samples: Partial<AsyncGenerator<Handle | null, void, unknown>> = {
      next: read,
      return: async () => {
        end();
        return { value: undefined, done: true };
      },
    };
    return samples as AsyncGenerator<Handle | null, void, unknown>;
  }

  readonly copy = async (sample: Handle): Promise<Copy> => {
    const { timestamp } = sample;
    await Promise.resolve();
    if (sample.closed) throw new Error("Copied a closed frame");
    this.copies += 1;
    const copy = new Copy(timestamp, this.copiesOpen, this.bytes(this.times.indexOf(timestamp)));
    this.mostCopies = Math.max(this.mostCopies, this.copiesOpen.size);
    return copy;
  };

  /** Which frame shows at a moment, read backwards. */
  shownAt(seconds: number): number | undefined {
    return this.times[Math.max(this.#lastBefore(seconds), 0)];
  }

  get open(): number {
    return this.samplesOpen.size + this.copiesOpen.size + this.decoders;
  }
}

/** Copies that take so much, and that are good enough for all that is not larger. */
const copiesOf = (
  video: FakeVideo,
  bytes = SIZE,
  copy: Copying<Handle, Copy>["copy"] = video.copy,
): Copying<Handle, Copy> => ({
  bytes,
  copy,
  isGoodEnough: (frame) => frame.bytes >= bytes,
});

const readerOf = (video: FakeVideo, budget: FrameBudget) => {
  const copying = copiesOf(video);
  return new ReverseReader(video, () => copying, budget);
};

/** What a frame should cost by the formula, or once where a block holds all of them. */
const costOf = (gop: number, block: number) => Math.max((gop / block + 1) / 2, 1);

describe("reading a video backwards", () => {
  for (const gop of [1, 30, 60, 170, 250, 900]) {
    for (const room of [12, 42, 162]) {
      it(`gives every frame, with a key frame every ${gop} and room for ${room}`, async () => {
        const video = new FakeVideo({ gop });
        const budget = new FrameBudget(room * SIZE);
        const reader = readerOf(video, budget);
        for (let index = 900; index > 0; index -= 1) {
          const frame = await reader.at(index / FPS);
          expect(frame?.timestamp).toBe((index - 1) / FPS);
          expect(frame?.closed).toBe(false);
          expect(budget.held).toBeLessThanOrEqual(budget.limit);
        }
        expect(video.mostCopies).toBeLessThanOrEqual(room);
        expect(video.mostSamples).toBeLessThanOrEqual(1);
        expect(video.mostDecoders).toBe(1);
        expect(video.decoded).toBeLessThanOrEqual(900 * costOf(gop, room - 2) * 1.2);
        await reader.close();
        expect(video.open).toBe(0);
        expect(budget.held).toBe(0);
        expect(budget.size).toBe(0);
      });
    }
  }

  it("starts decoding for a frame only once while it plays", async () => {
    const video = new FakeVideo({ gop: 60 });
    const reader = readerOf(video, new FrameBudget(82 * SIZE));
    await reader.at(30);
    expect(reader.takeCold()).toBe(true);
    for (let index = 899; index > 0; index -= 1) await reader.at(index / FPS);
    expect(reader.takeCold()).toBe(false);
    await reader.close();
  });

  it("does not decode ahead for somebody who only looks at one place", async () => {
    const video = new FakeVideo({ gop: 250 });
    const reader = readerOf(video, new FrameBudget(42 * SIZE));
    await reader.at(20);
    await reader.at(20);
    await reader.at(20 - 1 / FPS);
    expect(video.reads).toBe(1);
    await reader.close();
  });

  it("keeps a frame until the next one starts, also at another frame rate", async () => {
    const video = new FakeVideo({ gop: 30, count: 60 });
    const reader = readerOf(video, new FrameBudget(100 * SIZE));
    const half = 1 / FPS / 2;
    expect((await reader.at(1 + half))?.timestamp).toBe(1);
    expect((await reader.at(1 + half * 1.5))?.timestamp).toBe(1);
    expect(video.reads).toBe(1);
    for (let step = 1; step < 60; step += 1) {
      const moment = 1 + half - step * half;
      expect((await reader.at(moment))?.timestamp).toBe(video.shownAt(moment));
    }
    await reader.close();
  });

  it("is not off by one where the file rounds the times of its frames", async () => {
    const times = Array.from({ length: 90 }, (_, index) => Math.round((index / FPS) * 1000) / 1000);
    const video = new FakeVideo({ gop: 30, times });
    video.off = 0.0005;
    const reader = readerOf(video, new FrameBudget(42 * SIZE));
    for (let index = 90; index > 0; index -= 1) {
      expect((await reader.at(index / FPS))?.timestamp).toBe(times[index - 1]);
    }
    await reader.close();
  });

  it("stays on the first frame before the file starts", async () => {
    const times = [0.5, 0.6, 0.9, 1.4];
    const reader = readerOf(new FakeVideo({ gop: 2, times }), new FrameBudget(100 * SIZE));
    const seen = [];
    for (const moment of [9, 1.4, 1, 0.9, 0.6, 0.5, 0, -3]) {
      seen.push((await reader.at(moment))?.timestamp);
    }
    expect(seen).toEqual([1.4, 0.9, 0.9, 0.6, 0.5, 0.5, 0.5, 0.5]);
    await reader.close();
  });

  it("has nothing for a video without frames", async () => {
    const reader = readerOf(new FakeVideo({ gop: 1, times: [] }), new FrameBudget(100));
    expect(await reader.at(3)).toBeUndefined();
    await reader.close();
  });

  it("goes on where frames that the file promised never come", async () => {
    const missing = new Set([0, 1, ...Array.from({ length: 60 }, (_, index) => 200 + index)]);
    const video = new FakeVideo({ gop: 30, count: 300, missing });
    const reader = readerOf(video, new FrameBudget(22 * SIZE));
    for (let index = 300; index > 2; index -= 1) {
      const frame = await reader.at(index / FPS);
      let expected = index - 1;
      while (missing.has(expected)) expected -= 1;
      expect(frame?.timestamp).toBe(expected / FPS);
    }
    expect(await reader.at(1 / FPS)).toBeUndefined();
    await reader.close();
    expect(video.open).toBe(0);
  });

  it("goes on where the frame of a small step the other way never comes", async () => {
    for (const gop of [30, 60, 250]) {
      for (const room of [1, 5, 20, 32, 129, 500]) {
        const lost = 2 * gop;
        for (const missing of [new Set([lost]), new Set([lost - 1, lost, lost + 1])]) {
          const video = new FakeVideo({ gop, missing });
          const reader = readerOf(video, new FrameBudget(room * SIZE));
          expect((await reader.at((lost - 5) / FPS))?.timestamp).toBe((lost - 6) / FPS);
          const frame = await reader.at((lost + 0.5) / FPS);
          expect(frame?.timestamp, `every ${gop}, room for ${room}`).toBe(
            (lost - (missing.size > 1 ? 2 : 1)) / FPS,
          );
          expect(video.reads).toBeLessThan(6);
          await reader.close();
          expect(video.open).toBe(0);
        }
      }
    }
  });

  it("finds its place when it jumps and turns around, and gives everything back", async () => {
    let seed = 7;
    const random = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
    for (let round = 0; round < 60; round += 1) {
      const gop = [1, 7, 30, 250][round % 4] as number;
      const video = new FakeVideo({ gop, count: 400 });
      const budget = new FrameBudget(SIZE * (1 + Math.floor(random() * 60)));
      const reader = readerOf(video, budget);
      let at = random() * 14;
      const asked: Promise<void>[] = [];
      for (let step = 0; step < 60; step += 1) {
        const kind = random();
        if (kind < 0.7) at -= 1 / FPS;
        else if (kind < 0.8) at += 1 / FPS;
        else if (kind < 0.9) at = random() * 14;
        else reader.giveUpUnlessLeadsTo(random() < 0.3 ? undefined : at);
        const moment = at;
        const answer = reader.at(moment).then((frame) => {
          expect(budget.held).toBeLessThanOrEqual(budget.limit);
          if (frame) expect(frame.timestamp).toBe(video.shownAt(moment));
        });
        asked.push(answer);
        if (random() < 0.8) await answer;
      }
      if (round % 2) await Promise.all(asked);
      await reader.close();
      await Promise.all(asked);
      expect(video.open).toBe(0);
      expect(video.mostCopies * SIZE).toBeLessThanOrEqual(budget.limit);
      expect(budget.size).toBe(0);
    }
  });

  it("goes on after a copy that nobody wanted any more, with room for one frame", async () => {
    const video = new FakeVideo({ gop: 1, count: 100 });
    let finish = () => {};
    let slow = true;
    const copy = async (sample: Handle) => {
      if (slow) await new Promise<void>((resolve) => (finish = resolve));
      return video.copy(sample);
    };
    const copying = copiesOf(video, SIZE, copy);
    const reader = new ReverseReader(video, () => copying, new FrameBudget(SIZE));
    const left = reader.at(3);
    await expect.poll(() => video.samplesOpen.size).toBe(1);
    slow = false;
    expect(reader.giveUpUnlessLeadsTo(1)).toBe(true);
    const next = reader.at(1);
    await new Promise((resolve) => setTimeout(resolve, 5));
    finish();
    expect(await left).toBeUndefined();
    expect((await next)?.timestamp).toBe(29 / FPS);
    await reader.close();
    expect(video.open).toBe(0);
  });

  it("takes small steps the other way without decoding everything again", async () => {
    const video = new FakeVideo({ gop: 250 });
    const budget = new FrameBudget(162 * SIZE);
    const reader = readerOf(video, budget);
    let index = 740;
    const step = async (by: number) => {
      index += by;
      expect((await reader.at(index / FPS))?.timestamp).toBe((index - 1) / FPS);
      expect(budget.held).toBeLessThanOrEqual(budget.limit);
    };
    for (let count = 0; count < 20; count += 1) await step(-1);
    // The block before this one decodes into all the room there is, and waits for more.
    await new Promise((resolve) => setTimeout(resolve, 20));
    // Back and forth, over and over: all of it is still there.
    const { reads, decoded } = video;
    for (let round = 0; round < 10; round += 1) {
      for (let count = 0; count < 8; count += 1) await step(1);
      for (let count = 0; count < 8; count += 1) await step(-1);
    }
    expect(video.decoded).toBe(decoded);
    // Further than that, it reads once for several steps, not once for each.
    for (let count = 0; count < 16; count += 1) await step(1);
    expect(video.reads - reads).toBeLessThanOrEqual(2);
    await reader.close();
    expect(video.open).toBe(0);
  });

  it("finds the frames that showed also over the start of a block, and of a stretch", async () => {
    for (const [gop, room] of [
      [30, 64],
      [1, 64],
      [250, 48],
    ] as const) {
      const video = new FakeVideo({ gop, count: 300 });
      const reader = readerOf(video, new FrameBudget(room * SIZE));
      for (let index = 300; index > 3; index -= 1) {
        for (const at of [index, index - 1, index, index + 1, index + 2, index]) {
          const moment = Math.min(at, 300) / FPS;
          expect((await reader.at(moment))?.timestamp).toBe(video.shownAt(moment));
        }
      }
      await reader.close();
      expect(video.open).toBe(0);
    }
  });

  it("answers after what was read before it was given up", async () => {
    const video = new FakeVideo({ gop: 250 });
    const reader = readerOf(video, new FrameBudget(100 * SIZE));
    const left = reader.at(25);
    await Promise.resolve();
    expect(reader.giveUpUnlessLeadsTo(24.9)).toBe(false);
    expect(reader.giveUpUnlessLeadsTo(3)).toBe(true);
    const next = reader.at(3);
    expect(await left).toBeUndefined();
    expect((await next)?.timestamp).toBe(89 / FPS);
    expect(reader.giveUpUnlessLeadsTo(20)).toBe(false);
    await reader.close();
    expect(await reader.at(1)).toBeUndefined();
  });

  it("goes on with a read that leads there, also where the file rounds its times", async () => {
    // As when somebody put the playhead there, and the frame takes longer than the hand that rests.
    for (const [seconds, frame] of [
      [9, 269],
      [0, 0],
    ] as const) {
      const video = new FakeVideo({ gop: 30, count: 300 });
      video.off = 0.001;
      let finish = () => {};
      const slow = new Promise<void>((resolve) => (finish = resolve));
      const copying = copiesOf(video, SIZE, async (sample) => {
        await slow;
        return video.copy(sample);
      });
      const reader = new ReverseReader(video, () => copying, new FrameBudget(100 * SIZE));
      const asked = reader.at(seconds);
      await expect.poll(() => video.samplesOpen.size).toBe(1);
      expect(reader.giveUpUnlessLeadsTo(seconds)).toBe(false);
      finish();
      expect((await asked)?.timestamp).toBe(frame / FPS);
      expect(video.reads).toBe(1);
      await reader.close();
      expect(video.open).toBe(0);
    }
  });

  it("says what went wrong, and starts over", async () => {
    const video = new FakeVideo({ gop: 30 });
    const reader = readerOf(video, new FrameBudget(42 * SIZE));
    for (let index = 900; index > 880; index -= 1) await reader.at(index / FPS);
    video.failing = new Error("Broken");
    let failed = 0;
    for (let index = 880; index > 700; index -= 1) {
      await reader.at(index / FPS).catch(() => (failed += 1));
    }
    expect(failed).toBeGreaterThan(0);
    // One for each frame that has none, and not one more for each that did.
    expect(video.reads).toBeLessThanOrEqual(failed + 4);
    video.failing = undefined;
    expect((await reader.at(10))?.timestamp).toBe(299 / FPS);
    await reader.close();
    expect(video.open).toBe(0);
  });
});

describe("how much of a video is read at a time", () => {
  /** With room for so many, as small copies have it. */
  const read = (gop: number, room = 500) => {
    const video = new FakeVideo({ gop });
    return { video, reader: readerOf(video, new FrameBudget(room * SIZE)) };
  };
  /** Somebody looks at what there is, and all that goes on in the background comes to its end. */
  const looks = () => vi.advanceTimersByTimeAsync(1000);

  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("is no more than leads to a new place, however much there is room for", async () => {
    for (const [gop, own] of [
      [30, 25],
      [60, 55],
      [250, 215],
    ] as const) {
      const { video, reader } = read(gop);
      await reader.at(715 / FPS);
      await vi.advanceTimersByTimeAsync(100);
      expect([gop, video.decoded]).toEqual([gop, own]);
      await reader.close();
    }
  });

  it("gets more where little is left to go on with, once somebody stays", async () => {
    for (const [gop, left, more] of [
      [1, 1, 30],
      [15, 1, 30],
      [30, 1, 30],
      [30, 29, 30],
      // One stretch, or two where they are as many as there are already.
      [60, 59, 60],
      [250, 59, 250],
      // This takes longer to play than the next one takes to decode.
      [250, 61, 0],
    ] as const) {
      const { video, reader } = read(gop);
      const key = 750 - (750 % gop);
      await reader.at((key + left) / FPS);
      await vi.advanceTimersByTimeAsync(100);
      expect([gop, left, video.decoded]).toEqual([gop, left, left]);
      await looks();
      expect([gop, left, video.decoded]).toEqual([gop, left, left + more]);
      expect(video.reads).toBe(more > 0 ? 2 : 1);
      expect(reader.takeCold()).toBe(true);
      for (let index = key + left - 1; index > 0; index -= 1) await reader.at(index / FPS);
      expect(reader.takeCold()).toBe(false);
      expect([gop, left, video.decoded]).toEqual([gop, left, key + left]);
      await reader.close();
    }
  });

  it("gets more for a clip that starts soon, though it is asked for its first place all the time", async () => {
    const { video, reader } = read(30);
    for (let index = 0; index < 10; index += 1) {
      await reader.at(691 / FPS);
      await vi.advanceTimersByTimeAsync(33);
    }
    expect([video.decoded, video.reads]).toEqual([1 + 30, 2]);
    await reader.close();
  });

  it("gets nothing more at places that somebody only comes by, or that are closed", async () => {
    const { video, reader } = read(30);
    for (const index of [691, 451, 871, 211]) {
      await reader.at(index / FPS);
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(video.decoded).toBe(4);
    await reader.close();
    await looks();
    expect(video.decoded).toBe(4);
    expect(video.open).toBe(0);
  });

  it("fills the room while it plays, without a new decoder for every few frames", async () => {
    for (const gop of [1, 15, 30]) {
      const { video, reader } = read(gop, 300);
      for (let index = 899; index > 880; index -= 1) await reader.at(index / FPS);
      await looks();
      expect(video.copiesOpen.size).toBeGreaterThan(290);
      for (let index = 880; index > 0; index -= 1) await reader.at(index / FPS);
      expect(video.reads).toBeLessThan(15);
      expect(video.decoded).toBe(899);
      await reader.close();
    }
  });
});

describe("the memory of frames that are kept", () => {
  it("is shared, also with one that joins while others are full", async () => {
    const budget = new FrameBudget(120 * SIZE);
    const videos = [30, 250, 60].map((gop) => new FakeVideo({ gop }));
    const readers = [];
    for (const [count, video] of videos.entries()) {
      readers.push({ video, reader: readerOf(video, budget), at: 900 - count });
      for (let step = 0; step < 100; step += 1) {
        await Promise.all(
          readers.map(async (one) => {
            const frame = await one.reader.at(one.at / FPS);
            expect(frame?.timestamp).toBe((one.at - 1) / FPS);
            expect(frame?.closed).toBe(false);
            one.at -= 1;
          }),
        );
        expect(budget.held).toBeLessThanOrEqual(budget.limit);
      }
    }
    const [first, second, third] = readers;
    await second?.reader.close();
    await third?.reader.close();
    for (let index = first?.at ?? 0; index > 1; index -= 1) {
      expect((await first?.reader.at(index / FPS))?.timestamp).toBe((index - 1) / FPS);
    }
    await first?.reader.close();
    for (const video of videos) expect(video.open).toBe(0);
    expect(budget.held).toBe(0);
  });

  it("skips nothing when others join or leave, whenever that is", async () => {
    for (const [gop, room, joining] of [
      [30, 40, 3],
      [30, 40, 1],
      [60, 25, 4],
      [250, 162, 7],
      [7, 12, 2],
    ] as const) {
      for (let when = 1; when < 100; when += 1) {
        const video = new FakeVideo({ gop });
        const budget = new FrameBudget(room * SIZE);
        const reader = readerOf(video, budget);
        const shares = [];
        const given: (number | undefined)[] = [];
        let mostHeld = 0;
        for (let step = 0; step < 140; step += 1) {
          if (step === when) {
            for (let count = 0; count < joining; count += 1)
              shares.push(budget.join(SIZE, () => {}));
          }
          if (step === when + 20) for (const share of shares) share.leave();
          given.push((await reader.at((900 - step) / FPS))?.timestamp);
          mostHeld = Math.max(mostHeld, budget.held);
        }
        expect(mostHeld).toBeLessThanOrEqual(budget.limit);
        const all = Array.from({ length: 140 }, (_, step) => (899 - step) / FPS);
        expect(given, `every ${gop}, room for ${room}, joined at ${when}`).toEqual(all);
        await reader.close();
        expect(video.open).toBe(0);
      }
    }
  });

  it("gets there when room runs out during a step the other way", async () => {
    for (let when = 0; when < 400; when += 7) {
      const video = new FakeVideo({ gop: 30 });
      const budget = new FrameBudget(162 * SIZE);
      const reader = readerOf(video, budget);
      await reader.at(20);
      const step = reader.at(20 + 5 / FPS);
      for (let tick = 0; tick < when; tick += 1) await Promise.resolve();
      for (let count = 0; count < 80; count += 1) budget.join(SIZE, () => {});
      expect((await step)?.timestamp).toBe(604 / FPS);
      await reader.close();
      expect(video.open).toBe(0);
    }
  });

  it("goes by how large frames are, once that shows", async () => {
    const video = new FakeVideo({
      gop: 250,
      bytes: (index) => (index < 600 ? 4 * SIZE : 2 * SIZE),
    });
    const budget = new FrameBudget(80 * SIZE);
    const reader = readerOf(video, budget);
    for (let index = 900; index > 0; index -= 1) {
      expect((await reader.at(index / FPS))?.timestamp).toBe((index - 1) / FPS);
      expect(budget.held).toBeLessThanOrEqual(budget.limit);
    }
    await reader.close();
    expect(video.open).toBe(0);
  });

  it("copies no frame that has no room anyway, where they are larger than thought", async () => {
    for (const [room, times] of [
      [500, 5],
      [100, 4],
      [40, 30],
      [40, 100],
    ] as const) {
      const video = new FakeVideo({ gop: 250, bytes: () => times * SIZE });
      const budget = new FrameBudget(room * SIZE);
      const reader = readerOf(video, budget);
      const fits = Math.max(Math.floor(room / times), 1);
      expect((await reader.at(495 / FPS))?.timestamp).toBe(494 / FPS);
      // One to see how large they are.
      expect(video.copies).toBeLessThanOrEqual(fits + 1);
      expect(video.decoded).toBe(245);
      // And none is left out, down to the first one of the file.
      for (let index = 494; index > 0; index -= 1) {
        expect((await reader.at(index / FPS))?.timestamp).toBe((index - 1) / FPS);
        expect(budget.held).toBeLessThanOrEqual(Math.max(budget.limit, times * SIZE));
      }
      await reader.close();
      expect(video.open).toBe(0);
    }
  });

  it("reads the start of the file again where that had to make room", async () => {
    for (const larger of [1, 5]) {
      const video = new FakeVideo({ gop: 100, count: 100, bytes: () => larger * SIZE });
      const budget = new FrameBudget(200 * SIZE);
      const reader = readerOf(video, budget);
      expect((await reader.at(100 / FPS))?.timestamp).toBe(99 / FPS);
      const shares = [1, 2, 3].map(() => budget.join(SIZE, () => {}));
      for (let index = 99; index > 0; index -= 1) {
        expect((await reader.at(index / FPS))?.timestamp).toBe((index - 1) / FPS);
      }
      for (const share of shares) share.leave();
      await reader.close();
      expect(video.open).toBe(0);
    }
  });

  it("holds one frame where not even that fits", async () => {
    const video = new FakeVideo({ gop: 5, count: 40 });
    const reader = readerOf(video, new FrameBudget(1));
    for (let index = 40; index > 0; index -= 1) {
      expect((await reader.at(index / FPS))?.timestamp).toBe((index - 1) / FPS);
    }
    expect(video.mostCopies).toBe(1);
    await reader.close();
  });
});

describe("a copy that fails", () => {
  it("gives its room back", async () => {
    const video = new FakeVideo({ gop: 10, count: 100 });
    const budget = new FrameBudget(2 * SIZE);
    let fails = true;
    const copying = copiesOf(video, SIZE, (sample) => {
      if (fails) throw new Error("No memory");
      return video.copy(sample);
    });
    const reader = new ReverseReader(video, () => copying, budget);
    for (const index of [50, 40, 30]) {
      await expect(reader.at(index / FPS)).rejects.toThrow("No memory");
    }
    expect(budget.held).toBe(0);
    fails = false;
    expect((await reader.at(1))?.timestamp).toBe(29 / FPS);
    await reader.close();
    expect(budget.held).toBe(0);
  });
});

describe("another size of the copies", () => {
  const of = (timestamp: number, bytes: number, video: FakeVideo) =>
    new Copy(timestamp, video.copiesOpen, bytes);

  /** A video whose copies change their size while it is read. */
  function setup({ gop = 250, limit = 100 * SIZE } = {}) {
    const video = new FakeVideo({ gop, count: 500 });
    const budget = new FrameBudget(limit);
    const sized = (bytes: number, isGoodEnough?: () => boolean) => ({
      ...copiesOf(video, bytes, async ({ timestamp }) => {
        await Promise.resolve();
        video.copies += 1;
        return of(timestamp, bytes, video);
      }),
      ...(isGoodEnough && { isGoodEnough }),
    });
    let copying = sized(SIZE);
    const reader = new ReverseReader(video, () => copying, budget);
    let mostHeld = 0;
    /** Plays back from one frame to another, and gives the sizes of the frames that showed. */
    const play = async (from: number, to: number) => {
      const sizes: number[] = [];
      for (let index = from; index > to; index -= 1) {
        const frame = await reader.at(index / FPS);
        expect(frame?.timestamp).toBe((index - 1) / FPS);
        sizes.push((frame as Copy).bytes);
        mostHeld = Math.max(mostHeld, budget.held);
      }
      return sizes;
    };
    return {
      video,
      budget,
      reader,
      play,
      change: (bytes: number, isGoodEnough?: () => boolean) =>
        (copying = sized(bytes, isGoodEnough)),
      get mostHeld() {
        return mostHeld;
      },
    };
  }

  it("leaves what is there where a smaller one will do, and has room for more from then on", async () => {
    const test = setup();
    const { video, play } = test;
    await play(500, 480);
    test.change(SIZE / 5);
    const sizes = await play(480, 0);
    // Those that were kept show as large as they are, and later on there are only smaller ones.
    expect(sizes.slice(0, 60)).toEqual(Array(60).fill(SIZE));
    expect(sizes.slice(230)).toEqual(Array(250).fill(SIZE / 5));
    // Of the larger ones less than half of a stretch would fit, so it would decode each stretch over
    // and over. This way the first one takes a few goes, and the second one does not.
    expect(video.reads).toBeLessThanOrEqual(4);
    // They wait for the larger ones to go, so that none has to be copied again.
    expect(video.copies).toBe(500);
    expect(test.mostHeld).toBeLessThanOrEqual(test.budget.limit);
    await test.reader.close();
    expect(video.open).toBe(0);
    expect(test.budget.held).toBe(0);
  });

  it("starts over where a larger one is needed", async () => {
    const { video, play, change, reader } = setup();
    await play(500, 480);
    reader.takeCold();
    const { decoded } = video;
    change(2 * SIZE);
    expect(await reader.at(481 / FPS)).toMatchObject({ timestamp: 480 / FPS, bytes: 2 * SIZE });
    expect(reader.takeCold()).toBe(true);
    // From the key frame on, and what was on its way for the block before.
    expect(video.decoded).toBeGreaterThanOrEqual(decoded + 231);
    expect(video.decoded).toBeLessThan(decoded + 235);
    await reader.close();
    expect(video.open).toBe(0);
  });

  it("uses up smaller ones while it plays, and has the larger ones ready in time", async () => {
    const test = setup();
    const { video, play, reader } = test;
    let plays = true;
    test.change(SIZE / 5);
    await play(500, 480);
    reader.takeCold();
    const { copies } = video;
    test.change(4 * SIZE, () => plays);
    const sizes = await play(480, 100);
    expect(reader.takeCold()).toBe(false);
    expect(sizes[0]).toBe(SIZE / 5);
    expect(sizes.at(-1)).toBe(4 * SIZE);
    expect(test.mostHeld).toBeLessThanOrEqual(test.budget.limit);
    // Of the second stretch none is copied that there is no room for: 25 of the larger ones fit.
    expect(video.copies - copies).toBeLessThanOrEqual(150 + 25);
    // Once it stands still, they have to be as large as they should.
    test.change(5 * SIZE, () => plays);
    expect(await reader.at(101 / FPS)).toMatchObject({ bytes: 4 * SIZE });
    plays = false;
    test.change(5 * SIZE);
    expect(await reader.at(101 / FPS)).toMatchObject({ bytes: 5 * SIZE });
    await reader.close();
    expect(video.open).toBe(0);
  });

  it("starts over for a step the other way too, where what showed there is too small", async () => {
    const { play, change, reader } = setup({ gop: 10 });
    // It has the last ten frames then, and nothing else is on its way.
    await play(500, 498);
    change(2 * SIZE, () => true);
    expect(await play(498, 489)).toEqual([...Array(8).fill(SIZE), 2 * SIZE]);
    // So all that is to come is as large as it should be, and only what showed is not.
    change(2 * SIZE);
    expect(await reader.at(491 / FPS)).toMatchObject({ timestamp: 490 / FPS, bytes: 2 * SIZE });
    await reader.close();
  });

  it("goes by the size that is asked for, whatever comes of a copy that was on its way", async () => {
    const video = new FakeVideo({ gop: 250, count: 500 });
    const budget = new FrameBudget(100 * SIZE);
    let finish: (() => void) | undefined;
    let isSlow = false;
    const large = copiesOf(video, SIZE, async ({ timestamp }) => {
      if (isSlow) await new Promise<void>((resolve) => (finish = resolve));
      return of(timestamp, SIZE, video);
    });
    const small = copiesOf(video, SIZE / 10, ({ timestamp }) => of(timestamp, SIZE / 10, video));
    let copying = large;
    const reader = new ReverseReader(video, () => copying, budget);
    await reader.at(500 / FPS);
    await reader.at(499 / FPS);
    isSlow = true;
    // The third step back starts on the block before, whose first copy is on its way then.
    await reader.at(498 / FPS);
    await expect.poll(() => finish).toBeDefined();
    copying = small;
    await reader.at(497 / FPS);
    finish?.();
    for (let index = 496; index > 0; index -= 1) {
      expect((await reader.at(index / FPS))?.timestamp).toBe((index - 1) / FPS);
    }
    // All of a stretch fits when it is small, so the one before is read in one go.
    expect(video.reads).toBeLessThanOrEqual(4);
    await reader.close();
    expect(video.open).toBe(0);
    expect(budget.held).toBe(0);
  });
});
