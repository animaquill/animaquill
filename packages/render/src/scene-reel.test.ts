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
    isLive: false,
    late: 0,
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

/** A scene on a slow machine, in the time of its clip: how long each thing takes is in frames. */
function slowly(options: {
  readonly isLive: boolean;
  /** Starting over and getting to a frame. */
  readonly startOver: number;
  /** One frame more. */
  readonly goOn: number;
  readonly late?: number;
}) {
  let position: number | undefined;
  let job: { frame: number; left: number; done: (reached: boolean) => void } | undefined;
  let shown: HeldPicture | undefined;
  const seen: number[] = [];
  const show = (picture: HeldPicture) => {
    if (shown !== picture) shown?.replace();
    shown = picture;
    if (seen.at(-1) !== picture.frame) seen.push(picture.frame);
  };
  const reel: SceneReel = new SceneReel({
    isLive: options.isLive,
    late: options.late ?? 0,
    seek(frame) {
      job?.done(false);
      const isNext = position !== undefined && frame === position + 1;
      return new Promise((done) => {
        job = { frame, left: isNext ? options.goOn : options.startOver, done };
      });
    },
    show,
    shows: (picture) => shown === picture,
    failed: () => expect.unreachable("it always gets there"),
    join: (bytes, changed) => new FrameBudget(30 * BYTES).join(bytes, changed),
  });
  const settle = async () => {
    for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
  };
  /** The machine works for as long as one frame of the clip shows. */
  const work = async () => {
    let time = 1;
    await settle();
    while (job && time > 0) {
      const spent = Math.min(job.left, time);
      job.left -= spent;
      time -= spent;
      if (job.left > 0) return;
      const { frame, done } = job;
      job = undefined;
      position = frame;
      const image = { width: 10, height: 10, close: () => {} };
      reel.take(new HeldPicture(image as unknown as ImageBitmap, frame, 1));
      done(true);
      await settle();
    }
  };
  const want = (frame: number) =>
    reel.want(
      Array.from({ length: Math.min(frame + 1, SceneReel.ahead) }, (_, index) => frame - index),
    );
  return { reel, seen, shown: () => shown?.frame, want, work };
}

/** Plays that many frames of it, whether or not there is a picture. */
async function playThrough(scene: ReturnType<typeof slowly>, frames: number) {
  for (let frame = frames - 1; frame >= 0; frame -= 1) {
    scene.want(frame);
    await scene.work();
  }
  return scene.seen.length;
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

  it("shows a part of it where starting over takes longer than a stretch of it", async () => {
    const scene = slowly({ isLive: true, startOver: 45, goOn: 0.5 });
    expect(await playThrough(scene, 600)).toBeGreaterThan(140);
    // They come in the order of the clip, as many as there is time for.
    expect(scene.seen).toEqual(scene.seen.toSorted((a, b) => b - a));
    expect(scene.reel.late).toBeGreaterThan(40);
    // Knowing that from the last time, it is there sooner.
    const again = slowly({ isLive: true, startOver: 45, goOn: 0.5, late: scene.reel.late });
    await playThrough(again, 600);
    expect(again.seen[0]).toBeGreaterThan(scene.seen[0] as number);
  });

  it("shows nearly all of it where that is quick", async () => {
    const scene = slowly({ isLive: true, startOver: 5, goOn: 0.3 });
    expect(await playThrough(scene, 600)).toBeGreaterThan(580);
    const slower = slowly({ isLive: true, startOver: 12, goOn: 0.5 });
    expect(await playThrough(slower, 600)).toBeGreaterThan(440);
  });

  it("leaves out nothing in an export, however long each frame takes", async () => {
    const scene = slowly({ isLive: false, startOver: 45, goOn: 3, late: 20 });
    for (let frame = 199; frame >= 0; frame -= 1) {
      scene.want(frame);
      for (let time = 0; scene.shown() !== frame; time += 1) {
        expect(time).toBeLessThan(200);
        await scene.work();
      }
    }
    expect(scene.seen).toEqual(Array.from({ length: 200 }, (_, index) => 199 - index));
  });
});
