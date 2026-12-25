// 片尾双击点赞的爱心：两圈白圈散开，弹出一颗大的，甩出几颗小的，然后跟着节拍跳。
import { backOut } from "../../code/draw.js";
import { phase } from "../../code/math.js";
import { heart } from "../../code/props.js";
import { piece } from "../../code/stage.js";
import { BEAT, EV, pulse } from "../../code/timing.js";

/** 双击的两下，隔四分之一拍 */
const TAPS = [EV.outside + BEAT / 4, EV.outside + BEAT / 2];

/** 爱心的半径 */
const R = 74;

/** 甩出去几颗小的 */
const SMALL = 7;

/** 点一下散开的一圈白圈，k 从 0 到 1 */
function ripple(ctx, k) {
  if (k <= 0 || k >= 1) return;
  ctx.save();
  ctx.globalAlpha *= 0.8 * (1 - k);
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(0, 0, 30 + 120 * k, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

piece(TAPS[0], (ctx, abs) => {
  const [first, second] = TAPS;
  for (const tap of TAPS) ripple(ctx, phase(abs, tap, tap + 0.35));
  const size = backOut(phase(abs, second, first + 0.45));
  if (size <= 0) return;
  const out = phase(abs, second, first + 0.75);
  if (out < 1)
    for (let i = 0; i < SMALL; i++) {
      const angle = -Math.PI / 2 + (i - (SMALL - 1) / 2) * 0.42;
      const far = 60 + 170 * out;
      ctx.save();
      ctx.globalAlpha *= 1 - out;
      heart(
        ctx,
        Math.cos(angle) * far,
        Math.sin(angle) * far,
        16 + (i % 3) * 6,
        "#ff7fa8",
        5100 + i,
      );
      ctx.restore();
    }
  heart(ctx, 0, 0, R * size * (1 + 0.07 * pulse(abs)), aq.param("color"), 5090);
});
