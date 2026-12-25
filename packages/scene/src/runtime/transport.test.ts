import { describe, expect, it } from "vitest";
import { frameAt, Transport, type TransportHooks, type Walkable } from "./transport.ts";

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
  const screen: (() => void)[] = [];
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
    screenFrame: async (at: number) => {
      wall = at;
      const next = screen.splice(0);
      for (const run of next) run();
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
    it("works out the frame from the base", () => {
      expect(frameAt({ frame: 10, at: 1000, rate: 1 }, 1000, 60)).toBe(10);
      expect(frameAt({ frame: 10, at: 1000, rate: 1 }, 2000, 60)).toBe(70);
      expect(frameAt({ frame: 10, at: 1000, rate: 2 }, 2000, 60)).toBe(130);
      expect(frameAt({ frame: 0, at: 0, rate: 1 }, 16, 60)).toBe(0);
      expect(frameAt({ frame: 0, at: 0, rate: 1 }, 17, 60)).toBe(1);
    });

    it("follows the time on frames of the screen, and says where it is", async () => {
      const { transport, log, screenFrame, setPosition } = setup();
      setPosition(0);
      transport.play({ frame: 0, at: 0, rate: 1 });
      await screenFrame(300);
      await screenFrame(500);
      expect(log).toEqual(["position 3", "position 5"]);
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
            context.timePasses(1000);
            for (const run of context.screen.splice(0)) run();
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

    it("is nothing before the first frame, or while playing", async () => {
      let arrivals = 0;
      const { transport, settled, setPosition } = setup({
        arrived: async () => void (arrivals += 1),
      });
      transport.refresh();
      await settled();
      expect(arrivals).toBe(0);
      setPosition(0);
      transport.play({ frame: 0, at: 0, rate: 1 });
      transport.refresh();
      await settled();
      expect(arrivals).toBe(0);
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
