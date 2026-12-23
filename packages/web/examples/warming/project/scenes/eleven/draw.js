import { say, go, out, smooth, lin, frame, bar, zero, N, FIRST } from "../../code/bars.js";

aq.frame((t) => {
  frame();
  zero(0.5);
  const from = aq.param("from", t) - FIRST,
    dim = smooth(go(t, 0.1, 0.7));
  for (let i = 0; i < N; i++) {
    // 亮着的几根依次跳一下。
    const hop = i >= from ? Math.sin(go(t, 0.7 + (i - from) * 0.09, 0.45) * Math.PI) * 0.07 : 0;
    bar(i, t, { light: i >= from ? 1 : lin(1, 0.2, dim), grown: 1 + hop });
  }
  for (const [k, id] of ["one", "two"].entries()) {
    const el = say(id, aq.param(id, t)),
      p = go(t, 0.45 + k * 0.5, 0.7);
    el.style.opacity = p * (1 - smooth(go(t, aq.duration - 0.35, 0.35)));
    el.style.transform = `translateY(calc(${(1 - out(p)) * 46} * var(--p)))`;
  }
});
