import {
  $,
  say,
  go,
  out,
  smooth,
  lin,
  frame,
  bar,
  zero,
  signed,
  colorOf,
  N,
  FIRST,
  LEFT,
  STEP,
  ZERO,
  TEMPS,
} from "../../code/bars.js";

const HIT = 1.15; // 砸下来的那一刻
aq.frame((t) => {
  const i = aq.param("year", t) - FIRST,
    number = aq.param("number", t);
  const near = smooth(go(t, 0, HIT - 0.05)),
    since = Math.max(0, t - HIT);
  const jolt = t < HIT ? 0 : Math.exp(-since * 8);
  const zoom = Math.exp(lin(0, Math.log(3.4), near)) * (1 + 0.012 * since);
  const at = LEFT + (i + 0.5) * STEP,
    sx = lin(at, 1610, near),
    sy = lin(ZERO, 1010, near);
  frame({
    x: at - (sx - 960) / zoom,
    y: ZERO - (sy - 540) / zoom,
    zoom,
    shift: Math.sin(since * 58) * 26 * jolt,
  });
  zero(0.5);
  // 推近时先蹲下去，再一口气冲出画面。
  const crouch = lin(1, 0.12, smooth(go(t, 0.25, 0.55))),
    shoot = out(go(t, HIT - 0.12, 0.3));
  for (let k = 0; k < N; k++) {
    if (k === i) bar(k, t, { grown: lin(crouch, 1, shoot) });
    else bar(k, t, { light: lin(k >= 2015 - FIRST ? 1 : 0.2, 0.13, near) });
  }
  const color = colorOf(TEMPS[i] ?? number, t);
  say("year", aq.param("year", t)).style.opacity = smooth(go(t, 0.35, 0.4));
  say("digits", signed(number * out(go(t, HIT - 0.3, 0.42))));
  say("unit", aq.param("unit", t));
  const big = $("big"),
    p = go(t, HIT - 0.3, 0.3);
  big.style.opacity = p > 0 ? 1 : 0;
  big.style.color = "#efe6d5";
  big.style.transform = `translateY(calc(${Math.sin(since * 58) * 20 * jolt} * var(--p))) scale(${lin(1.7, 1, p * p) + 0.05 * jolt})`;
  const note = say("note", aq.param("note", t));
  note.style.opacity = smooth(go(t, HIT + 0.45, 0.5));
  document.documentElement.style.setProperty("--hot", color);
});
