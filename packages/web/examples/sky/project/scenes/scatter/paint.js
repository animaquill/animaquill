import "aq/kit";
import {
  stage,
  skyAt,
  sun,
  clouds,
  ground,
  ease,
  lin,
  mix,
  rnd,
  pal,
  g,
  line,
  dot,
  alpha,
  UP,
} from "../../code/world.js";

const DX = -0.965,
  DY = 0.262;
// 空气分子：两个原子连在一起，慢慢地转。
const AIR = Array.from({ length: 64 }, (_, i) => ({
  x: 60 + ((i % 11) + 0.5 + (rnd(i, 1) - 0.5) * 0.9) * 168,
  y: 40 + (Math.floor(i / 11) + 0.5 + (rnd(i, 2) - 0.5) * 0.9) * 138,
  r: 11 + rnd(i, 3) * 9,
  a: rnd(i, 4) * 6.28,
}));
const RED = Array.from({ length: 120 }, (_, i) => ({
  y: -560 + rnd(i, 5) * 1500,
  v: 980 + rnd(i, 6) * 260,
  s: rnd(i, 7) * 2600,
  r: 8 + rnd(i, 8) * 4,
}));

// 一颗蓝光点的路：直着进来，碰到分子就换方向，撞几次以后飞出去。先算好，每一帧只按时间取位置。
const BLUE = Array.from({ length: 420 }, (_, i) => {
  const first = AIR[Math.floor(rnd(i, 10) * AIR.length)];
  const stops = [
    [first.x - DX * 2100, first.y - DY * 2100],
    [first.x, first.y],
  ];
  let from = first;
  for (let n = 0; n < 2 + Math.floor(rnd(i, 11) * 3); n++) {
    const near = AIR.filter((m) => m !== from && Math.hypot(m.x - from.x, m.y - from.y) < 420);
    from = near[Math.floor(rnd(i, 12 + n) * near.length)] ?? AIR[(i * 7) % AIR.length];
    stops.push([from.x, from.y]);
  }
  const a = rnd(i, 20) * Math.PI * 2;
  stops.push([from.x + Math.cos(a) * 1500, from.y + Math.sin(a) * 1500]);
  const at = [0];
  for (let n = 1; n < stops.length; n++)
    at.push(at[n - 1] + Math.hypot(stops[n][0] - stops[n - 1][0], stops[n][1] - stops[n - 1][1]));
  return { stops, at, v: 760 + rnd(i, 21) * 340, s: rnd(i, 22), r: 6 + rnd(i, 23) * 5 };
});
const where = ({ stops, at }, far) => {
  let n = 1;
  while (n < at.length - 1 && at[n] < far) n++;
  const p = (far - at[n - 1]) / (at[n] - at[n - 1]);
  return [lin(stops[n - 1][0], stops[n][0], p), lin(stops[n - 1][1], stops[n][1], p)];
};

stage((t) => {
  const { coral, blue: blueLight, sky } = pal;
  const full = ease(1.5, aq.duration - 0.8, t);
  skyAt(0, mix("#f8dcaa", sky, full), mix("#fff4d9", "#cfeaf0", full));
  // 每次碰撞在天上染开一块蓝。
  for (let i = 0; i < 90; i++) {
    const m = AIR[(i * 23) % AIR.length],
      since = t - 0.9 - (i / 90) * (aq.duration - 2.6);
    if (since > 0)
      alpha(0.2 * (1 - full * 0.75), () => dot(m.x, m.y, 330 * ease(0, 2.4, since) ** 0.7, sky));
  }
  clouds(t + 13, 0, UP);
  sun(1590, 300, 150, t + 13, 0, 1 - 0.6 * full);
  for (const m of AIR) {
    const a = m.a + t * 0.5,
      x = Math.cos(a) * m.r * 0.8,
      y = Math.sin(a) * m.r * 0.8;
    alpha(0.95, () => {
      dot(m.x - x, m.y - y, m.r, "#a9cfd6");
      dot(m.x + x, m.y + y, m.r, "#eef7ee");
    });
  }
  const come = ease(0.1, 1.2, t);
  for (const p of RED) {
    const far = ((t * p.v + p.s) % 2600) - 200,
      x = 2060 + DX * far,
      y = p.y + DY * far;
    if (rnd(p.s, 1) > come) continue;
    alpha(0.42, () => line(x - DX * 92, y - DY * 92, x, y, coral, p.r * 1.1));
    dot(x, y, p.r, coral);
  }
  const many = lin(0.12, 1, ease(0.6, aq.duration - 2.5, t));
  for (const [i, p] of BLUE.entries()) {
    if (i > many * BLUE.length) break;
    const whole = p.at.at(-1),
      far = (t * p.v + 1500 + p.s * whole) % whole;
    const [x, y] = where(p, far);
    for (let n = 1; n < p.at.length - 1; n++) {
      const past = far - p.at[n];
      if (past < 0 || past > 170) continue;
      const [mx, my] = p.stops[n];
      alpha(1 - past / 170, () => {
        g.beginPath();
        g.arc(mx, my, 18 + past * 0.3, 0, 7);
        g.strokeStyle = "#fffdf0";
        g.lineWidth = 6;
        g.stroke();
      });
    }
    g.beginPath();
    for (let k = 0; k <= 5; k++) g.lineTo(...where(p, Math.max(0, far - 76 + k * 15.2)));
    alpha(0.4, () => {
      g.strokeStyle = blueLight;
      g.lineWidth = p.r * 1.1;
      g.stroke();
    });
    dot(x, y, p.r, blueLight);
  }
  ground(t + 13, 0, 1, UP);
});
