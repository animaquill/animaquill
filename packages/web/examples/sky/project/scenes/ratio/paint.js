import "aq/kit";
import { stage, skyAt, ground, pal, line, dot, alpha, UP } from "../../code/world.js";

const value = document.querySelector("#value");

// 一颗被弹开的光点：从左边蹦到自己的位置，落定时弹一下。
function burst(x, y, color, t, i) {
  if (t < 0) return;
  const p = 1 - Math.exp(-7 * t) * Math.cos(13 * t);
  alpha(Math.min(1, t * 8), () => {
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + i,
        near = 38 + 6 * p,
        far = near + 18 * p * (0.8 + 0.2 * Math.sin(t * 5 + k * 2 + i));
      line(
        x + Math.cos(a) * near,
        y + Math.sin(a) * near,
        x + Math.cos(a) * far,
        y + Math.sin(a) * far,
        color,
        7,
      );
    }
    dot(x, y, 27 * p, color);
  });
}

stage((t) => {
  const ratio = aq.param("ratio", t);
  if (value.textContent !== String(ratio)) value.textContent = ratio;
  skyAt(0, undefined, "#cfeaf0");
  const count = Math.max(1, Math.round(ratio)),
    step = Math.min(141, 760 / Math.max(1, count - 1));
  burst(1090, 384, pal.coral, t - 0.7, 0);
  for (let i = 0; i < count; i++) burst(1090 + i * step, 643, pal.blue, t - 1.05 - i * 0.13, i);
  ground(t + 21, 0, 1, UP);
});
