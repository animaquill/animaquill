import "aq/kit";
import {
  stage,
  skyAt,
  sun,
  clouds,
  ground,
  ease,
  lin,
  cl,
  rnd,
  pal,
  line,
  dot,
  alpha,
  UP,
} from "../../code/world.js";

// 小孩的眼睛。
const EX = 640,
  EY = 620;
const LIGHT = Array.from({ length: 170 }, (_, i) => {
  const a = -Math.PI * (0.03 + rnd(i, 1) * 0.94),
    far = 620 + rnd(i, 2) * 900;
  return {
    x: EX + Math.cos(a) * far,
    y: EY + Math.sin(a) * far,
    bend: (rnd(i, 3) - 0.5) * 260,
    s: rnd(i, 4),
    v: 0.28 + rnd(i, 5) * 0.16,
    r: 6 + rnd(i, 6) * 6,
  };
});
const on = ({ x, y, bend }, p) => {
  const q = p * p * (3 - 2 * p) * 0.4 + p * 0.6,
    side = Math.sin(p * Math.PI) * bend,
    l = Math.hypot(EX - x, EY - y);
  return [lin(x, EX, q) - ((EY - y) / l) * side, lin(y, EY, q) + ((EX - x) / l) * side];
};

stage((t) => {
  const up = 1 - ease(0, 1, t);
  skyAt(0, undefined, undefined);
  sun(lin(1513, 1590, up), lin(226, 300, up), lin(92, 150, up), t + 25);
  clouds(t + 25, 0, UP * up);
  ground(t + 25, 0, 1, UP * up);
  const shown = ease(0.5, 1.4, t) * (1 - ease(aq.duration - 0.8, aq.duration - 0.1, t));
  for (const m of LIGHT) {
    const p = (t * m.v + m.s) % 1,
      [x, y] = on(m, p),
      [bx, by] = on(m, Math.max(0, p - 0.045));
    alpha(shown * cl(p * 8) * cl((1 - p) * 9), () => {
      const r = m.r * lin(1.15, 0.55, p);
      alpha(0.38, () => line(bx, by + UP * up, x, y + UP * up, pal.blue, r * 1.1));
      dot(x, y + UP * up, r, pal.blue);
    });
  }
});
