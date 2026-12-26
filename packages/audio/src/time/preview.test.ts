import { describe, expect, it, vi } from "vitest";
import { serveDecoder } from "../engine/decode-port.ts";
import { sound } from "../engine/test-support.ts";
import { PreviewStretches } from "./preview.ts";
import { Decoder } from "./reader-port.ts";
import type { OpenStretch, Stretcher, StretchRequest } from "./stretch-port.ts";
import { StretchReader } from "./stretch-reader.ts";
import { at, MadeReader, readAll, same, voice } from "./test-support.ts";

vi.setConfig({ testTimeout: 60_000 });

const FILE = new Blob();
const SECONDS = 12;
const spoken = voice(18);
const played = sound({ end: SECONDS, time: at(1.25) });
const fileOf = () => Promise.resolve(FILE);
/** What it plays, made in one go. */
const wanted = () => readAll(new StretchReader(new MadeReader(spoken), at(1.25)), 0, SECONDS);

describe("sounds of the preview at another speed", () => {
  it("have whole tables, also where the clip that asked for them first is closed", async () => {
    const { port1, port2 } = new MessageChannel();
    let goOn = () => {};
    const more = new Promise<void>((resolve) => (goOn = resolve));
    const halfway = vi.fn();
    serveDecoder(port2, async function* (_file, from, to) {
      let left = 60;
      for await (const chunk of new MadeReader(spoken).read(from, to)) {
        left -= 1;
        if (left === 0) {
          halfway();
          await more;
        }
        yield chunk;
      }
    });
    port2.start();
    const decoder = new Decoder(port1);
    port1.start();
    const stretches = new PreviewStretches({ fileOf, decoder: () => decoder });
    const first = stretches.open(played, FILE, "wait");
    const reading = first.reader.read(0, SECONDS)[Symbol.asyncIterator]().next();
    await vi.waitFor(() => expect(halfway).toHaveBeenCalled());
    first.close();
    goOn();
    await reading;
    const second = stretches.open(played, FILE, "wait");
    expect(same(await readAll(second.reader, 0, SECONDS), await wanted())).toBe(true);
    second.close();
    port1.close();
  });

  it("go on here with the next sample, where the worker that changes speeds breaks down", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    let isBroken = false;
    const open = ({ map }: StretchRequest): OpenStretch => {
      const reader = new StretchReader(new MadeReader(spoken), map);
      return {
        key: reader.key,
        async *read(from, to) {
          let left = 5;
          for await (const chunk of reader.read(from, to)) {
            isBroken ||= left === 0;
            if (isBroken) throw new Error("the worker stopped");
            left -= 1;
            yield chunk;
          }
        },
        prepare: () => Promise.resolve(),
        close: () => undefined,
      };
    };
    const stretches = new PreviewStretches({
      fileOf,
      read: (_file, from, to) => new MadeReader(spoken).read(from, to),
      stretcher: () => ({ open }) as unknown as Stretcher,
    });
    const { reader, close } = stretches.open(played, FILE, "wait");
    expect(same(await readAll(reader, 0, SECONDS), await wanted())).toBe(true);
    expect(isBroken).toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);
    close();
    warn.mockRestore();
  });

  it("do not go on here once their clip is closed", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    let isClosed = false;
    const open = ({ map }: StretchRequest): OpenStretch => {
      const reader = new StretchReader(new MadeReader(spoken), map);
      return {
        key: reader.key,
        async *read(from, to) {
          for await (const chunk of reader.read(from, to)) {
            if (isClosed) throw new Error("closed");
            yield chunk;
          }
        },
        prepare: () => Promise.resolve(),
        close: () => void (isClosed = true),
      };
    };
    const read = vi.fn((_file: Blob, from: number, to: number) =>
      new MadeReader(spoken).read(from, to),
    );
    const stretcher = () => ({ open }) as unknown as Stretcher;
    const stretches = new PreviewStretches({ fileOf, read, stretcher });
    const { reader, close } = stretches.open(played, FILE, "wait");
    const chunks = reader.read(0, SECONDS)[Symbol.asyncIterator]();
    expect((await chunks.next()).done).toBe(false);
    close();
    expect((await chunks.next()).done).toBe(true);
    expect(read).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});
