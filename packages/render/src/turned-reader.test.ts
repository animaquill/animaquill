import { describe, expect, it } from "vitest";
import type { TimedFrame } from "./cursor.ts";
import { TurnedReader } from "./turned-reader.ts";

interface Frame extends TimedFrame {
  readonly by: "cursor" | "back";
}

/** Ten frames a second. */
function read(still = false) {
  let open = 0;
  let opened = 0;
  const frame = (by: Frame["by"], index: number): Frame => {
    open += 1;
    return { by, timestamp: index / 10, close: () => (open -= 1) };
  };
  const source = {
    async *samples(seconds: number) {
      for (let index = Math.max(Math.floor(seconds * 10 + 1e-6), 0); index < 100; index += 1) {
        yield frame("cursor", index);
      }
    },
    backwards: () => ({ rounding: () => Promise.resolve(0) }),
  };
  const back = () => {
    opened += 1;
    let last: Frame | undefined;
    return {
      at(seconds: number) {
        last?.close();
        last = frame("back", Math.max(Math.ceil(seconds * 10 - 1e-6) - 1, 0));
        return Promise.resolve(last);
      },
      takeCold: () => false,
      giveUpUnlessLeadsTo: () => false,
      close() {
        last?.close();
        last = undefined;
        return Promise.resolve();
      },
    };
  };
  const reader = new TurnedReader<Frame>(source, back, still);
  return { reader, open: () => open, opened: () => opened };
}

const NUMBERS = [5, 4.9, 4.8, 4.7, 4.8, 4.9, 5, 5.1, 5.2, 5.1, 5];

describe("a clip that plays backwards", () => {
  it("has the frame before each moment, whichever way people play it", async () => {
    const { reader, open } = read();
    const by: string[] = [];
    for (const seconds of NUMBERS) {
      const frame = await reader.at(seconds);
      expect(frame?.timestamp).toBeCloseTo(seconds - 0.1);
      by.push(frame?.by ?? "");
    }
    // From the third step forwards on it is a matter of going on.
    expect(by.map((each) => each[0]).join("")).toBe("bbbbbbcccbb");
    await reader.close();
    expect(open()).toBe(0);
  });

  it("only reads the one frame of a still, the one before its moment too", async () => {
    const { reader, open, opened } = read(true);
    for (const _ of [1, 2, 3]) expect((await reader.at(2))?.timestamp).toBeCloseTo(1.9);
    expect(opened()).toBe(0);
    await reader.close();
    expect(open()).toBe(0);
  });
});
