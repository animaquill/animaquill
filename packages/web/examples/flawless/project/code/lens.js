// 镜头四周的暗角。要改暗角的范围和形状时来这里。
import { H, W } from "./draw.js";

/** 给整个画面四周压暗，a 是四角的浓度 0 到 1。在镜头变换之外调用。 */
export function vignette(ctx, a) {
  const g = ctx.createRadialGradient(W / 2, H * 0.46, H * 0.3, W / 2, H * 0.46, H * 0.78);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(1, `rgba(0,0,0,${a.toFixed(2)})`);
  ctx.fillStyle = g;
  ctx.fillRect(-60, -60, W + 120, H + 120);
}
