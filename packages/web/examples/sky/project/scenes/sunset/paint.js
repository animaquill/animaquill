import "aq/kit";
import {
  stage,
  skyAt,
  sun,
  clouds,
  ground,
  ease,
  lin,
  rnd,
  pal,
  g,
  path,
  line,
  dot,
  alpha,
} from "../../code/world.js";

const airText = document.querySelector("#air");
const noonText = document.querySelector("#noon");
const TAU = Math.PI * 2;
let blue, coral, cream;

function sunsetRays(t, d) {
  const a = ease(1.9, 2.7, t) * (1 - ease(aq.duration - 0.8, aq.duration - 0.1, t));
  if (a < 0.01) return;
  const sx = lin(1513, 1585, d),
    sy = lin(226, 642, d),
    ex = 636,
    ey = 617;
  alpha(a, () => {
    alpha(0.58, () => path("M58 524 C410 302 1160 267 1860 520", null, "#fff3cc", 4));
    const noon = ease(2.2, 2.8, t) * (1 - ease(5, 5.5, t));
    alpha(noon * 0.72, () => {
      g.save();
      g.setLineDash([13, 14]);
      line(ex, 358, ex, ey, "#fff3cc", 4);
      g.restore();
      dot(ex, 358, 8, "#fff3cc");
      noonText.style.opacity = noon;
    });
    alpha(0.53, () => {
      line(sx - 102, sy - 8, ex + 10, ey, cream, 26);
      line(sx - 105, sy - 8, ex + 10, ey, coral, 12);
    });
    for (let i = 0; i < 15; i++) {
      const p = (t * 0.55 + i / 15 + 2) % 1,
        x = lin(sx - 109, ex + 9, p),
        y = lin(sy - 8, ey, p);
      line(x + 21, y + 1, x, y, "#f47751", 6);
      dot(x, y, 8, i % 3 === 0 ? cream : "#ce533c");
    }
    alpha(ease(3, 4.3, t), () => {
      for (let i = 0; i < 110; i++) {
        const p = i / 110,
          q = (t * 0.8 + rnd(i, 50)) % 1,
          x = lin(sx - 115, ex + 105, p),
          y = lin(sy - 8, ey, p);
        const dir = rnd(i, 4) * TAU,
          l = 60 + rnd(i, 8) * 330;
        alpha((1 - q) * (0.95 - 0.45 * p), () => {
          const X = x + Math.cos(dir) * q * l,
            Y = y + Math.sin(dir) * q * l;
          line(X - Math.cos(dir) * 16, Y - Math.sin(dir) * 16, X, Y, blue, 5);
          dot(X, Y, 6 + rnd(i, 9) * 3, blue);
        });
      }
    });
    airText.style.opacity = a;
  });
}

stage((t) => {
  ({ blue, coral, cream } = pal);
  const d = ease(0, aq.duration - 1.2, t);
  skyAt(d);
  sun(lin(1513, 1585, d), lin(226, 642, d), lin(92, 116, d), t + 30, d);
  clouds(t + 30, d);
  ground(t + 30, d, 1 - 0.6 * d);
  sunsetRays(t, d);
});
