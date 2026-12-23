import { $, say, go, out, smooth, frame, bar, zero, N } from "../../code/bars.js";

// 镜头从 2024 年退回来，所有竖条一起伸到画面的上下边。
aq.frame((t) => {
  frame();
  zero(0.5 * (1 - go(t, 0.3, 0.4)));
  for (let i = 0; i < N; i++) bar(i, t, { stretch: out(go(t, 0.3 + i * 0.009, 0.7)) });
  const p = go(t, 1.75, 0.45);
  $("plate").style.transform = `scaleY(${out(p)})`;
  const last = say("last", aq.param("last", t)),
    q = go(t, 1.95, 0.6);
  last.style.opacity = q;
  last.style.transform = `translateY(calc(${(1 - out(q)) * 30} * var(--p)))`;
  say("source", aq.param("source", t)).style.opacity = smooth(go(t, 2.6, 0.5));
});
