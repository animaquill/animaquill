import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PageClock, pageTime } from "./page-clock.ts";

/** Both pages count with the clock of the computer. Each began with a time of day of its own. */
let now = 0;
const DAY = 1_700_000_000_000;

beforeEach(() => {
  now = 0;
  vi.stubGlobal("performance", { timeOrigin: DAY, now: () => now });
});

afterEach(() => vi.unstubAllGlobals());

/** A page whose time of day is `apart` ahead of that of this one. */
function page(apart: number, clock = new PageClock()) {
  let nonce = 0;
  const shows = () => DAY + now + apart;
  return {
    clock,
    shows,
    /** It says its first word after it loaded for so long, which gets here a little later. */
    begins: (loading: number, coming: number) => {
      now += loading;
      const clockThen = shows();
      now += coming;
      clock.showed(clockThen);
    },
    /** A question takes so long to get there, and the answer so long to come back. */
    answers: (going: number, coming: number) => {
      nonce += 1;
      clock.asked(nonce);
      now += going;
      const clockThen = shows();
      now += coming;
      clock.showed(clockThen, nonce);
    },
    /** How far off the clock is about it. */
    off: () => clock.there(DAY + 5000) - (DAY + 5000 + apart),
  };
}

const HOUR = 3_600_000;

describe("PageClock", () => {
  it("has the same moments as a page that agrees with this one, however slow that is", () => {
    const { begins, answers, off } = page(0);
    expect(off()).toBe(0);
    begins(1200, 40);
    expect(off()).toBe(0);
    for (const [going, coming] of [
      [900, 2],
      [0.1, 0.1],
      [3, 250],
    ] as const) {
      answers(going, coming);
      expect(off()).toBe(0);
    }
  });

  it.each([HOUR, -HOUR])(
    "has them from its first word on where that page is %d ms ahead",
    (apart) => {
      const { begins, answers, off } = page(apart);
      begins(1200, 6);
      expect(off()).toBeCloseTo(-6);
      answers(20, 1);
      expect(off()).toBeCloseTo(-1);
    },
  );

  it("has them after an answer where the first word leaves it open", () => {
    const { begins, answers, off } = page(-80);
    // It can have been said right away, or only just now.
    begins(1200, 6);
    expect(off()).toBe(80);
    answers(2, 1);
    expect(off()).toBeCloseTo(-1);
  });

  it("gets closer with every answer, and never further away", () => {
    const { begins, answers, off } = page(33);
    begins(1200, 60);
    let before = Math.abs(off());
    for (const [going, coming] of [
      [50, 20],
      [4, 45],
      [70, 3],
      [2, 2],
      [400, 400],
      [0.5, 0.3],
    ] as const) {
      answers(going, coming);
      expect(Math.abs(off())).toBeLessThanOrEqual(before);
      before = Math.abs(off());
    }
    expect(before).toBeCloseTo(0.3);
  });

  it("goes by nothing that it did not ask for, or that says no time", () => {
    const { clock, shows, off } = page(0);
    clock.showed(DAY + HOUR, 7);
    clock.asked(1);
    clock.showed(undefined, 1);
    // Answered once already.
    clock.showed(DAY + HOUR, 1);
    clock.asked(2);
    clock.asked(3);
    clock.showed(shows(), 3);
    // It answers in turn, so this is none.
    clock.showed(DAY + HOUR, 2);
    clock.showed(undefined);
    expect(off()).toBe(0);
  });

  it("can be about a page that began before", () => {
    const began = pageTime();
    now += 500;
    // It is behind, by less than it took until somebody asked.
    const { begins, answers, off } = page(-200, new PageClock(began));
    begins(0, 5);
    expect(off()).toBe(200);
    answers(1, 1);
    expect(off()).toBeCloseTo(-1);
  });
});
