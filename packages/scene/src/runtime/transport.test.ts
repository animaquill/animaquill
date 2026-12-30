import { describe, expect, it } from "vitest";
import { Transport, type TransportHooks, type Walkable } from "./transport.ts";

/**
 * A clock that goes one frame per step, or to a place before the next one, and that can be told how
 * far back it can go.
 */
function setup(
  options: {
    readonly oldest?: number;
    readonly arrived?: () => Promise<void>;
    readonly retake?: () => Promise<void>;
    readonly turn?: () => Promise<void>;
    readonly fps?: number;
  } = {},
) {
  const log: string[] = [];
  let position = -1;
  const steps: number[] = [];
  const clock: Walkable = {
    get position() {
      return position;
    },
    get stateful() {
      return options.oldest !== undefined;
    },
    step: async (target) => {
      steps.push(target);
      position = Math.min(Math.floor(position) + 1, target);
      await Promise.resolve();
    },
    rewind: (frame) => {
      if (frame < (options.oldest ?? 0)) return false;
      position = frame;
      return true;
    },
  };
  let wall = 0;
  const screen: ((at: number) => void)[] = [];
  const broken: unknown[] = [];
  const walked: number[] = [];
  const hooks: TransportHooks = {
    leaves: () => {},
    turn: options.turn ?? (() => Promise.resolve()),
    arrived: options.arrived ?? (() => Promise.resolve()),
    retake: options.retake ?? (() => Promise.resolve()),
    seeked: (request, frame, stateful) => log.push(`seeked ${request} ${frame} ${stateful}`),
    needsReplay: (request, frame) => log.push(`replay ${request} ${frame}`),
    position: (frame) => log.push(`position ${frame}`),
    left: (nonce) => log.push(`left ${nonce}`),
    walked: (frame) => walked.push(frame),
    wall: () => wall,
    onScreenFrame: (run) => screen.push(run),
    broke: (error) => broken.push(error),
    fps: options.fps ?? 10,
  };
  const settled = async () => {
    for (let turn = 0; turn < 50; turn += 1) await Promise.resolve();
  };
  return {
    transport: new Transport(clock, hooks),
    log,
    broken,
    walked,
    steps,
    settled,
    position: () => position,
    setPosition: (frame: number) => (position = frame),
    /** Time goes on by itself, as while a frame is drawn. */
    timePasses: (ms: number) => (wall += ms),
    /** A frame of the screen, which the page gets to a little after it. */
    screenFrame: async (at: number, late = 0) => {
      wall = at + late;
      const next = screen.splice(0);
      for (const run of next) run(at);
      await settled();
    },
    screen,
  };
}

describe("Transport", () => {
  it("walks to a frame and says so", async () => {
    const { transport, log, settled } = setup();
    transport.seek(1, 3);
    await settled();
    expect(log).toEqual(["seeked 1 3 false"]);
  });

  it("says how far it got on the way", async () => {
    const { transport, walked, settled } = setup();
    transport.seek(1, 3);
    await settled();
    expect(walked).toEqual([0, 1, 2, 3]);
  });

  it("says so as well when it is there already", async () => {
    const { transport, log, settled, setPosition } = setup();
    setPosition(3);
    transport.seek(1, 3);
    await settled();
    expect(log).toEqual(["seeked 1 3 false"]);
  });

  it("goes back when it can", async () => {
    const { transport, log, settled, setPosition } = setup();
    setPosition(10);
    transport.seek(1, 3);
    await settled();
    expect(log).toEqual(["seeked 1 3 false"]);
  });

  it("says when it cannot go back", async () => {
    const { transport, log, settled, setPosition } = setup({ oldest: 5 });
    setPosition(10);
    transport.seek(1, 3);
    await settled();
    expect(log).toEqual(["replay 1 3"]);
  });

  it("follows the latest request, and answers that one", async () => {
    const { transport, log, settled, steps } = setup();
    transport.seek(1, 100);
    await Promise.resolve();
    transport.seek(2, 2);
    await settled();
    expect(log).toEqual(["seeked 2 2 false"]);
    expect(steps.at(-1)).toBeLessThan(100);
  });

  it("turns around when a walk gets overtaken by a request behind it", async () => {
    const { transport, log, settled } = setup();
    transport.seek(1, 100);
    await Promise.resolve();
    await Promise.resolve();
    transport.seek(2, 0);
    await settled();
    expect(log).toEqual(["seeked 2 0 false"]);
  });

  it("does not answer for a frame that nobody wants any more", async () => {
    const { promise, resolve } = Promise.withResolvers<void>();
    const { transport, log, settled } = setup({ arrived: () => promise });
    transport.seek(1, 2);
    await settled();
    transport.seek(2, 4);
    resolve();
    await settled();
    expect(log).toEqual(["seeked 2 4 false"]);
  });

  it("tells who it is going to need a new scene for", async () => {
    const { transport, log, settled, setPosition } = setup({ oldest: 5 });
    setPosition(10);
    transport.seek(1, 20);
    await Promise.resolve();
    transport.seek(2, 1);
    await settled();
    expect(log).toEqual(["replay 2 1"]);
  });

  describe("where a little further on is as good", () => {
    it("stays where it is when it cannot go back, and says where that is", async () => {
      const { transport, log, position, settled, setPosition } = setup({ oldest: 9 });
      setPosition(9);
      transport.seek(1, 5, 4);
      await settled();
      expect(log).toEqual(["seeked 1 9 true"]);
      expect(position()).toBe(9);
    });

    it("goes to the frame when it can, or has yet to get there", async () => {
      const { transport, log, settled, setPosition } = setup();
      setPosition(9);
      transport.seek(1, 5, 4);
      await settled();
      transport.seek(2, 7, 4);
      await settled();
      expect(log).toEqual(["seeked 1 5 false", "seeked 2 7 false"]);
    });

    it("says when it is too far on, and when only the frame itself will do", async () => {
      const { transport, log, settled, setPosition } = setup({ oldest: 9 });
      setPosition(9);
      transport.seek(1, 4, 4);
      await settled();
      transport.seek(2, 5, 4);
      await settled();
      transport.seek(3, 5);
      await settled();
      expect(log).toEqual(["replay 1 4", "seeked 2 9 true", "replay 3 5"]);
    });

    it("counts from where it gets to with what it was at", async () => {
      const { transport, log, settled, setPosition, screenFrame } = setup({ oldest: 100 });
      setPosition(9);
      transport.play({ frame: 9, at: 0, rate: 1 });
      const step = screenFrame(120);
      // It is halfway to the next frame when somebody pauses.
      transport.pause();
      transport.seek(1, 8, 4);
      await step;
      await settled();
      expect(log).toEqual(["seeked 1 10 true"]);
    });
  });

  it("does not keep it to itself when walking fails", async () => {
    const { transport, log, broken, settled } = setup({
      arrived: () => Promise.reject(new Error("broken")),
    });
    transport.seek(1, 2);
    await settled();
    expect(log).toEqual([]);
    expect(broken).toHaveLength(1);
    transport.seek(2, 3);
    await settled();
    expect(broken).toHaveLength(2);
  });

  describe("playing", () => {
    it.each([
      [{ frame: 10, at: 1000, rate: 1 }, 1000, 10],
      [{ frame: 10, at: 1000, rate: 1 }, 2000, 70],
      [{ frame: 10, at: 1000, rate: 2 }, 2000, 130],
      [{ frame: 0, at: 0, rate: 1 }, 16, 0],
      [{ frame: 0, at: 0, rate: 1 }, 17, 1],
      [{ frame: 10, at: 1000, rate: 1, last: 69 }, 2000, 69],
      [{ frame: 10, at: 1000, rate: 1, last: 71 }, 2000, 70],
    ])("works out the frame from the base %j at %d", async (base, at, frame) => {
      const { transport, position, screenFrame, setPosition } = setup({ fps: 60 });
      setPosition(frame - 2);
      transport.play(base);
      await screenFrame(at);
      expect(position()).toBe(frame);
    });

    it("stays on the last frame until it hears more, also for what changed on it", async () => {
      const seen: number[] = [];
      const context = setup({
        arrived: () => {
          seen.push(context.position());
          return Promise.resolve();
        },
      });
      const { transport, screenFrame, setPosition } = context;
      setPosition(0);
      transport.play({ frame: 0, at: 0, rate: 1, last: 2 });
      for (const at of [100, 200, 300, 400]) await screenFrame(at);
      expect(seen).toEqual([1, 2]);
      transport.refresh();
      await screenFrame(500);
      expect(seen).toEqual([1, 2, 2]);
      // The clip got longer meanwhile.
      transport.play({ frame: 0, at: 0, rate: 1, last: 9 });
      await screenFrame(600);
      expect(seen).toEqual([1, 2, 2, 6]);
    });

    it.each([0, 0.3, -0.3, 1.2, -1.2])(
      "shows each frame for as long as the last where the clocks of two pages are %d ms apart",
      async (apart) => {
        const { transport, position, screenFrame, setPosition } = setup({ fps: 30 });
        setPosition(0);
        const shown: number[] = [];
        const refresh = 1000 / 60;
        for (let count = 0; count < 120; count += 1) {
          // It hears of the time every now and then. A frame begins right at a refresh by that, but
          // for what the clocks are apart, and that is never the same twice.
          if (count % 16 === 0)
            transport.play({
              frame: count >> 1,
              at: count * refresh + apart + (((count / 16) % 3) - 1) * 0.1,
              rate: 1,
            });
          await screenFrame(count * refresh);
          shown.push(position());
        }
        const times = new Map<number, number>();
        for (const frame of shown) times.set(frame, (times.get(frame) ?? 0) + 1);
        // Where it begins and where it ends is not all of a frame.
        const whole = [...times.values()].slice(2, -1);
        expect(new Set(whole)).toEqual(new Set([2]));
      },
    );

    it("follows the time on frames of the screen, and says where it is", async () => {
      const { transport, log, screenFrame, setPosition } = setup();
      setPosition(0);
      transport.play({ frame: 0, at: 0, rate: 1 });
      await screenFrame(300);
      await screenFrame(500);
      expect(log).toEqual(["position 3", "position 5"]);
    });

    it("shows each frame for as long as the last, however late it gets to those of the screen", async () => {
      const { transport, position, screenFrame, setPosition } = setup({ fps: 30 });
      setPosition(0);
      // Halfway between two frames of the screen, as whoever says so sees to it.
      transport.play({ frame: 0, at: -1000 / 120, rate: 1 });
      const lates = [3, 14, 1, 9, 12, 2, 16];
      const shown: number[] = [];
      for (let count = 0; count < 40; count += 1) {
        await screenFrame((count * 1000) / 60, lates[count % lates.length]);
        shown.push(position());
      }
      expect(shown).toEqual(Array.from({ length: 40 }, (_, count) => count >> 1));
    });

    it("is where it should be by now on a page that gets to a frame of the screen after its turn", async () => {
      const { transport, position, screenFrame, setPosition } = setup();
      setPosition(0);
      transport.play({ frame: 0, at: 0, rate: 1 });
      await screenFrame(95, 10);
      expect(position()).toBe(0);
      await screenFrame(195, 40);
      expect(position()).toBe(2);
    });

    it("goes from part to part of a frame where the clip is in slow motion", async () => {
      const { transport, log, steps, screenFrame } = setup();
      const time = { map: { zero: 0, direction: 1 as const, speed: 0.5 }, clock: 0 };
      transport.play({ frame: 0, at: 0, rate: 1, time });
      await screenFrame(0);
      await screenFrame(120);
      await screenFrame(200);
      await screenFrame(300);
      expect(log).toEqual(["position 0", "position 0.5", "position 1", "position 1.5"]);
      expect(steps).toEqual([0, 0.5, 1, 1.5]);
    });

    it("skips frames of the scene where the clip is faster", async () => {
      const { transport, log, steps, screenFrame } = setup();
      const time = { map: { zero: 0.3, direction: 1 as const, speed: 2 }, clock: 0.1 };
      transport.play({ frame: 0, at: 0, rate: 1, time });
      await screenFrame(0);
      await screenFrame(100);
      expect(log).toEqual(["position 5", "position 7"]);
      // It still goes over every frame on the way, which is where its code runs.
      expect(steps).toEqual([5, 5, 5, 5, 5, 5, 7, 7]);
    });

    it("does nothing while the frame has not changed", async () => {
      const { transport, log, screenFrame, setPosition } = setup();
      setPosition(0);
      transport.play({ frame: 0, at: 0, rate: 1 });
      await screenFrame(50);
      await screenFrame(90);
      expect(log).toEqual([]);
    });

    it("stops when paused", async () => {
      const { transport, log, screenFrame, screen, setPosition } = setup();
      setPosition(0);
      transport.play({ frame: 0, at: 0, rate: 1 });
      await screenFrame(100);
      transport.pause();
      await screenFrame(1000);
      expect(log).toEqual(["position 1"]);
      expect(screen).toHaveLength(0);
    });

    it("takes a new base without starting a second loop", async () => {
      const { transport, screen, setPosition, screenFrame } = setup();
      setPosition(0);
      transport.play({ frame: 0, at: 0, rate: 1 });
      transport.play({ frame: 0, at: 100, rate: 1 });
      await screenFrame(100);
      expect(screen).toHaveLength(1);
    });

    it("keeps one loop, however often it starts and stops", async () => {
      const { transport, screen, setPosition, screenFrame } = setup();
      setPosition(0);
      const base = { frame: 0, at: 0, rate: 1 };
      transport.play(base);
      transport.pause();
      transport.play(base);
      transport.pause();
      transport.play(base);
      expect(screen).toHaveLength(1);
      await screenFrame(100);
      expect(screen).toHaveLength(1);
    });

    it("waits for a correction backwards to pass, and does not jump", async () => {
      const { transport, log, screenFrame, setPosition } = setup();
      setPosition(5);
      transport.play({ frame: 3, at: 0, rate: 1 });
      await screenFrame(100);
      expect(log).toEqual([]);
      await screenFrame(300);
      expect(log).toEqual(["position 6"]);
    });

    it("answers a seek for the frame it asked for, also when playing starts right after it", async () => {
      let done = () => {};
      const arrived = () => new Promise<void>((resolve) => (done = resolve));
      const { transport, log, settled, screenFrame } = setup({ arrived });
      transport.seek(1, 3);
      transport.play({ frame: 3, at: 0, rate: 1 });
      await settled();
      await screenFrame(1000);
      done();
      await settled();
      expect(log).toEqual(["seeked 1 3 false"]);
      await screenFrame(2000);
      done();
      await settled();
      expect(log).toEqual(["seeked 1 3 false", "position 23"]);
    });

    it("says where it is, also with the next frame already wanted when it gets there", async () => {
      let done = () => {};
      const arrived = () => new Promise<void>((resolve) => (done = resolve));
      const { transport, log, settled, screenFrame } = setup({ arrived });
      transport.play({ frame: 0, at: 0, rate: 1 });
      await screenFrame(100);
      await screenFrame(200);
      await settled();
      done();
      await settled();
      expect(log).toEqual(["position 1"]);
    });

    it("hears what was said during a frame that took long, and does not wait after others", async () => {
      const seen: string[] = [];
      let took = 0;
      const context = setup({
        arrived: () => {
          seen.push("drawn");
          context.timePasses(took);
          return Promise.resolve();
        },
        turn: () => {
          seen.push("heard");
          return Promise.resolve();
        },
      });
      const { transport, screenFrame, setPosition } = context;
      setPosition(0);
      transport.play({ frame: 0, at: 0, rate: 1 });
      await screenFrame(100);
      took = 1000;
      await screenFrame(200);
      expect(seen).toEqual(["drawn", "drawn", "heard"]);
    });

    it("goes where it hears after a long frame that it is to go, and not to what was next", async () => {
      const said = [() => context.transport.pause(), () => context.transport.seek(1, 2)];
      let isFirst = true;
      const context = setup({
        arrived: () => {
          // The screen went on during the first one, so that there is a next frame to go to.
          if (isFirst) {
            const now = context.timePasses(1000);
            for (const run of context.screen.splice(0)) run(now);
          }
          isFirst = false;
          return Promise.resolve();
        },
        turn: () => {
          for (const hear of said.splice(0)) hear();
          return Promise.resolve();
        },
      });
      const { transport, log, screenFrame, setPosition } = context;
      setPosition(0);
      transport.play({ frame: 0, at: 0, rate: 1 });
      await screenFrame(100);
      expect(log).toEqual(["position 1", "seeked 1 2 false"]);
    });

    it("stops playing for a seek", async () => {
      const { transport, log, screenFrame, settled, setPosition } = setup();
      setPosition(0);
      transport.play({ frame: 0, at: 0, rate: 1 });
      transport.seek(1, 2);
      await settled();
      await screenFrame(1000);
      expect(log).toEqual(["seeked 1 2 false"]);
    });

    it("takes no time at all as a reason to stand still", async () => {
      const { transport, screen } = setup();
      transport.play({ frame: 0, at: 0, rate: 0 });
      expect(screen).toHaveLength(0);
    });
  });

  describe("seeing a frame again as it is", () => {
    /** Says what was drawn, in order, and lets each picture take as long as the test wants. */
    function recorded() {
      const seen: string[] = [];
      let release: () => void = () => {};
      const picture = (what: string) => () => {
        seen.push(what);
        return new Promise<void>((done) => (release = done));
      };
      const context = setup({ arrived: picture("arrived"), retake: picture("retake") });
      const finish = async () => {
        release();
        await context.settled();
      };
      return { ...context, seen, finish };
    }

    it("runs nothing of the project and tells nobody, standing still or playing", async () => {
      const { transport, seen, log, steps, settled, setPosition, finish } = recorded();
      setPosition(4);
      transport.retake();
      await settled();
      await finish();
      transport.play({ frame: 4, at: 0, rate: 1 });
      transport.retake();
      await settled();
      await finish();
      expect(seen).toEqual(["retake", "retake"]);
      expect(log).toEqual([]);
      expect(steps).toEqual([]);
    });

    it("is nothing before the first frame", async () => {
      const { transport, seen, settled } = recorded();
      transport.retake();
      await settled();
      expect(seen).toEqual([]);
    });

    it("does not happen on the way to another frame, which is seen anyway", async () => {
      const { transport, seen, log, settled, setPosition, finish } = recorded();
      setPosition(0);
      transport.seek(1, 3);
      transport.retake();
      await settled();
      await finish();
      expect(seen).toEqual(["arrived"]);
      expect(log).toEqual(["seeked 1 3 false"]);
    });

    it("happens after a frame that was being seen already", async () => {
      const { transport, seen, log, settled, setPosition, finish } = recorded();
      setPosition(3);
      transport.seek(1, 3);
      await settled();
      transport.retake();
      transport.retake();
      await finish();
      await finish();
      expect(seen).toEqual(["arrived", "retake"]);
      expect(log).toEqual(["seeked 1 3 false"]);
    });

    it("lets go of the frame before the next one is asked for", async () => {
      const { transport, seen, log, settled, setPosition, finish } = recorded();
      setPosition(3);
      transport.retake();
      await settled();
      transport.seek(1, 5);
      await finish();
      await finish();
      expect(seen).toEqual(["retake", "arrived"]);
      expect(log).toEqual(["seeked 1 5 false"]);
    });
  });

  describe("drawing a frame again", () => {
    it("gets there again where it stands, and tells nobody it was asked", async () => {
      let arrivals = 0;
      const { transport, log, settled, setPosition } = setup({
        arrived: async () => void (arrivals += 1),
      });
      setPosition(4);
      transport.refresh();
      await settled();
      expect(arrivals).toBe(1);
      expect(log).toEqual(["position 4"]);
    });

    it("is nothing before the first frame, or while playing gets to another frame anyway", async () => {
      const drawn: number[] = [];
      const { transport, settled, setPosition, position, screenFrame } = setup({
        arrived: async () => void drawn.push(position()),
      });
      transport.refresh();
      await settled();
      expect(drawn).toEqual([]);
      setPosition(0);
      transport.play({ frame: 0, at: 0, rate: 1 });
      transport.refresh();
      await screenFrame(50);
      expect(drawn).toEqual([]);
      await screenFrame(100);
      await screenFrame(150);
      expect(drawn).toEqual([1]);
    });

    it("gets there again while playing stands still on a frame of the clip, once", async () => {
      let arrivals = 0;
      const { transport, settled, setPosition, position, screenFrame } = setup({
        arrived: async () => void (arrivals += 1),
      });
      setPosition(4);
      // A freeze: seconds of the clip go by, and the scene stays at the same place.
      const time = { map: { zero: 0.4, direction: 1 as const, speed: 0 }, clock: 0 };
      transport.play({ frame: 0, at: 0, rate: 1, time });
      await screenFrame(100);
      expect(arrivals).toBe(0);
      transport.refresh();
      await settled();
      await screenFrame(200);
      await screenFrame(300);
      expect(arrivals).toBe(1);
      expect(position()).toBe(4);
    });

    it("is not lost when playing stops before the next frame of the screen", async () => {
      let arrivals = 0;
      const { transport, settled, setPosition } = setup({
        arrived: async () => void (arrivals += 1),
      });
      setPosition(4);
      transport.play({ frame: 4, at: 0, rate: 1 });
      transport.refresh();
      transport.pause();
      await settled();
      expect(arrivals).toBe(1);
    });

    it("on the way somewhere, gets there once more, with what changed on the way", async () => {
      const drawn: number[] = [];
      let value = 1;
      let release: () => void = () => {};
      const { transport, settled, setPosition, log } = setup({
        arrived: () => {
          drawn.push(value);
          return new Promise<void>((done) => (release = done));
        },
      });
      setPosition(4);
      transport.seek(1, 4);
      await settled();
      // The value changes after the frame read it, while it is still on its way to the screen.
      value = 2;
      transport.refresh();
      transport.refresh();
      release();
      await settled();
      release();
      await settled();
      expect(drawn).toEqual([1, 2]);
      expect(log).toEqual(["seeked 1 4 false", "position 4"]);
    });
  });

  describe("on a frame that is behind what was asked for, until another page takes over", () => {
    /** Notes what it draws and what it takes pictures of. It cannot go back. */
    const passed = () => {
      const seen: string[] = [];
      const context = setup({
        oldest: 1000,
        arrived: async () => void seen.push(`drawn ${context.position()}`),
        retake: async () => void seen.push(`taken ${context.position()}`),
      });
      context.setPosition(100);
      return { ...context, seen };
    };

    it("draws nothing for what changed as its loop started over, and says no position", async () => {
      const { transport, seen, log, settled, screenFrame } = passed();
      transport.play({ frame: 100, at: 0, rate: 1 });
      // As they come where a loop starts over: its time, then the first frame, then playing on.
      transport.refresh();
      transport.seek(1, 0);
      await settled();
      transport.play({ frame: 0, at: 0, rate: 1 });
      // Values that change along the clip come again with every frame of it.
      transport.refresh();
      await screenFrame(100);
      transport.refresh();
      await screenFrame(200);
      expect(log).toEqual(["replay 1 0"]);
      expect(seen).toEqual([]);
    });

    it("draws nothing for values or pixels that come while the other page is on its way", async () => {
      const { transport, seen, log, settled } = passed();
      transport.seek(1, 40);
      await settled();
      transport.refresh();
      transport.retake();
      await settled();
      transport.pause();
      await settled();
      expect(log).toEqual(["replay 1 40"]);
      expect(seen).toEqual([]);
    });

    it("takes no picture that was asked for on the way to a frame, and not taken by then", async () => {
      const { transport, seen, log, settled } = passed();
      transport.seek(1, 120);
      await Promise.resolve();
      transport.retake();
      transport.seek(2, 40);
      await settled();
      expect(log).toEqual(["replay 2 40"]);
      expect(seen).toEqual([]);
    });

    it("takes pictures again once it is asked for the very frame it stands on", async () => {
      const { transport, seen, settled } = passed();
      transport.seek(1, 40);
      await settled();
      transport.seek(2, 100);
      await settled();
      transport.retake();
      await settled();
      expect(seen).toEqual(["drawn 100", "taken 100"]);
    });

    it("draws again once it is asked for a frame it can get to after all", async () => {
      const { transport, seen, log, settled } = passed();
      transport.seek(1, 40);
      await settled();
      transport.refresh();
      transport.seek(2, 101);
      await settled();
      transport.refresh();
      transport.retake();
      await settled();
      expect(log).toEqual(["replay 1 40", "seeked 2 101 true", "position 101"]);
      expect(seen).toEqual(["drawn 101", "drawn 101", "taken 101"]);
    });
  });

  // A frame that takes a second to draw, and a hand that moves on meanwhile.
  describe("with more to hear than it can draw", () => {
    /** Messages come one at a time, in the order they were sent, and drawing hears none of them. */
    function slow() {
      const waiting: (() => void)[] = [];
      const drawn: number[] = [];
      const answered: number[] = [];
      let value = 0;
      let turns = 0;
      const context = setup({
        turn: () => {
          turns += 1;
          return new Promise((resolve) => waiting.push(resolve));
        },
        arrived: async () => void drawn.push(value),
      });
      const { transport, settled } = context;
      const heard = async () => {
        for (let next = waiting.shift(); next; next = waiting.shift()) {
          next();
          await settled();
        }
      };
      const change = (to: number) => () => {
        value = to;
        transport.refresh();
      };
      const ping = () => void answered.push(drawn.length);
      return { ...context, waiting, heard, drawn, answered, change, ping, turns: () => turns };
    }

    it("draws one frame for all that changed meanwhile, and answers before it", async () => {
      const { heard, setPosition, waiting, drawn, answered, change, ping, log } = slow();
      setPosition(4);
      waiting.push(change(1), change(2), change(3), ping, change(4));
      await heard();
      expect(drawn).toEqual([1, 4]);
      expect(answered).toEqual([1]);
      expect(log).toEqual(["position 4", "position 4"]);
    });

    it("draws right away where nothing waits, so that who asks next hears of it", () => {
      const { setPosition, drawn, change } = slow();
      setPosition(4);
      change(1)();
      expect(drawn).toEqual([1]);
    });

    it("goes to where it was asked to be last, forwards or back", async () => {
      for (const [from, last] of [
        [9, 3],
        [0, 7],
      ] as const) {
        const { transport, heard, setPosition, waiting, drawn, log } = slow();
        setPosition(from);
        waiting.push(
          () => transport.seek(1, from),
          () => transport.seek(2, 5),
          () => transport.seek(3, last),
        );
        await heard();
        expect(drawn).toHaveLength(2);
        expect(log).toEqual([`seeked 1 ${from} false`, `seeked 3 ${last} false`]);
      }
    });

    it("draws a frame it goes to only once, with what changed on the way", async () => {
      const { transport, heard, setPosition, waiting, drawn, change, log } = slow();
      setPosition(4);
      waiting.push(change(1), change(2), () => transport.seek(1, 2), change(5));
      await heard();
      expect(drawn).toEqual([1, 5]);
      expect(log).toEqual(["position 4", "seeked 1 2 false"]);
    });

    it("takes one picture for all sizes it was told meanwhile", async () => {
      const waiting: (() => void)[] = [];
      let taken = 0;
      const { transport, setPosition, settled } = setup({
        turn: () => new Promise((resolve) => waiting.push(resolve)),
        retake: async () => void (taken += 1),
      });
      setPosition(4);
      waiting.push(...Array.from({ length: 5 }, () => () => transport.retake()));
      for (let next = waiting.shift(); next; next = waiting.shift()) {
        next();
        await settled();
      }
      expect(taken).toBe(2);
    });

    it("draws, however often it is told something else", async () => {
      const { transport, heard, setPosition, waiting, drawn } = slow();
      setPosition(9);
      const further = (request: number) => () => {
        transport.seek(request, 9 - (request % 9));
        if (request < 20) waiting.push(further(request + 1));
      };
      waiting.push(further(1));
      await heard();
      expect(drawn.length).toBeGreaterThan(5);
    });

    it("does not wait while it plays", async () => {
      const { transport, screenFrame, setPosition, drawn, turns } = slow();
      setPosition(0);
      transport.play({ frame: 0, at: 0, rate: 1 });
      for (const at of [100, 200, 300]) await screenFrame(at);
      expect(drawn).toHaveLength(3);
      expect(turns()).toBe(0);
    });
  });

  describe("told to leave", () => {
    it("says so at once, also before there is anything to move", () => {
      const { transport, log } = setup();
      transport.leave(7);
      expect(log).toEqual(["left 7"]);
    });

    it("does nothing it is told after that", async () => {
      const { transport, log, settled, screenFrame, setPosition, steps, screen } = setup();
      setPosition(3);
      transport.leave(7);
      transport.seek(1, 5);
      transport.play({ frame: 3, at: 0, rate: 1 });
      transport.refresh();
      transport.retake();
      await settled();
      await screenFrame(1000);
      expect(log).toEqual(["left 7"]);
      expect(steps).toEqual([]);
      expect(screen).toEqual([]);
    });

    it("does not wait for the frame it is at, and says nothing of that", async () => {
      const { promise, resolve } = Promise.withResolvers<void>();
      const { transport, log, settled } = setup({ arrived: () => promise });
      transport.seek(1, 0);
      await settled();
      transport.leave(7);
      expect(log).toEqual(["left 7"]);
      resolve();
      await settled();
      expect(log).toEqual(["left 7"]);
    });

    it("ends a long way to a frame, and a scene that plays", async () => {
      const { transport, log, steps, settled } = setup();
      transport.seek(1, 1000);
      await Promise.resolve();
      transport.leave(7);
      const before = steps.length;
      await settled();
      expect(steps.length).toBeLessThanOrEqual(before + 1);
      expect(log).toEqual(["left 7"]);

      const playing = setup();
      playing.setPosition(0);
      playing.transport.play({ frame: 0, at: 0, rate: 1 });
      await playing.screenFrame(100);
      playing.transport.leave(8);
      await playing.screenFrame(500);
      expect(playing.log).toEqual(["position 1", "left 8"]);
    });
  });

  describe("with pictures that did not get there yet", () => {
    /** Every frame it gets to sets a picture off, which `landed` says got there. */
    function sending() {
      const drawn: number[] = [];
      const picture = async () => {
        drawn.push(context.position());
        context.transport.sent();
      };
      const context = setup({ arrived: picture, retake: picture });
      const landed = async () => {
        context.transport.landed();
        await context.settled();
      };
      return { ...context, drawn, landed };
    }

    it("draws three ahead at most, and goes on where the time is by then", async () => {
      const { transport, screenFrame, setPosition, drawn, landed, log } = sending();
      setPosition(0);
      transport.play({ frame: 0, at: 0, rate: 1 });
      for (const at of [100, 200, 300, 400, 500, 900]) await screenFrame(at);
      expect(drawn).toEqual([1, 2, 3]);
      await landed();
      await screenFrame(1000);
      expect(drawn).toEqual([1, 2, 3, 9]);
      await landed();
      expect(log).toEqual([1, 2, 3, 9, 10].map((frame) => `position ${frame}`));
    });

    it("stands still where it is once it is paused, with only what it was about to draw", async () => {
      const { transport, screenFrame, setPosition, drawn, landed } = sending();
      setPosition(0);
      transport.play({ frame: 0, at: 0, rate: 1 });
      for (const at of [100, 200, 300, 400]) await screenFrame(at);
      transport.pause();
      await screenFrame(2000);
      for (let one = 0; one < 4; one += 1) await landed();
      expect(drawn).toEqual([1, 2, 3, 4]);
    });

    it("goes to the frame that was asked for last, and draws no other", async () => {
      const { transport, settled, setPosition, drawn, landed, log } = sending();
      setPosition(0);
      for (const request of [1, 2, 3, 4, 5]) {
        transport.seek(request, request * 2);
        await settled();
      }
      transport.seek(6, 3);
      await settled();
      expect(drawn).toEqual([2, 4, 6]);
      await landed();
      expect(drawn).toEqual([2, 4, 6, 3]);
      expect(log.at(-1)).toBe("seeked 6 3 false");
    });

    it("takes a picture again only then, and once", async () => {
      const { transport, settled, setPosition, drawn, landed } = sending();
      setPosition(5);
      for (let one = 0; one < 5; one += 1) {
        transport.retake();
        await settled();
      }
      expect(drawn).toEqual([5, 5, 5]);
      await landed();
      await landed();
      expect(drawn).toEqual([5, 5, 5, 5]);
    });

    it("does not wait for them once it is told to leave: nobody says any more that one landed", async () => {
      const { transport, screenFrame, setPosition, settled, drawn, log } = sending();
      setPosition(0);
      transport.play({ frame: 0, at: 0, rate: 1 });
      for (const at of [100, 200, 300, 400]) await screenFrame(at);
      transport.leave(7);
      await settled();
      expect(drawn).toEqual([1, 2, 3]);
      expect(log.at(-1)).toBe("left 7");
    });

    it("does not lose count over some that it never sent", async () => {
      const { transport, screenFrame, setPosition, drawn, landed } = sending();
      setPosition(0);
      for (let one = 0; one < 5; one += 1) await landed();
      transport.play({ frame: 0, at: 0, rate: 1 });
      for (const at of [100, 200, 300, 400, 500]) await screenFrame(at);
      expect(drawn).toEqual([1, 2, 3]);
    });
  });
});
