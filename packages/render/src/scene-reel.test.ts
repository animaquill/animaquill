import { describe, expect, it } from "vitest";
import { FrameBudget } from "./frame-budget.ts";
import { SceneReel } from "./scene-reel.ts";
import { HeldPicture } from "./scenes.ts";

const BYTES = 10 * 10 * 4;

/** A scene that gets anywhere at once, and keeps what it was asked for. */
function play(room: number) {
  const budget = new FrameBudget(room * BYTES);
  const seeks: number[] = [];
  const open = new Set<number>();
  let shown: HeldPicture | undefined;
  let mostOpen = 0;
  let failed = 0;
  let stuck = false;
  const reel: SceneReel = new SceneReel({
    async seek(frame) {
      seeks.push(frame);
      await Promise.resolve();
      if (stuck) return false;
      open.add(frame);
      mostOpen = Math.max(mostOpen, open.size);
      const image = { width: 10, height: 10, close: () => open.delete(frame) };
      reel.take(new HeldPicture(image as unknown as ImageBitmap, frame, 1));
      return true;
    },
    show(picture) {
      if (shown !== picture) shown?.replace();
      shown = picture;
    },
    shows: (picture) => shown === picture,
    failed: () => (failed += 1),
    join: (bytes, changed) => budget.join(bytes, changed),
  });
  const coming = (from: number) =>
    Array.from({ length: Math.min(from + 1, 60) }, (_, by) => from - by);
  const settle = async () => {
    for (let turn = 0; turn < 400; turn += 1) await Promise.resolve();
  };
  return {
    reel,
    budget,
    seeks,
    open,
    settle,
    want: (frame: number) => reel.want(coming(frame)),
    shown: () => shown?.frame,
    mostOpen: () => mostOpen,
    failed: () => failed,
    stick: () => (stuck = true),
  };
}

/** How often the scene had to start over: it only goes on by itself. */
const restarts = (seeks: readonly number[]) =>
  seeks.filter((frame, index) => index > 0 && frame <= (seeks[index - 1] as number)).length;

describe("a scene that keeps count, backwards", () => {
  it("shows every frame, starts over a few times only, and stays within its room", async () => {
    const scene = play(20);
    for (let frame = 99; frame >= 0; frame -= 1) {
      scene.want(frame);
      await scene.settle();
      expect(scene.shown()).toBe(frame);
    }
    expect(restarts(scene.seeks)).toBeLessThanOrEqual(12);
    // One more is on its way in while another goes.
    expect(scene.mostOpen()).toBeLessThanOrEqual(22);
    expect(scene.failed()).toBe(0);
    scene.reel.close();
    expect([...scene.open]).toEqual([0]);
    expect(scene.budget.held).toBe(0);
    expect(scene.budget.size).toBe(0);
  });

  it("works with room for a single picture", async () => {
    const scene = play(1);
    for (let frame = 5; frame >= 0; frame -= 1) {
      scene.want(frame);
      await scene.settle();
      expect(scene.shown()).toBe(frame);
    }
  });

  it("says so when the scene does not get there", async () => {
    const scene = play(20);
    scene.stick();
    scene.want(40);
    await scene.settle();
    expect(scene.failed()).toBe(1);
  });
});
