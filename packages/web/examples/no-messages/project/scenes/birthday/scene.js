// 他戴着派对帽，一个人对着一根蜡烛过十七岁生日。他吹响派对喇叭，纸卷又软软地垂下来，他看向桌上黑着的手机。
import { candlelitDesk } from "../../code/desk.js";
import {
  bloom,
  camera,
  easeIn,
  easeInOut,
  easeOut,
  handheld,
  lerp2,
  smearV,
} from "../../code/draw.js";
import { phase, smooth } from "../../code/math.js";
import { actor, cutAt, person, stage } from "../../code/stage.js";
import { EV } from "../../code/timing.js";

const he = person("he", "他", { wears: "hat" });
const cake = actor("cake", "纸杯蛋糕", {}, { round: true });
const horn = actor("horn", "派对喇叭");
const hisPhone = actor("phone", "他的手机");

/** 从这一刻起吹喇叭，纸卷弹出去 */
const TOOT = 0.3;

/** 从这一刻起没气了，纸卷缩回来一半 */
const SAG = 0.78;

/** 纸卷缩完、垂到底 */
const LIMP = 1.3;

/** 派对喇叭：u 是吹出来多长，droop 是垂下去多少 */
function hornAt(abs) {
  let u = 0;
  if (abs >= SAG) u = 1 - 0.62 * easeInOut(phase(abs, SAG, LIMP));
  else if (abs >= TOOT) u = easeOut(phase(abs, TOOT, 0.46));
  return { u, droop: easeInOut(phase(abs, 0.62, LIMP)) };
}

/** 他的表情：闭着眼吹，吹完叹一口气，眼睛转向手机 */
function sigh(abs) {
  const blowing = abs > 0.27 && abs < 0.66;
  const down = smooth(phase(abs, 0.8, 1.15));
  const toPhone = smooth(phase(abs, 1.05, LIMP));
  return {
    eyes: blowing && abs < 0.55 ? "shut" : "sleepy",
    mouth: blowing ? "blow" : "flat",
    look: lerp2([-0.2, 0.55], [0.85, 0.85], toPhone),
    headY: Math.sin(abs * 1.6) * 3 + 7 * down - (blowing ? 3 : 0),
  };
}

stage(0, (ctx, abs) => {
  const leaves = cutAt(EV.tilt);
  const push = easeInOut(phase(abs, 0, leaves - 0.25));
  // 最后镜头跟着他的眼睛往下甩，越来越快，画面拖成竖的
  const tilt = easeIn(phase(abs, leaves - 0.42, leaves));
  const [hx, hy, hr] = handheld(abs, 3, 1);
  const draw = (c) => {
    c.save();
    camera(c, 512 + 30 * push, 845 + 25 * push + 560 * tilt, 1.36 + 0.16 * push, hr, hx, hy);
    candlelitDesk(
      c,
      abs,
      { he, cake, horn, phone: hisPhone },
      { lit: 1, kid: sigh(abs), phoneOn: 0, blur: 2.4 - 0.8 * push, blown: hornAt(abs) },
    );
    c.restore();
  };
  smearV(ctx, draw, 190 * tilt * tilt, "tiltOut");
  bloom(ctx, 0.32);
});
