import { describe, expect, it } from "vitest";
import { FrameCache } from "./frame-cache.ts";

function setup(room: number) {
  const made: number[] = [];
  const closed: number[] = [];
  const cache = new FrameCache<number>(
    {
      async make(index) {
        made.push(index);
        if (index === 13) throw new Error("Broken");
        return index;
      },
      bytesOf: () => 1,
      close: (frame) => closed.push(frame),
    },
    room,
  );
  const use = async (index: number) => {
    const { frame, release } = await cache.hold(index);
    release();
    return frame;
  };
  return { cache, made, closed, use };
}

/** Closing waits for the frame, which is a turn later. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe("the frames of a picture that moves", () => {
  it("are made once while there is room", async () => {
    const { made, closed, use } = setup(3);
    for (const index of [0, 1, 2, 0, 1, 2]) expect(await use(index)).toBe(index);
    await settle();
    expect(made).toEqual([0, 1, 2]);
    expect(closed).toEqual([]);
  });

  it("go when there is no room, those used longest ago first", async () => {
    const { made, closed, use } = setup(2);
    for (const index of [0, 1, 0, 2]) await use(index);
    await settle();
    expect(closed).toEqual([1]);
    await use(0);
    expect(made).toEqual([0, 1, 2]);
  });

  it("stay as long as somebody draws them, also when all of it closes", async () => {
    const { cache, closed } = setup(0);
    const first = await cache.hold(0);
    const again = await cache.hold(0);
    first.release();
    first.release();
    cache.close();
    await settle();
    expect(closed).toEqual([]);
    again.release();
    await settle();
    expect(closed).toEqual([0]);
  });

  it("that failed are tried again", async () => {
    const { cache, made } = setup(2);
    await expect(cache.hold(13)).rejects.toThrow("Broken");
    await expect(cache.hold(13)).rejects.toThrow("Broken");
    expect(made).toEqual([13, 13]);
  });
});
