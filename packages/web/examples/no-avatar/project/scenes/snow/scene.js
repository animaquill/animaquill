// 镜头从窗口退出来，雪还在下，岗亭里亮着灯，他在给她回消息。
import { boothOutside } from "../../code/booth.js";
import { camera, fillBg, litFigure, vgrad, W } from "../../code/draw.js";
import { dadWithPhone, FACE_AT, faceZoom, phoneShift } from "../../code/his-face.js";
import { phase } from "../../code/math.js";
import { actor, person, stage } from "../../code/stage.js";
import { END, EV, TAPS } from "../../code/timing.js";

const dad = person("dad", "爸爸", { who: "dad" });
const phone = actor("phone", "他的手机");

/** 窗户里他的头在哪里 */
const DAD = [590, 925];

/** 他画多大 */
const DAD_S = 0.4;

/** 上一个场景里他的头在哪里。这个场景从那里开始往后退 */
const BEFORE = [540, 600];

/** 上一个场景里他画多大 */
const BEFORE_S = 1.42;

/** 退到最远时，他的头在画面的这个高度 */
const FAR_Y = 1055;

/** 手机在他身前的位置和大小，以他的头为原点 */
const HELD = { x: -10, y: 400, width: 150, height: 270, rot: -0.08 };

/** 他按屏幕按得多用力，0 到 1：在 TAPS 的每一拍上按一下，按得快，抬得慢 */
function pressing(abs) {
  return TAPS.reduce((most, beat) => {
    const d = abs - beat;
    return Math.max(most, d < -0.05 || d > 0.16 ? 0 : d < 0 ? 1 + d / 0.05 : 1 - d / 0.16);
  }, 0);
}

/** 窗户里的他：开头还在笑着流泪，慢慢变成微笑，一个字一个字地回她。窗框以外的部分看不见 */
function dadInWindow(c, abs) {
  const tap = pressing(abs);
  const settle = phase(abs, EV.snow, EV.snow + 0.6);
  const pose = dad.mood({
    coat: true,
    frontDetails: true,
    screenReflection: 0.5,
    eyes: "happy",
    mouth: settle < 0.6 ? "laugh" : "smile",
    tears: 1 - phase(abs, EV.snow + 0.2, EV.snow + 1.0),
    tilt: -0.05 * (1 - settle),
    arms: "type",
    typeHand: "half",
    handAt: [80, 352 + 12 * tap],
    tap,
  });
  const lit = (k) => {
    const [dx, dy] = phoneShift(k, phone, DAD, DAD_S, HELD);
    litFigure(k, (q) => dadWithPhone(q, dad, phone, DAD, DAD_S, pose, HELD), {
      shade: 0.24,
      shadeCol: "#1c3443",
      lights: [
        { x: 586 + dx, y: 1048 + dy, r: 124, rgb: "158,194,211", a: 0.26 },
        { x: 690, y: 875, r: 256, rgb: "246,192,121", a: 0.3 },
      ],
      rim: { ux: 0.8, uy: -0.5, rgb: "249,201,130", a: 0.38, width: 1.8 },
    });
  };
  dad(c, DAD, DAD_S, lit, 390);
}

/** 结尾的问题后面从上往下压暗的一条，字才看得清；dark 是压多暗 */
function shade(ctx, abs, dark) {
  const down = phase(abs, EV.ask, EV.ask + 0.3);
  if (down <= 0 || dark <= 0) return;
  const [top, height] = [300, 320];
  ctx.save();
  ctx.globalAlpha *= dark * down;
  ctx.fillStyle = vgrad(ctx, top, top + height, [
    [0, "rgba(8,8,14,0)"],
    [0.3, "rgba(8,8,14,1)"],
    [0.7, "rgba(8,8,14,1)"],
    [1, "rgba(8,8,14,0)"],
  ]);
  ctx.fillRect(0, top, W, height);
  ctx.restore();
}

stage(EV.snow, (ctx, abs) => {
  // 镜头退得很远，天空要先铺满，免得上边露出空白
  fillBg(ctx, "#070b1d");
  // 从他的脸退到整个岗亭：起步轻，越来越慢，到最后一帧还在退
  const t = phase(abs, EV.snow, END);
  const e = 1 - Math.pow(1 - t, 3) * (1 + 3 * t);
  const closeUp = faceZoom(EV.snow - EV.hisFace);
  const from = (BEFORE_S * closeUp) / DAD_S;
  const zoom = from * Math.pow(1 / from, e);
  const fromY = FACE_AT[1] + (BEFORE[1] - FACE_AT[1]) * closeUp;
  const x = BEFORE[0] + (DAD[0] - BEFORE[0]) * e,
    y = fromY + (FAR_Y - fromY) * e;
  ctx.save();
  camera(ctx, DAD[0], DAD[1], zoom, 0, x - DAD[0], y - DAD[1]);
  boothOutside(ctx, abs, (c) => dadInWindow(c, abs));
  ctx.restore();
  shade(ctx, abs, aq.param("shade"));
});
