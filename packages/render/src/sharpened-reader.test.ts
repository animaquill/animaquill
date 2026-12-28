import { describe, expect, it, vi } from "vitest";
import type { FrameReader } from "./cursor.ts";
import { SharpenedReader } from "./sharpened-reader.ts";

const settled = () => new Promise<void>((resolve) => setTimeout(resolve));

function setup() {
  const open = new Set<string>();
  const log: string[] = [];
  const frame = (timestamp: number, size: string) => {
    const name = `${timestamp} ${size}`;
    if (open.has(name)) throw new Error(`${name} is open`);
    open.add(name);
    return {
      timestamp,
      size,
      close() {
        if (!open.delete(name)) throw new Error(`${name} closed twice`);
      },
    };
  };
  type Frame = ReturnType<typeof frame>;
  /** Keeps what it hands out open until the next question, as `ReverseReader` does. */
  let last: Frame | undefined;
  const letGo = () => {
    last?.close();
    last = undefined;
  };
  const inner: FrameReader<Frame> = {
    async at(seconds) {
      if (last?.timestamp !== seconds) {
        letGo();
        last = frame(seconds, "small");
      }
      return last;
    },
    takeCold: () => true,
    giveUpUnlessLeadsTo: () => true,
    close: async () => letGo(),
  };
  const state = {
    wanted: undefined as string | undefined,
    seen: true,
    comes: true,
    fails: false,
  };
  /** Lets the decoder give what it was asked for. */
  let decode = () => {};
  /** What giving a decoder back waits for, if anything. */
  let ending: Promise<void> | undefined;
  const holdEnd = () => {
    let go = () => {};
    ending = new Promise<void>((resolve) => (go = resolve));
    return () => {
      ending = undefined;
      go();
    };
  };
  const ready = vi.fn();
  const reader = new SharpenedReader<Frame, Frame>(inner, {
    isSeen: () => state.seen,
    wanted: ({ size }) => (size === state.wanted ? undefined : state.wanted),
    source: {
      samples([time = 0]) {
        log.push(`decodes ${time}`);
        let ended = () => {};
        const end = new Promise<void>((resolve) => (ended = resolve));
        const comes = new Promise<void>((resolve) => (decode = resolve));
        const samples: Partial<AsyncGenerator<Frame | null, void, unknown>> = {
          async next() {
            const isHere = await Promise.race([comes.then(() => true), end.then(() => false)]);
            if (!isHere) return { value: undefined, done: true };
            if (state.fails) throw new Error("Cannot decode");
            return { value: state.comes ? frame(time, "sample") : null, done: false };
          },
          async return() {
            log.push(`ends ${time}`);
            ended();
            await ending;
            return { value: undefined, done: true };
          },
        };
        return samples as AsyncGenerator<Frame | null, void, unknown>;
      },
    },
    copy: ({ timestamp }) => frame(timestamp, state.wanted ?? "none"),
    ready,
  });
  const sizeAt = async (seconds: number) => (await reader.at(seconds))?.size;
  const decoded = async () => {
    decode();
    await settled();
  };
  return { open, log, state, ready, reader, sizeAt, decoded, holdEnd };
}

describe("a frame that is larger than the ones that are kept", () => {
  it("comes for the one it stays on, and takes the place of the small one", async () => {
    const { log, open, state, ready, reader, sizeAt, decoded } = setup();
    expect(await sizeAt(3)).toBe("small");
    expect(log).toEqual([]);
    state.wanted = "large";
    expect(await sizeAt(2)).toBe("small");
    expect(await sizeAt(2)).toBe("small");
    expect(log).toEqual(["decodes 2"]);
    await decoded();
    expect(ready).toHaveBeenCalledOnce();
    expect(await sizeAt(2)).toBe("large");
    expect(await sizeAt(2)).toBe("large");
    // It gave its decoder back, and asks for none again.
    expect(log).toEqual(["decodes 2", "ends 2"]);
    // Playing on goes on with the small ones.
    state.wanted = undefined;
    expect(await sizeAt(1)).toBe("small");
    expect(open).toEqual(new Set(["1 small"]));
    await reader.close();
    expect(open.size).toBe(0);
  });

  it("is not read where the one that is there is as large", async () => {
    const { log, state, reader, sizeAt } = setup();
    // As with frames that stay as the decoder gave them.
    state.wanted = "small";
    expect(await sizeAt(2)).toBe("small");
    expect(await sizeAt(2)).toBe("small");
    expect(log).toEqual([]);
    await reader.close();
  });

  it("is given up for the next one, and closed whenever that is", async () => {
    const { log, open, state, ready, reader, sizeAt, decoded } = setup();
    state.wanted = "large";
    await sizeAt(3);
    await sizeAt(2);
    expect(log).toEqual(["decodes 3", "ends 3", "decodes 2"]);
    await settled();
    state.wanted = undefined;
    await sizeAt(2);
    await decoded();
    expect(ready).not.toHaveBeenCalled();
    expect(open).toEqual(new Set(["2 small"]));
    state.wanted = "large";
    await sizeAt(1);
    await reader.close();
    expect(open.size).toBe(0);
    // One that came and that nothing asked for any more.
    const other = setup();
    other.state.wanted = "large";
    await other.sizeAt(5);
    await other.decoded();
    await other.reader.close();
    expect(other.open.size).toBe(0);
  });

  it("stays while one of another size is on its way", async () => {
    const { open, state, sizeAt, decoded } = setup();
    state.wanted = "large";
    await sizeAt(2);
    await decoded();
    expect(await sizeAt(2)).toBe("large");
    state.wanted = "larger";
    expect(await sizeAt(2)).toBe("large");
    await decoded();
    // What shows is not closed before the next question.
    expect(open.has("2 large")).toBe(true);
    expect(await sizeAt(2)).toBe("larger");
    expect(open).toEqual(new Set(["2 small", "2 larger"]));
  });

  it("goes once the ones that are kept are as large as it shows", async () => {
    const { open, state, sizeAt, decoded } = setup();
    state.wanted = "large";
    await sizeAt(2);
    await decoded();
    expect(await sizeAt(2)).toBe("large");
    // The panel got smaller, or it plays on from here.
    state.wanted = undefined;
    expect(await sizeAt(2)).toBe("small");
    expect(open).toEqual(new Set(["2 small"]));
  });

  it("stays while nobody sees the clip, for coming back to it, and none is read then", async () => {
    const { log, open, state, sizeAt, decoded } = setup();
    state.wanted = "large";
    // One that only gets ready.
    state.seen = false;
    expect(await sizeAt(2)).toBe("small");
    expect(log).toEqual([]);
    state.seen = true;
    await sizeAt(2);
    await decoded();
    expect(await sizeAt(2)).toBe("large");
    // One step back out of the clip, which gets ready for the frame it starts with, and in again.
    state.seen = false;
    await sizeAt(2);
    expect(open.has("2 large")).toBe(true);
    state.seen = true;
    expect(await sizeAt(2)).toBe("large");
    expect(log).toEqual(["decodes 2", "ends 2"]);
    // Another frame lets go of it, also where nobody sees that.
    state.seen = false;
    await sizeAt(1);
    expect(open).toEqual(new Set(["1 small"]));
    // What is under way when it goes out of the picture ends.
    state.seen = true;
    await sizeAt(3);
    state.seen = false;
    await sizeAt(3);
    expect(log.slice(2)).toEqual(["decodes 3", "ends 3"]);
  });

  it("counts as read where it is taken before the decoder is given back", async () => {
    const { log, state, ready, sizeAt, decoded, holdEnd } = setup();
    state.wanted = "large";
    await sizeAt(2);
    const end = holdEnd();
    await decoded();
    // Something else has the picture drawn again right then.
    expect(await sizeAt(2)).toBe("large");
    expect(ready).not.toHaveBeenCalled();
    end();
    await settled();
    // The panel gets larger.
    state.wanted = "larger";
    await sizeAt(2);
    await decoded();
    expect(await sizeAt(2)).toBe("larger");
    expect(log.filter((line) => line === "decodes 2")).toHaveLength(2);
  });

  it("is not asked for over and over where it does not come", async () => {
    for (const how of [{ comes: false }, { fails: true }]) {
      const { log, state, ready, sizeAt, decoded } = setup();
      Object.assign(state, how, { wanted: "large" });
      await sizeAt(2);
      await decoded();
      expect(await sizeAt(2)).toBe("small");
      expect(ready).not.toHaveBeenCalled();
      expect(log).toEqual(["decodes 2", "ends 2"]);
      // It may work another time.
      await sizeAt(1);
      await sizeAt(2);
      expect(log.filter((line) => line === "decodes 2")).toHaveLength(2);
    }
  });
});
