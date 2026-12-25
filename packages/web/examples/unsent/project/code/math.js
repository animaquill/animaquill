// 动画里反复用到的几个小算式。要算进度、缓动或固定的随机数时从这里拿。

/** 把 x 夹在 low 和 high 之间；不是有限的数按 low。 */
export const clamp = (x, low = 0, high = 1) =>
  Number.isFinite(x) ? Math.min(Math.max(x, low), high) : low;

/** t 从 start 走到 end 走了多少，0 到 1。 */
export const phase = (t, start, end) => clamp((t - start) / (end - start));

/** a 到 b 之间的数，t 是走了多少：0 是 a，1 是 b。 */
export const lerp = (a, b, t) => a + (b - a) * t;

/** 慢起慢停的 0 到 1。 */
export const smooth = (t) => {
  const x = clamp(t);
  return x * x * (3 - 2 * x);
};

/** 每次调用给一个 0 到 1 的数，种子一样，得到的一串数就一样（mulberry32）。 */
export function seeded(seed) {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}
