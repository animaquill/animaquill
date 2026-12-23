import {
  say,
  go,
  out,
  frame,
  bar,
  zero,
  colorOf,
  signed,
  cl,
  FIRST,
  TEMPS,
  N,
} from "../../code/bars.js";

// 每一年从第几秒开始长：前面走得稳，1980 年以后越来越快。
const TURN = 1980 - FIRST;
function yearsAt(t) {
  const long = aq.duration - 1.6,
    half = long * 0.62;
  if (t < half) return (t / half) * TURN;
  const p = cl((t - half) / (long - half)),
    steady = (TURN / half) * (long - half);
  return TURN + steady * p + (N - TURN - steady) * p * p;
}
aq.frame((t) => {
  frame();
  zero(0.5);
  const now = yearsAt(t);
  for (let i = 0; i < N; i++) {
    const since = now - i;
    if (since > -1) bar(i, t, { grown: i === 0 ? 1 : out(cl((since + 1) / 3.2)), light: 1 });
  }
  const i = Math.min(N - 1, Math.floor(now));
  say("year", FIRST + i);
  say("value", `${signed(TEMPS[i])} ℃`).style.color = colorOf(TEMPS[i], t);
  const base = say("base", aq.param("base", t));
  base.style.opacity = 0;
  base.style.opacity = 0.75 * go(t, 0.4, 0.5) * (1 - go(t, 4.6, 0.5));
});
