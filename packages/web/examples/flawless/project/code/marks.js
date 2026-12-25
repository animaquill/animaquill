// 胎记和枫叶在脸上的位置。要把别的东西对准它们时来这里。
import { MARK_AT } from "./story.js";

/** 用 (x, y, s) 和姿势 p 画 drawKid 时，胎记中心落在哪里，换算和 birthmark() 一样。at 可以换成别的头坐标点。 */
export function markPoint(x, y, s, p, at = MARK_AT) {
  const fx = (p.turn ?? 0) * 20 * 0.7;
  const t = p.tilt ?? 0;
  const mx = at[0] + fx,
    my = at[1];
  return [
    x + (mx * Math.cos(t) - my * Math.sin(t) + (p.headX ?? 0)) * s,
    y + (mx * Math.sin(t) + my * Math.cos(t) + (p.headY ?? 0)) * s,
  ];
}

// ================================================================ 她脸上的小叶子
/** 她脸颊上画叶子的位置（头的坐标），和他胎记的地方对应。 */
export const HER_MARK = [78, 84];
