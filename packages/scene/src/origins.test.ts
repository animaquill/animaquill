import { describe, expect, it } from "vitest";
import { OriginPool } from "./origins.ts";

const a = "https://a.test";
const b = "https://b.test";
const c = "https://c.test";
const box = "https://box.test";

describe("OriginPool", () => {
  it("gives every scene its own origin as long as there are enough", () => {
    const pool = new OriginPool([a, b, c], box);
    expect([pool.take(), pool.take(), pool.take()].toSorted()).toEqual([a, b, c]);
  });

  it("only shares when there are more scenes than origins, and then evenly", () => {
    const pool = new OriginPool([a, b], box);
    const taken = [pool.take(), pool.take(), pool.take(), pool.take()];
    expect(taken.filter((origin) => origin === a)).toHaveLength(2);
    expect(taken.filter((origin) => origin === b)).toHaveLength(2);
  });

  it("goes last to the one where somebody else has scenes, though before it shares another", () => {
    const pool = new OriginPool([a, b, c], box, { last: a });
    expect([pool.take(), pool.take(), pool.take()]).toEqual([b, c, a]);
    expect(pool.take()).not.toBe(a);
  });

  it("goes round without it as long as another one is free", () => {
    const pool = new OriginPool([a, b, c], box, { last: b });
    const taken = Array.from({ length: 6 }, () => {
      const origin = pool.take() as string;
      pool.give(origin);
      return origin;
    });
    expect(taken).toEqual([a, c, a, c, a, c]);
  });

  it("takes that one all the same where there is no other, and rather than one in doubt", () => {
    expect(new OriginPool([a], box, { last: a }).take()).toBe(a);
    const pool = new OriginPool([a, b], box, { last: b });
    pool.doubt(a);
    expect(pool.take()).toBe(b);
  });

  it("goes back to an origin that became free", () => {
    const pool = new OriginPool([a, b], box);
    pool.take();
    const second = pool.take() as string;
    pool.give(second);
    expect(pool.take()).toBe(second);
  });

  it("does not put a new scene on the origin of the old one", () => {
    const pool = new OriginPool([a, b, c], box);
    const old = pool.take();
    for (let round = 0; round < 10; round += 1) {
      const next = pool.take(old) as string;
      expect(next).not.toBe(old);
      pool.give(next);
    }
  });

  it("avoids that even when the origin would be free", () => {
    const pool = new OriginPool([a, b], box);
    expect(pool.take(a)).toBe(b);
    expect(pool.take(a)).toBe(b);
  });

  it("takes the only origin there is, rather than none", () => {
    const pool = new OriginPool([a], box);
    expect(pool.take(a)).toBe(a);
  });

  it("refuses to run scenes on the compositor's origin", () => {
    expect(() => new OriginPool([a, box], box)).toThrow();
  });

  it("refuses to work without origins", () => {
    expect(() => new OriginPool([], box)).toThrow();
  });

  it("never hands out an origin that retired, also not when that is free", () => {
    const pool = new OriginPool([a, b, c], box);
    const hung = pool.take() as string;
    pool.retire(hung);
    pool.give(hung);
    for (let round = 0; round < 10; round += 1) {
      const next = pool.take() as string;
      expect(next).not.toBe(hung);
      pool.give(next);
    }
  });

  it("keeps it out when it was given back first, which is how a frame goes", () => {
    const pool = new OriginPool([a, b], box);
    pool.give(pool.take() as string);
    pool.retire(a);
    expect([pool.take(), pool.take()]).toEqual([b, b]);
  });

  it("shares what is left rather than come back to a retired origin", () => {
    const pool = new OriginPool([a, b], box);
    pool.retire(a);
    expect(pool.take(b)).toBe(b);
    expect(pool.take()).toBe(b);
  });

  it("has nothing to hand out when all of them retired, whatever it is asked", () => {
    const pool = new OriginPool([a, b], box);
    pool.retire(a);
    pool.retire(b);
    expect(pool.take()).toBeUndefined();
    expect(pool.take(a)).toBeUndefined();
  });

  it("knows whether several ran where one hung, also once they are gone", () => {
    const pool = new OriginPool([a, b], box);
    const [first, second, third] = [pool.take(), pool.take(), pool.take()] as string[];
    expect(third).toBe(first);
    for (const origin of [first, second] as string[]) {
      pool.retire(origin);
      pool.give(origin);
      pool.retire(origin);
    }
    expect(pool.wasCrowded(first as string)).toBe(true);
    expect(pool.wasCrowded(second as string)).toBe(false);
  });

  it("puts a new scene somewhere else than where one went without a word", () => {
    const pool = new OriginPool([a, b, c], box);
    const doubted = pool.take() as string;
    pool.doubt(doubted);
    pool.give(doubted);
    for (let round = 0; round < 10; round += 1) {
      const next = pool.take() as string;
      expect(next).not.toBe(doubted);
      pool.give(next);
    }
  });

  it("goes back there before two scenes have to share", () => {
    const pool = new OriginPool([a, b, c], box);
    pool.doubt(b);
    expect([pool.take(), pool.take()]).toEqual([a, c]);
    expect(pool.take()).toBe(b);
    expect(pool.take()).not.toBe(b);
  });

  it("has all of them to hand out when every one is in doubt", () => {
    const pool = new OriginPool([a, b, c], box);
    for (const origin of [a, b, c]) pool.doubt(origin);
    expect([pool.take(), pool.take(), pool.take()].toSorted()).toEqual([a, b, c]);
  });

  it("does not go around an origin any more where something ran since", () => {
    const pool = new OriginPool([a, b, c], box);
    pool.doubt(a);
    pool.trust(a);
    expect(pool.take()).toBe(a);
  });

  it("says where something hangs, which a doubt is not, and not all that retire do", () => {
    const pool = new OriginPool([a, b, c], box);
    pool.doubt(a);
    pool.retire(b);
    pool.retire(c, true);
    const hung = () => [a, b, c].filter((origin) => pool.isHung(origin));
    expect(hung()).toEqual([c]);
    pool.trust(c);
    pool.retire(b, true);
    expect(hung()).toEqual([b, c]);
    expect([pool.take(), pool.take()]).toEqual([a, a]);
  });

  it("says so once, for whoever makes the next pool", () => {
    const retired: string[] = [];
    const pool = new OriginPool([a, b], box, { onRetire: (origin) => retired.push(origin) });
    pool.retire(a);
    pool.retire(a);
    expect(retired).toEqual([a]);
  });

  it("starts from what a pool before it knew, without saying that again", () => {
    const retired: string[] = [];
    const pool = new OriginPool([a, b], box, {
      retired: [a],
      onRetire: (origin) => retired.push(origin),
    });
    pool.retire(a);
    expect([pool.take(), pool.take()]).toEqual([b, b]);
    expect(retired).toEqual([]);
  });

  it("keeps its count when something is given back twice", () => {
    const pool = new OriginPool([a, b], box);
    const first = pool.take() as string;
    pool.give(first);
    pool.give(first);
    pool.give("https://nothing.test");
    expect([pool.take(), pool.take()].toSorted()).toEqual([a, b]);
  });
});
