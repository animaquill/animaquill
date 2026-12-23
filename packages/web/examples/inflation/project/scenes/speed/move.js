import { $, colors, say, rise, go, lin, shake } from "../../code/poster.js";

const SHOOT = 2;
aq.frame((t) => {
  colors(t);
  // 左边一点点往上，右边先不动，然后一下冲出画面。
  const y = 1110 - 40 * t;
  $("low").setAttribute("y", y);
  $("low").setAttribute("height", 1920 - y + 60);
  say("goal", aq.param("goal", t)).setAttribute("y", y + 236);
  const p = go(t, SHOOT, 0.42);
  const top =
    t < SHOOT
      ? 1760 - 30 * t + Math.sin(t * 40) * 8 * go(t, 1.3, 0.7)
      : lin(1700, -260, p * p * p) + shake(t, SHOOT + 0.42, 60);
  $("tower").setAttribute("transform", `translate(0 ${top})`);
  rise(say("slow", aq.param("slow", t)), t, -0.3);
  rise(say("fast", aq.param("fast", t)), t, SHOOT + 0.4);
});
