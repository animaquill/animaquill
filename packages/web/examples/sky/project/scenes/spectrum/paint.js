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
  mix,
  pal,
  g,
  path,
  line,
  alpha,
  ink,
  UP,
} from "../../code/world.js";

const red = document.querySelector("#red");
const blue = document.querySelector("#blue");
// 每道光：颜色、散开后在画面左边的高度、波长（和真实的比例一致：红 700、蓝 450 纳米）。
const BANDS = [
  [null, 250, 640],
  ["#eda24e", 372, 570],
  ["#f3cf62", 482, 530],
  ["#86b577", 590, 480],
  [null, 706, 411],
  ["#7a68b0", 826, 366],
];
const ROW = { 0: 330, 4: 685 };
const PX = 1010,
  PY = 440;

function ribbon(color, t, grow, compare, i, [, end, period]) {
  const kept = i === 0 || i === 4;
  alpha(kept ? 1 : 1 - compare, () => {
    const from = Math.min(1980, PX + 1250 * compare),
      to = lin(PX, -40, grow);
    const top = [],
      low = [];
    for (let x = from; x >= to; x -= 6) {
      const away = cl((from - x) / 1010);
      const spread = lin(PY + (i - 2.5) * 9 + (end - PY) * away ** 1.15, ROW[i] ?? end, compare);
      const half = lin(lin(5, 27, away), 17, compare) * (grow < 1 ? cl((x - to) / 90) ** 0.5 : 1);
      const tall = lin(26 * cl(away * 3), 74, compare);
      const y = spread + Math.sin(((x + t * 150) / period) * Math.PI * 2) * tall;
      top.push([x, y - half]);
      low.push([x, y + half]);
    }
    if (top.length < 2) return;
    g.beginPath();
    for (const [x, y] of [...top, ...low.toReversed()]) g.lineTo(x, y);
    g.closePath();
    g.fillStyle = color;
    g.fill();
  });
}

// 一个波长有多长：两个波峰之间，跟着波一起走。
function span(t, y, period, color, shown) {
  const phase = (((t * 150) % period) + period) % period;
  let x = period * 0.75 - phase + period;
  while (x < 560) x += period;
  alpha(shown * cl((x - 480) / 120), () => {
    const at = y - 128;
    line(x, at, x + period, at, ink, 6);
    for (const end of [x, x + period]) {
      line(end, at - 18, end, at + 18, ink, 6);
    }
  });
}

stage((t) => {
  const { coral, blue: blueLight, sky } = pal;
  const warm = ease(0, 0.9, t);
  const split = ease(1, 2.5, t),
    compare = ease(4, 5.1, t);
  skyAt(0, mix(sky, "#f8dcaa", warm), mix("#dcf0e5", "#fff4d9", warm));
  clouds(t + 5, 0, UP);
  const away = 1250 * compare;
  g.save();
  g.translate(away, 0);
  sun(1590, 300, 150, t + 5, 0, warm);
  const reach = ease(0.45, 1.1, t);
  if (reach > 0) {
    path(
      `M1480 262 L${lin(1480, PX + 60, reach)} ${lin(262, PY - 28, reach)} L${lin(1500, PX + 70, reach)} ${lin(420, PY + 20, reach)} L1500 418 Z`,
      "#fffef8",
    );
    sun(1590, 300, 150, t + 5, 0, warm);
  }
  g.restore();
  for (const [i, band] of BANDS.entries()) {
    if (split > 0) ribbon(band[0] ?? (i === 0 ? coral : blueLight), t, split, compare, i, band);
  }
  const pop = ease(0.1, 0.55, t);
  g.save();
  g.translate(PX + 30 + away, PY + 10 + (1 - pop) * 80);
  g.scale(1.15, 1.15);
  alpha(pop, () => {
    path("M0 -190 L-172 118 L172 118 Z", "#b9dfe6", "#b9dfe6", 22);
    path("M0 -190 L172 118 L120 118 L-14 -166 Z", "#8fc3d3", "#8fc3d3", 22);
    path("M-20 -130 L-138 92 L-104 92 Z", "#e6f5f3");
  });
  g.restore();
  if (compare > 0) {
    span(t, ROW[0], 640, coral, ease(5, 5.6, t));
    span(t, ROW[4], 411, blueLight, ease(5.4, 6, t));
  }
  ground(t + 5, 0, 1, UP);
  red.style.opacity = ease(4.7, 5.3, t);
  blue.style.opacity = ease(5.1, 5.7, t);
});
