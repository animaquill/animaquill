import type { RenderLayer } from "@animaquill/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { showsAt, type FrameSource, type TimedFrame } from "./cursor.ts";
import { FrameLoop, PendingFrame } from "./frame-loop.ts";
import type { FrameTiming } from "./index.ts";
import { SETTLE_MS } from "./patience.ts";
import { VideoReads } from "./reads.ts";

/** A 4K video of a phone: 60 frames a second, a keyframe every second. */
const FILE_FPS = 60;
const KEYFRAME_EVERY = 60;
const FILE_FRAMES = 200 * FILE_FPS;
const TIMELINE_FPS = 30;

class FakeFrame implements TimedFrame {
  readonly timestamp: number;
  constructor(index: number) {
    this.timestamp = index / FILE_FPS;
  }
  close(): void {}
}

interface Job {
  readonly done: (finished: boolean) => void;
  over: boolean;
}

/**
 * The graphics card, which all reads share: one frame at a time, and the reads take turns. A read
 * that starts somewhere decodes from the keyframe before it. It can stall for a while, as it did on
 * a laptop with 4K videos.
 */
class Decoder {
  readonly frameMs: number;
  readonly #queue: Job[] = [];
  #current: { readonly job: Job; readonly timer: ReturnType<typeof setTimeout> } | undefined;
  #stalledUntil = 0;
  /** Frames that were called off because their read was given up. */
  cancelled = 0;

  constructor(frameMs: number) {
    this.frameMs = frameMs;
  }

  stall(ms: number): void {
    this.#stalledUntil = Date.now() + ms;
  }

  /** One frame. Resolves true once it is done, false when it was called off. */
  decode(): { readonly done: Promise<boolean>; readonly cancel: () => void } {
    let finish: (finished: boolean) => void = () => {};
    const done = new Promise<boolean>((resolve) => (finish = resolve));
    const job: Job = { done: (finished) => ((job.over = true), finish(finished)), over: false };
    this.#queue.push(job);
    this.#next();
    const cancel = () => {
      if (job.over) return;
      this.cancelled += 1;
      const index = this.#queue.indexOf(job);
      if (index >= 0) this.#queue.splice(index, 1);
      if (this.#current?.job === job) {
        clearTimeout(this.#current.timer);
        this.#current = undefined;
        this.#next();
      }
      job.done(false);
    };
    return { done, cancel };
  }

  #next(): void {
    if (this.#current) return;
    const job = this.#queue.shift();
    if (!job) return;
    const wait = Math.max(this.#stalledUntil - Date.now(), 0) + this.frameMs;
    const timer = setTimeout(() => {
      this.#current = undefined;
      job.done(true);
      this.#next();
    }, wait);
    this.#current = { job, timer };
  }
}

/** Reads like Mediabunny: `return` during a `next` ends it early. */
class FakeVideo implements FrameSource<FakeFrame> {
  readonly #decoder: Decoder;

  constructor(decoder: Decoder) {
    this.#decoder = decoder;
  }

  samples(seconds: number): AsyncGenerator<FakeFrame, void, unknown> {
    const decoder = this.#decoder;
    let index = Math.min(Math.max(Math.floor(seconds * FILE_FPS + 1e-6), 0), FILE_FRAMES);
    let first = true;
    let ended = false;
    let cancel: (() => void) | undefined;
    const decode = async (frames: number) => {
      try {
        for (let frame = 0; frame < frames; frame++) {
          const work = decoder.decode();
          cancel = work.cancel;
          if (!(await work.done) || ended) return false;
        }
        return true;
      } finally {
        cancel = undefined;
      }
    };
    const generator: AsyncGenerator<FakeFrame, void, unknown> = {
      async next() {
        if (ended || index > FILE_FRAMES) return { value: undefined, done: true };
        // The first frame takes all frames from the keyframe before it.
        const frames = first ? (index % KEYFRAME_EVERY) + 1 : 1;
        first = false;
        if (!(await decode(frames))) return { value: undefined, done: true };
        const value = new FakeFrame(index);
        index += 1;
        return { value, done: false };
      },
      async return() {
        ended = true;
        cancel?.();
        return { value: undefined, done: true };
      },
      async throw(error: unknown) {
        ended = true;
        throw error;
      },
      [Symbol.asyncIterator]() {
        return generator;
      },
    };
    return generator;
  }
}

const layerOf = (id: string, start: number, end: number, offset: number) =>
  ({
    id,
    start,
    end,
    offset,
    source: { kind: "video", file: "file" },
    fit: "contain",
    channels: {},
  }) as unknown as RenderLayer;

/** A quick cut of one long video, as in the project of the reports: clips of 0.4 to 0.9 seconds. */
function quickCut(count: number): RenderLayer[] {
  const lengths = [0.93, 0.7, 0.7, 0.4, 0.57, 0.5, 0.57, 0.6];
  const offsets = [0, 12.3, 146.2, 28.5, 61.7, 95.1, 39.47, 151.13, 110.4, 7.9];
  const layers: RenderLayer[] = [];
  let start = 0;
  for (let index = 0; index < count; index++) {
    const end = start + (lengths[index % lengths.length] ?? 0.5);
    layers.push(layerOf(`clip${index}`, start, end, offsets[index % offsets.length] ?? 0));
    start = end;
  }
  return layers;
}

type Drawn = FrameTiming & { readonly at: number };

function setup(layers: readonly RenderLayer[], frameMs: number) {
  const decoder = new Decoder(frameMs);
  const video = new FakeVideo(decoder);
  const reads = new VideoReads<FakeFrame>();
  const drawn: Drawn[] = [];
  /** The frame on its way each time that messages were heard before a frame. */
  const whileHearing: (PendingFrame | undefined)[] = [];
  // The same steps as the compositor, with one file for all clips.
  const loop: FrameLoop = new FrameLoop({
    layers: () => layers,
    async draw(frame) {
      const { seconds } = frame;
      const showing = loop.showing(seconds);
      await reads.closeExcept(new Set(loop.needed(seconds).map(({ id }) => id)));
      await Promise.all(
        showing.map(async (layer) => {
          if (frame.jumped) frame.givenUp = true;
          if (frame.givenUp) return;
          const read = await frame.waitFor(
            { layer: layer.id, file: "file", standIn: false },
            reads.frameAt(layer, "file", video, seconds),
          );
          if (read?.cold) frame.cold.push({ layer: layer.id, kind: "video" });
        }),
      );
      return !frame.givenUp;
    },
    async prepare(layer, seconds) {
      if (!showsAt(layer, seconds)) await reads.prepare(layer, "file", video, seconds);
      return undefined;
    },
    giveUpFor: (seconds) => reads.giveUpFor(layers, seconds),
    drew: (timing) => drawn.push({ ...timing, at: Date.now() }),
    heard: async () => void whileHearing.push(loop.onItsWay),
    wait(milliseconds, run) {
      const timer = setTimeout(run, milliseconds);
      return () => clearTimeout(timer);
    },
    now: () => Date.now(),
  });

  /** Where the playhead is at each frame of the timeline, as the editor says while playing. */
  async function play(from: number, seconds: number, during?: (elapsed: number) => void) {
    const started = Date.now();
    loop.seek(from, true);
    void loop.refresh();
    let frame = Math.round(from * TIMELINE_FPS);
    for (;;) {
      await vi.advanceTimersByTimeAsync(1000 / TIMELINE_FPS / 2);
      const elapsed = (Date.now() - started) / 1000;
      during?.(elapsed);
      const now = Math.floor((from + elapsed) * TIMELINE_FPS + 1e-6);
      if (now === frame) continue;
      frame = now;
      if (elapsed > seconds) return;
      loop.seek(frame / TIMELINE_FPS, false);
      void loop.refresh();
    }
  }

  return { loop, decoder, drawn, play, whileHearing };
}

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
});

afterEach(() => {
  vi.useRealTimers();
});

/** The clip a moment is in. */
const clipAt = (layers: readonly RenderLayer[], seconds: number) =>
  layers.findIndex(({ start, end }) => seconds >= start - 1e-9 && seconds < end - 1e-9);

describe("playing a quick cut", () => {
  // Decoding from a keyframe to where a clip starts takes up to 0.3 seconds, which a clip that gets
  // ready in time hides, as in the reports where nothing stuttered at a cut.
  const FRAME_MS = 5;

  it("starts no decoder at a cut when nothing goes wrong", async () => {
    const { drawn, play } = setup(quickCut(40), FRAME_MS);
    await play(0, 10);
    const along = drawn.filter(({ seconds }) => seconds > 0.5 && seconds < 9.5);
    expect(along.filter(({ cold }) => cold > 0)).toEqual([]);
    expect(Math.max(...along.map(({ behindMs }) => behindMs))).toBeLessThan(100);
  });

  it("gets back within two clips after a decode took three seconds", async () => {
    const layers = quickCut(40);
    const { drawn, decoder, play } = setup(layers, FRAME_MS);
    const stallAt = 2;
    const stallMs = 3000;
    let stalled = false;
    await play(0, 16, (elapsed) => {
      if (stalled || elapsed < stallAt) return;
      stalled = true;
      decoder.stall(stallMs);
    });
    const backAt = stallAt + stallMs / 1000;
    const after = drawn.filter(({ at }) => at / 1000 > backAt);
    const late = (frame: Drawn) => frame.cold > 0 || frame.behindMs > 150;
    const onTime = after.slice(after.findLastIndex(late) + 1);
    // The playhead was at `backAt` when the decoder came back, as playing started at 0.
    const lost = clipAt(layers, onTime[0]?.seconds ?? Infinity) - clipAt(layers, backAt);
    expect(lost).toBeLessThanOrEqual(2);
    // And on time from then on to the end, without starting a decoder again.
    expect(onTime.at(-1)?.seconds).toBeGreaterThan(15.5);
  });
});

describe("a frame on its way", () => {
  it("says how long it waits for which video, until it is drawn", async () => {
    const { loop, decoder, drawn } = setup(quickCut(3), 5);
    expect(loop.onItsWay).toBeUndefined();
    decoder.stall(500);
    loop.seek(0.5, true);
    void loop.refresh();
    await vi.advanceTimersByTimeAsync(400);
    expect(loop.onItsWay?.seconds).toBe(0.5);
    expect(loop.onItsWay?.soFar()).toEqual({
      ms: 400,
      reads: [{ layer: "clip0", file: "file", standIn: false, ms: 400 }],
    });
    await vi.advanceTimersByTimeAsync(2000);
    expect(drawn.at(-1)).toMatchObject({ seconds: 0.5 });
    expect(loop.onItsWay).toBeUndefined();
  });

  // What was said while the last one was drawn is heard then, and it is not on its way any more.
  it("is none until the next one starts", async () => {
    const { loop, drawn, whileHearing } = setup(quickCut(3), 5);
    loop.seek(0.5, true);
    void loop.refresh();
    await vi.advanceTimersByTimeAsync(1);
    loop.seek(0.6, false);
    void loop.refresh();
    await vi.advanceTimersByTimeAsync(1000);
    expect(drawn.map(({ seconds }) => seconds)).toEqual([0.5, 0.6]);
    expect(whileHearing).toEqual([undefined, undefined]);
  });

  it("keeps how long each video took that came, and nothing of one that did not", async () => {
    let now = 1000;
    const frame = new PendingFrame(2, { jumps: 0, now: () => now } as unknown as FrameLoop);
    const video = (layer: string) => ({ layer, file: layer, standIn: false });
    let come: (picture: string) => void = () => {};
    const slow = frame.waitFor(video("sky"), new Promise<string>((resolve) => (come = resolve)));
    now += 4;
    await frame.waitFor(video("logo"), Promise.resolve("a picture"));
    await frame.waitFor(video("gone"), Promise.resolve(undefined));
    await expect(
      frame.waitFor(video("bad"), Promise.reject(new Error("读不了"))),
    ).rejects.toThrow();
    now += 496;
    expect(frame.soFar()).toEqual({
      ms: 500,
      reads: [
        { ...video("logo"), ms: 0 },
        { ...video("sky"), ms: 500 },
      ],
    });
    come("a picture");
    expect(await slow).toBe("a picture");
    now += 100;
    expect(frame.videos).toEqual([
      { ...video("logo"), ms: 0 },
      { ...video("sky"), ms: 500 },
    ]);
    expect(frame.soFar()).toEqual({ ms: 600, reads: frame.videos });
  });
});

describe("somebody moving the playhead", () => {
  it("lets the reads finish while the hand moves, and gives up once it rests", async () => {
    const { loop, drawn, decoder } = setup(quickCut(40), 5);
    loop.seek(1, true);
    void loop.refresh();
    await vi.advanceTimersByTimeAsync(2000);
    decoder.stall(1000);
    for (let step = 1; step <= 20; step++) {
      loop.seek(1 + step * 0.4, true);
      void loop.refresh();
      await vi.advanceTimersByTimeAsync(SETTLE_MS / 3);
    }
    expect(decoder.cancelled).toBe(0);
    await vi.advanceTimersByTimeAsync(3000);
    expect(decoder.cancelled).toBeGreaterThan(0);
    expect(drawn.at(-1)?.seconds).toBe(9);
  });
});

describe("a computer that takes longer over a frame than it lasts", () => {
  it("skips the moments that went by meanwhile, also when frames wait for nothing", async () => {
    // Messages wait while a frame is drawn, and each of them is a task of its own, as in a page.
    const tasks: (() => void)[] = [];
    const drawn: number[] = [];
    let now = 0;
    let told = 0;
    const tell = () => {
      for (; told * 33 <= now && told < 100; told += 1) {
        const seconds = told / TIMELINE_FPS;
        tasks.push(() => {
          loop.seek(seconds, false);
          void loop.refresh();
        });
      }
    };
    const loop: FrameLoop = new FrameLoop({
      layers: () => [],
      async draw({ seconds }) {
        drawn.push(seconds);
        // Longer than a frame of the timeline.
        now += 40;
        tell();
        return true;
      },
      prepare: async () => undefined,
      giveUpFor: () => [],
      drew: () => {},
      heard: () => new Promise((resolve) => tasks.push(resolve)),
      wait: () => () => {},
      now: () => now,
    });
    tell();
    for (let task = tasks.shift(); task; task = tasks.shift()) {
      task();
      // What only waits for what is there already runs before the next task.
      for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
    }
    expect(drawn.at(-1)).toBeCloseTo(99 / TIMELINE_FPS);
    // Every moment getting a frame would take 4 seconds for 3.3 seconds of the timeline.
    expect(now).toBeLessThan(3500);
  });
});

describe("clips that come up soon", () => {
  /** Photos have so many strips to do that can wait, and one that is broken never gets ready. */
  function getting(layers: readonly RenderLayer[], needs = { strips: 100 }) {
    const did: string[] = [];
    const made = new Map<string, number>();
    let step: () => void = () => {};
    const loop = new FrameLoop({
      layers: () => layers,
      draw: async () => true,
      async prepare({ id }) {
        did.push(id);
        if (id === "broken") throw new Error("Broken");
        if (!id.startsWith("photo")) return undefined;
        const { strips } = needs;
        return async (isWanted) => {
          const count = () => made.get(id) ?? 0;
          while (count() < strips && (await isWanted())) {
            made.set(id, count() + 1);
            did.push(`${id} ${count()}`);
            await new Promise<void>((resolve) => (step = resolve));
          }
        };
      },
      giveUpFor: () => [],
      drew: () => {},
      heard: async () => {},
      wait: () => () => {},
      now: () => 0,
    });
    /** What it did for a frame at this second, or without one until the next strip. */
    const went = async (seconds?: number) => {
      did.length = 0;
      if (seconds === undefined) step();
      else {
        loop.seek(seconds, false);
        await loop.refresh();
      }
      await vi.advanceTimersByTimeAsync(0);
      return [...did];
    };
    return went;
  }

  it("are all ready before what can wait gets done", async () => {
    const went = getting([layerOf("photo", 1, 3, 0), layerOf("video", 1.2, 3, 0)]);
    expect(await went(0)).toEqual(["photo", "video", "photo 1"]);
    expect(await went()).toEqual(["photo 2"]);
  });

  it("come before what can wait, also when they come up while it gets done", async () => {
    const went = getting([layerOf("photo", 1, 3, 0), layerOf("video", 2, 3, 0)]);
    expect(await went(0)).toEqual(["photo", "photo 1"]);
    // Seen to again, as the file of one may only be there by now.
    expect(await went(0.4)).toEqual([]);
    expect(await went()).toEqual(["photo", "photo 2"]);
    expect(await went(0.6)).toEqual([]);
    expect(await went()).toEqual(["photo", "video", "photo 3"]);
    expect(await went()).toEqual(["photo 4"]);
  });

  it("get ready where somebody jumps to, without another frame, whatever was under way", async () => {
    for (const strips of [100, 1]) {
      const went = getting([layerOf("photo", 1, 3, 0), layerOf("video", 9, 3, 0)], { strips });
      expect(await went(0)).toEqual(["photo", "photo 1"]);
      expect(await went(8)).toEqual([]);
      expect(await went()).toEqual(["video"]);
      // Nobody waits for the photo any more.
      expect(await went()).toEqual([]);
      expect(await went(0.2)).toEqual(["photo", ...(strips > 1 ? ["photo 2"] : [])]);
    }
  });

  it("go on with what can wait where they come up again while others are at it", async () => {
    const went = getting([layerOf("photo", 1, 3, 0), layerOf("photo two", 9, 3, 0)]);
    expect(await went(0)).toEqual(["photo", "photo 1"]);
    expect(await went(8)).toEqual([]);
    expect(await went()).toEqual(["photo two", "photo two 1"]);
    expect(await went(0.2)).toEqual([]);
    expect(await went()).toEqual(["photo", "photo 2"]);
    expect(await went()).toEqual(["photo 3"]);
  });

  it("get done what they need by then, as with a panel that got smaller", async () => {
    const needs = { strips: 1 };
    const went = getting([layerOf("photo", 1, 3, 0), layerOf("photo two", 1.2, 3, 0)], needs);
    expect(await went(0)).toEqual(["photo", "photo two", "photo 1"]);
    needs.strips = 2;
    expect(await went(0.1)).toEqual([]);
    // The one that waits for its turn, and the one that had it.
    expect(await went()).toEqual(["photo", "photo two", "photo two 1"]);
    expect(await went()).toEqual(["photo two 2"]);
    expect(await went()).toEqual(["photo 2"]);
    expect(await went()).toEqual([]);
  });

  it("go on with what can wait once they show, also for one that somebody jumped into", async () => {
    const photos = [layerOf("photo", 1, 3, 0), layerOf("photo two", 9, 12, 0)];
    const went = getting(photos);
    expect(await went(0)).toEqual(["photo", "photo 1"]);
    expect(await went(1.1)).toEqual([]);
    expect(await went()).toEqual(["photo", "photo 2"]);
    expect(await went()).toEqual(["photo 3"]);
    expect(await went(10)).toEqual([]);
    expect(await went()).toEqual(["photo two", "photo two 1"]);
    expect(await went()).toEqual(["photo two 2"]);
    // Not a frame longer than that.
    expect(await went(12.1)).toEqual([]);
    expect(await went()).toEqual([]);
  });

  it("wait for what can wait of a clip that shows, which is less even for as long as that takes", async () => {
    const photos = [layerOf("photo", 1, 3, 0), layerOf("photo two", 0, 0.9, 0)];
    const went = getting(photos, { strips: 2 });
    expect(await went(0.5)).toEqual(["photo two", "photo", "photo two 1"]);
    expect(await went()).toEqual(["photo two 2"]);
    expect(await went()).toEqual(["photo 1"]);
  });

  it("each get what can wait done, one after the other", async () => {
    const photos = [layerOf("photo", 1, 3, 0), layerOf("photo two", 1.6, 3, 0)];
    const went = getting(photos, { strips: 1 });
    expect(await went(0)).toEqual(["photo", "photo 1"]);
    expect(await went(0.2)).toEqual([]);
    expect(await went()).toEqual(["photo", "photo two", "photo two 1"]);
    expect(await went()).toEqual([]);
  });

  it("get ready also after one that cannot", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const layers = ["broken", "photo", "video"].map((id) => layerOf(id, 1, 3, 0));
    const went = getting(layers);
    expect(await went(0)).toEqual(["broken", "photo", "video", "photo 1"]);
    expect(await went()).toEqual(["photo 2"]);
    expect(warned).toHaveBeenCalledTimes(1);
    warned.mockRestore();
  });
});

describe("exporting", () => {
  it("leaves the drawing to the export", async () => {
    const { loop, drawn } = setup(quickCut(10), 5);
    loop.exporting = true;
    loop.seek(1, false);
    void loop.refresh();
    await vi.advanceTimersByTimeAsync(1000);
    expect(drawn).toEqual([]);
  });
});
