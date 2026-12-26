import { afterEach, describe, expect, it, vi } from "vitest";
import { serveDecoder } from "../engine/decode-port.ts";
import type { SampleReader } from "../engine/decode.ts";
import type { DecodedChunk } from "../engine/samples.ts";
import { chunksOf } from "../engine/test-support.ts";
import { readOn } from "./reader.ts";
import {
  AHEAD_SECONDS,
  BATCH_SECONDS,
  Decoder,
  joined,
  MOST_AHEAD_SECONDS,
  serveReads,
} from "./reader-port.ts";

const RATE = 48_000;
/** What Opus has in a packet: 20 milliseconds. */
const PACKET = 960;
const FILE = new Blob();

const lengthOf = ({ channels }: DecodedChunk) => channels[0]?.length ?? 0;
const secondsOf = (chunks: readonly DecodedChunk[]) =>
  chunks.reduce((sum, chunk) => sum + lengthOf(chunk) / chunk.rate, 0);
const sum = (numbers: readonly number[]) => numbers.reduce((before, each) => before + each, 0);
const packets = (seconds: number, start = 0) =>
  chunksOf({ frames: seconds * RATE, size: PACKET, start });
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

const ports: MessagePort[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const port of ports.splice(0)) port.close();
});

/**
 * Both sides, as a page and a worker have them, with a file of these chunks. Counts what is read of
 * it, and `messages` has the seconds of each message that came. A page that `isSlow` gets to its
 * messages only with `turn`, as between two pictures.
 */
function connected(chunks: readonly DecodedChunk[], fails?: Error, isSlow = false) {
  const { port1, port2 } = new MessageChannel();
  ports.push(port1, port2);
  const count = { open: 0, seconds: 0 };
  const read: SampleReader = async function* (_file, from, to) {
    count.open += 1;
    try {
      for (const chunk of chunks) {
        const start = chunk.start / chunk.rate;
        if (start + lengthOf(chunk) / chunk.rate <= from || start >= to) continue;
        count.seconds += lengthOf(chunk) / chunk.rate;
        // Each its own: who reads them hands them on.
        yield { ...chunk, channels: chunk.channels.map((channel) => channel.slice()) };
      }
      if (fails) throw fails;
    } finally {
      count.open -= 1;
    }
  };
  serveDecoder(port2, read);
  const messages: number[] = [];
  let waiting: (() => void)[] = [];
  const decoder = new Decoder({
    postMessage: (message, transfer = []) => port1.postMessage(message, transfer),
    addEventListener: (_type, listener) =>
      port1.addEventListener("message", (event: MessageEvent) => {
        const take = () => {
          if (event.data.kind === "chunks") messages.push(secondsOf(event.data.chunks));
          listener(event);
        };
        if (isSlow) waiting.push(take);
        else take();
      }),
  });
  port1.start();
  port2.start();
  /** Once the other side has done all that it does without being asked. */
  const quiet = async () => {
    let before: string;
    do {
      before = `${count.seconds} ${waiting.length} ${messages.length}`;
      await settle();
    } while (before !== `${count.seconds} ${waiting.length} ${messages.length}`);
  };
  /** The seconds of sound that came with this one. */
  const turn = async () => {
    await quiet();
    const had = messages.length;
    const takes = waiting;
    waiting = [];
    for (const take of takes) {
      take();
      // Each is a task of its own: what it wakes runs before the page gets to the next one.
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    return sum(messages.slice(had));
  };
  return { decoder, read, count, messages, quiet, turn };
}

/** So many seconds, or a message more: one that was begun gets as long as the others. */
function expectAbout(seconds: number | undefined, wanted: number): void {
  expect(seconds).toBeGreaterThan(wanted - 0.01);
  expect(seconds).toBeLessThan(wanted + BATCH_SECONDS + 0.03);
}

/** Takes a chunk as the preview does: its samples go to the mixer, and are gone from here. */
const taken = (chunk: DecodedChunk) =>
  structuredClone(chunk, { transfer: chunk.channels.map(({ buffer }) => buffer as ArrayBuffer) });

async function all(chunks: AsyncIterable<DecodedChunk>): Promise<DecodedChunk[]> {
  const read: DecodedChunk[] = [];
  for await (const chunk of chunks) read.push(taken(chunk));
  return read;
}

describe("chunks that follow on each other", () => {
  it("become one, sample by sample the same", () => {
    const [whole] = chunksOf({ frames: 5000, size: 5000, start: 700 });
    expect(joined(chunksOf({ frames: 5000, size: 960, start: 700 }))).toEqual([whole]);
  });

  it("stay apart where there is a gap, another rate or another number of channels", () => {
    const [a, b] = chunksOf({ frames: 200, size: 100 }) as [DecodedChunk, DecodedChunk];
    const gap = { ...b, start: 101 };
    const other = { ...b, rate: 44_100 };
    const mono = { ...b, channels: b.channels.slice(0, 1) };
    for (const next of [gap, other, mono]) expect(joined([a, next])).toEqual([a, next]);
    expect(joined([])).toEqual([]);
  });

  it("are copies: who has them may keep them", () => {
    const [chunk] = chunksOf({ frames: 100 }) as [DecodedChunk];
    expect(joined([chunk])[0]?.channels[0]).not.toBe(chunk.channels[0]);
  });
});

describe("reading in a worker", () => {
  it("gives all of it in order, the first chunk on its own and then more and more", async () => {
    const chunks = packets(30);
    const { decoder, messages } = connected(chunks);
    const read: DecodedChunk[] = [];
    for await (const chunk of decoder.read(FILE, 0, 30)) {
      read.push(taken(chunk));
      // Takes it when it is time, as whatever plays.
      if (read.length > 6) await new Promise((resolve) => setTimeout(resolve, 1));
    }
    expect(joined(read)).toEqual(joined(chunks));
    expect(messages[0]).toBeCloseTo(0.02);
    expect(messages[1]).toBeCloseTo(0.08);
    // In packets there would be 1500. Neither do small ones come back later, for each that is taken.
    expect(messages.length).toBeLessThan(150);
    for (const each of messages.slice(3, -1)) {
      expect(each).toBeGreaterThan(BATCH_SECONDS / 2);
      expect(each).toBeLessThan(BATCH_SECONDS + 0.03);
    }
  });

  it("goes on without being asked until two seconds are on their way, and then waits", async () => {
    const { decoder, count, quiet } = connected(packets(60));
    const read = decoder.read(FILE, 0, 60);
    let had = 0;
    const take = async () => {
      had += secondsOf([(await read.next()).value as DecodedChunk]);
      await quiet();
    };
    await take();
    expectAbout(count.seconds, AHEAD_SECONDS);
    for (let time = 0; time < 20; time += 1) {
      const before = had;
      await take();
      expectAbout(count.seconds - before, AHEAD_SECONDS);
    }
    expect(had).toBeGreaterThan(4);
    await read.return(undefined);
    await vi.waitFor(() => expect(count.open).toBe(0));
  });

  it("has more on the way for a page that draws slowly and needs all of it each time", async () => {
    const { decoder, turn } = connected(packets(60), undefined, true);
    const over = new AbortController();
    const reading = all(decoder.read(FILE, 0, 60, over.signal));
    const seconds: number[] = [];
    for (let time = 0; time < 6; time += 1) seconds.push(await turn());
    for (const [index, each] of [2, 4, 8, 10, 10, 10].entries()) expectAbout(seconds[index], each);
    over.abort();
    expect(secondsOf(await reading)).toBeCloseTo(sum(seconds));
  });

  it("does not for one that has enough", async () => {
    const { decoder, turn } = connected(packets(60), undefined, true);
    const read = decoder.read(FILE, 0, 60);
    const first = read.next();
    expectAbout(await turn(), AHEAD_SECONDS);
    await first;
    for (let time = 0; time < 6; time += 1) {
      // About a second for each picture, and as much is left.
      for (let left = 4; left > 0; left -= 1) await read.next();
      expect(await turn()).toBeLessThan(1.6);
    }
    await read.return(undefined);
  });

  it("gives a short read in one go, such as each piece of a sound that plays backwards", async () => {
    const chunks = packets(MOST_AHEAD_SECONDS);
    const { decoder, turn } = connected(chunks, undefined, true);
    const reading = all(decoder.read(FILE, 0, MOST_AHEAD_SECONDS));
    expect(await turn()).toBeCloseTo(MOST_AHEAD_SECONDS, 1);
    expect(joined(await reading)).toEqual(joined(chunks));
  });

  it("keeps a gap in the file a gap", async () => {
    const before = packets(0.5);
    const after = packets(0.5, RATE);
    const { decoder } = connected([...before, ...after]);
    const read = await all(decoder.read(FILE, 0, 2));
    expect(read.some(({ start }) => start === RATE)).toBe(true);
    expect(joined(read)).toEqual([...joined(before), ...joined(after)]);
  });

  it("ends a read that is given up, also one that waits for its file", async () => {
    const chunks = packets(5);
    const { decoder, count } = connected(chunks);
    for (let time = 0; time < 120; time += 1) {
      const over = new AbortController();
      const read = decoder.read(FILE, 0, 5, over.signal);
      const next = read.next();
      if (time % 2 === 0) await next;
      over.abort();
      if (time % 2 === 1) expect((await next).done).toBe(true);
      expect((await read.next()).done).toBe(true);
    }
    await vi.waitFor(() => expect(count.open).toBe(0));
    // And the others go on.
    expect(joined(await all(decoder.read(FILE, 0, 5)))).toEqual(joined(chunks));
  });

  it("forgets a read that got to its end", async () => {
    const { port1, port2 } = new MessageChannel();
    ports.push(port1, port2);
    const chunks = packets(0.02);
    const letGo = vi.fn(async () => ({ value: undefined, done: true as const }));
    const next = async (): Promise<IteratorResult<DecodedChunk>> => {
      const value = chunks.pop();
      return value ? { value, done: false } : { value: undefined, done: true };
    };
    const end = serveReads(port2, () => ({
      [Symbol.asyncIterator]: () => ({ next, return: letGo }),
    }));
    port1.start();
    port2.start();
    expect(await all(new Decoder(port1).read(FILE, 0, 1))).toHaveLength(1);
    // Lets go of every read that it still has.
    end();
    expect(letGo).not.toHaveBeenCalled();
  });

  it("gives what came before a file broke, and then says why", async () => {
    const chunks = packets(1);
    const { decoder } = connected(chunks, new Error("cannot decode"));
    const read: DecodedChunk[] = [];
    const reading = async () => {
      for await (const chunk of decoder.read(FILE, 0, 1)) read.push(taken(chunk));
    };
    await expect(reading()).rejects.toThrow("cannot decode");
    expect(joined(read)).toEqual(joined(chunks));
  });

  it("fails every read once the worker is gone, after what came until then", async () => {
    const { decoder, messages, quiet } = connected(packets(30));
    const read: DecodedChunk[] = [];
    const reading = async () => {
      for await (const chunk of decoder.read(FILE, 0, 30)) {
        read.push(taken(chunk));
        if (read.length > 1) continue;
        await quiet();
        decoder.fail(new Error("the worker stopped"));
      }
    };
    await expect(reading()).rejects.toThrow("the worker stopped");
    expectAbout(secondsOf(read), AHEAD_SECONDS);
    expect(secondsOf(read)).toBeCloseTo(sum(messages));
    await expect(all(decoder.read(FILE, 0, 5))).rejects.toThrow("the worker stopped");
  });
});

describe("the worker", () => {
  it("says that it is here before it is asked for anything", async () => {
    const { port1, port2 } = new MessageChannel();
    ports.push(port1, port2);
    const first = new Promise((resolve) =>
      port1.addEventListener("message", ({ data }) => resolve(data), { once: true }),
    );
    port1.start();
    serveDecoder(port2, () => all([] as never) as never);
    expect(await first).toEqual({ kind: "ready" });
  });
});

describe("where the worker breaks down", () => {
  it("goes on with the next sample on the page", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const chunks = packets(10);
    const { decoder, read } = connected(chunks);
    // On the page, chunks begin elsewhere than where the worker stopped.
    const here = vi.fn((from: number) => read(FILE, Math.max(from - 0.03, 0), 10));
    const heard: DecodedChunk[] = [];
    for await (const chunk of readOn((from) => decoder.read(FILE, from, 10), here, 0)) {
      heard.push(taken(chunk));
      if (heard.length === 4) decoder.fail(new Error("the worker stopped"));
    }
    expect(here).toHaveBeenCalledTimes(1);
    expect(here.mock.calls[0]?.[0]).toBeGreaterThan(0.4);
    expect(joined(heard)).toEqual(joined(chunks));
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("does not where nobody listens any more", async () => {
    const { decoder } = connected(packets(5));
    const over = new AbortController();
    const here = vi.fn(() => all([] as never) as never);
    const read = readOn((from) => decoder.read(FILE, from, 5), here, 0, over.signal);
    await read.next();
    over.abort();
    decoder.fail(new Error("the worker stopped"));
    expect((await read.next()).done).toBe(true);
    expect(here).not.toHaveBeenCalled();
  });
});
