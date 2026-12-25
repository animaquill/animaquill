import { describe, expect, it, vi } from "vitest";
import { serveStretch, Stretcher } from "./stretch-port.ts";
import { StretchReader } from "./stretch-reader.ts";
import { at, back, LoopedReader, MadeReader, readAll, same, tone, voice } from "./test-support.ts";

vi.setConfig({ testTimeout: 60_000 });

/** Both sides, as a page and a worker have them. */
function connected() {
  const { port1, port2 } = new MessageChannel();
  serveStretch(port2);
  port1.start();
  port2.start();
  return { stretcher: new Stretcher(port1), port: port1 };
}

describe("changing the speed in a worker", () => {
  it("gives the same samples as doing it here", async () => {
    const { stretcher, port } = connected();
    const sound = voice(30);
    for (const map of [at(1.25), back(1.5, 28)]) {
      const source = { key: "made", reader: new MadeReader(sound) };
      const there = stretcher.open({ source, map });
      const here = new StretchReader(new MadeReader(sound), map);
      expect(there.key).toBe(here.key);
      await there.prepare(2, 18);
      expect(same(await readAll(there, 2.5, 17), await readAll(here, 2.5, 17))).toBe(true);
      there.close();
    }
    port.close();
  });

  it("shares tables, also after the one that had them made is closed", async () => {
    const { stretcher, port } = connected();
    const sound = voice(18);
    const [first, second] = [new MadeReader(sound), new MadeReader(sound)];
    const one = stretcher.open({ source: { key: "made", reader: first }, map: at(1.5) });
    await one.prepare(0, 12);
    one.close();
    const two = stretcher.open({ source: { key: "made", reader: second }, map: at(1.5, 3) });
    await two.prepare(0, 10);
    expect(first.frames).toBeGreaterThan(0);
    expect(second.frames).toBe(0);
    expect((await readAll(two, 1, 2))[0]?.some((sample) => sample !== 0)).toBe(true);
    two.close();
    port.close();
  });

  it("goes on with a table after another one that has it is closed", async () => {
    const { stretcher, port } = connected();
    const sound = voice(45);
    const open = () =>
      stretcher.open({ source: { key: "made", reader: new MadeReader(sound) }, map: at(1.5) });
    const [first, second] = [open(), open()];
    // The one opened last is what the table reads from: it goes while that is going on.
    const work = first.prepare(0, 5);
    await new Promise((resolve) => setTimeout(resolve, 5));
    second.close();
    await work;
    const here = new StretchReader(new MadeReader(sound), at(1.5));
    expect(same(await readAll(first, 0, 5), await readAll(here, 0, 5))).toBe(true);
    // And a block that nobody asked for before.
    expect(same(await readAll(first, 20, 24), await readAll(here, 20, 24))).toBe(true);
    first.close();
    port.close();
  });

  it("keeps few tables that nobody has open", async () => {
    const { stretcher, port } = connected();
    const sound = tone(440, 3);
    const framesFor = async (speed: number) => {
      const reader = new MadeReader(sound);
      const opened = stretcher.open({ source: { key: "made", reader }, map: at(speed) });
      await opened.prepare(0, 1);
      opened.close();
      return reader.frames;
    };
    // As from a slider that is dragged.
    for (let step = 0; step < 20; step += 1) await framesFor(1.1 + step / 100);
    expect(await framesFor(1.29)).toBe(0);
    expect(await framesFor(1.1)).toBeGreaterThan(0);
    port.close();
  });

  it("closes what it reads from when it is closed halfway", async () => {
    for (const end of ["close", "fail"] as const) {
      const { stretcher, port } = connected();
      const sound = new MadeReader(voice(40));
      const count = { opened: 0, closed: 0 };
      const reader = {
        key: "made",
        async *read(from: number, to: number) {
          count.opened += 1;
          try {
            yield* sound.read(from, to);
          } finally {
            count.closed += 1;
          }
        },
      };
      const opened = stretcher.open({ source: { key: "made", reader }, map: at(1.25) });
      await opened.prepare(0, 30);
      const chunks = opened.read(0, 30)[Symbol.asyncIterator]();
      expect((await chunks.next()).done).toBe(false);
      expect(count.opened).toBeGreaterThan(count.closed);
      if (end === "close") opened.close();
      else stretcher.fail(new Error("the worker stopped"));
      await vi.waitFor(() => expect(count.closed).toBe(count.opened));
      // After what came until then.
      const rest = async () => {
        while (!(await chunks.next()).done);
      };
      await expect(rest()).rejects.toThrow();
      port.close();
    }
  });

  it("knows that a sound has no beginning", async () => {
    const { stretcher, port } = connected();
    const reader = new LoopedReader(tone(440, 3));
    const there = stretcher.open({ source: { key: reader.key, reader }, map: back(1.5, 2) });
    const here = new StretchReader(reader, back(1.5, 2));
    const samples = await readAll(there, 4, 6);
    expect(samples[0]?.some((sample) => Math.abs(sample) > 0.4)).toBe(true);
    expect(same(samples, await readAll(here, 4, 6))).toBe(true);
    there.close();
    port.close();
  });

  it("stops reading where nobody wants more", async () => {
    const { stretcher, port } = connected();
    const source = new MadeReader(voice(40));
    const reader = stretcher.open({ source: { key: "made", reader: source }, map: at(1.25) });
    await reader.prepare(0, 30);
    source.frames = 0;
    for await (const chunk of reader.read(0, 30)) if (chunk.start > 48_000) break;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(source.frames / 48_000).toBeLessThan(10);
    reader.close();
    port.close();
  });

  it("says what went wrong, and lets nobody wait for ever", async () => {
    const { stretcher, port } = connected();
    const broken = {
      key: "broken",
      read: (): AsyncIterable<never> => {
        throw new Error("cannot decode");
      },
    };
    const reader = stretcher.open({ source: { key: "broken", reader: broken }, map: at(2) });
    await expect(readAll(reader, 0, 1)).rejects.toThrow("cannot decode");
    await expect(reader.prepare(0, 1)).rejects.toThrow("cannot decode");

    const never = {
      key: "never",
      async *read(): AsyncGenerator<never> {
        yield await new Promise<never>(() => undefined);
      },
    };
    const stuck = stretcher.open({ source: { key: "never", reader: never }, map: at(2) });
    const waiting = [readAll(stuck, 0, 1), stuck.prepare(0, 1)].map((work) =>
      expect(work).rejects.toThrow("the worker stopped"),
    );
    stretcher.fail(new Error("the worker stopped"));
    await Promise.all(waiting);
    port.close();
  });
});
