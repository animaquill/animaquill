// 手机本身：正面的外框、屏幕照出来的光、背面，还有屏幕最上面一行的时间和电量。
import { devScale, fit, paint, rr, text } from "./draw.js";
import { COLOR, FONT, INK } from "./look.js";
import { through } from "./stage.js";

/** 屏幕的宽和高：屏幕里的东西都按 600 × 1280 画，左上角是 0, 0。 */
export const SW = 600;

export const SH = 1280;

/** 外框比屏幕每边多出这么宽 */
const FRAME = 26;

/** 一部手机连外框的中心和宽高，给 actor 用：phone(c, ...phoneBox(P), draw)。P 是 lens.js 里手机的位置 { cx, cy, s }。 */
export const phoneBox = ({ cx, cy, s }) => [
  [cx, cy],
  [(SW + 2 * FRAME) * s, (SH + 2 * FRAME) * s],
];

/** 手机的正面。中心在 cx, cy，大小是 s，转 rot 弧度；screen(ctx) 画屏幕里的东西，超出屏幕的切掉。 */
export function phone(ctx, cx, cy, s, rot, screen) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.scale(s, s);
  ctx.translate(-SW / 2, -SH / 2);
  rr(ctx, -FRAME, -FRAME, SW + 2 * FRAME, SH + 2 * FRAME, 96);
  paint(ctx, "#121214", INK, 7);
  // 金属边框反光：左边暖，右边冷，手机在黑屋子里才看得清
  const rim = ctx.createLinearGradient(-FRAME, 0, SW + FRAME, 0);
  rim.addColorStop(0, "rgba(255,196,140,0.5)");
  rim.addColorStop(0.16, "rgba(255,196,140,0)");
  rim.addColorStop(0.84, "rgba(185,200,255,0)");
  rim.addColorStop(1, "rgba(185,200,255,0.4)");
  ctx.strokeStyle = rim;
  ctx.lineWidth = 6;
  rr(ctx, -14, -14, SW + 28, SH + 28, 84);
  ctx.stroke();
  ctx.save();
  rr(ctx, 0, 0, SW, SH, 70);
  ctx.clip();
  through(ctx, [0, 0, SW, SH], () => screen(ctx));
  ctx.restore();
  // 屏幕顶上装前置镜头的那一块
  ctx.fillStyle = "#000";
  rr(ctx, SW / 2 - 90, 18, 180, 50, 25);
  ctx.fill();
  ctx.restore();
}

/**
 * 黑屋子里，屏幕照在手机周围的光；画手机之前先画它，位置一样。紧贴着外框最亮，往外 250 个单位就没了，再外面是很淡的
 * 一大片。只会照亮，不会把黑的地方弄灰。a 是多亮，rgb 是光的颜色。
 */
export function phoneHalo(ctx, cx, cy, s, rot = 0, a = 1, rgb = "120,150,255") {
  if (a <= 0) return;
  const col = (k) => `rgba(${rgb},${(k * a).toFixed(3)})`;
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.scale(s, s);
  // 很淡的一大片，中心比手机中间高一点
  const reach = 1000,
    middle = -160;
  const wash = ctx.createRadialGradient(0, middle, 0, 0, middle, reach);
  wash.addColorStop(0, col(0.15));
  wash.addColorStop(0.28, col(0.09));
  wash.addColorStop(0.55, col(0.035));
  wash.addColorStop(0.8, col(0.01));
  wash.addColorStop(1, col(0));
  ctx.fillStyle = wash;
  ctx.fillRect(-reach, middle - reach, 2 * reach, 2 * reach);
  // 贴着外框的两圈光，是一块藏在手机后面的形状的投影；形状比手机小一圈，手机震动时也露不出来
  const d = devScale(ctx);
  for (const [blur, k] of [
    [190, 0.62],
    [46, 0.4],
  ]) {
    ctx.shadowColor = col(k);
    ctx.shadowBlur = blur * d;
    ctx.fillStyle = col(k);
    rr(ctx, -SW / 2 + 24, -SH / 2 + 24, SW - 48, SH - 48, 70);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * 手机的背面，近景用：手机壳、侧面的键、镜头里的反光都画出来。中心在 cx, cy，宽高是 w、h，转 rot 弧度。
 * look.triple 是三个镜头，不写是两个；caseColor 是手机壳的颜色，cameraColor 是镜头那一块的颜色。
 */
function detailedPhoneBack(ctx, cx, cy, w, h, rot, look) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.scale(w / 360, w / 360);
  const hh = (h / w) * 180;
  const caseColor = look.caseColor ?? "#262832";
  const cameraColor = look.cameraColor ?? "#363944";
  const circle = (x, y, r, fill, stroke, line = 1) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = line;
      ctx.stroke();
    }
  };
  const box = (x, y, bw, bh, r, color) => {
    ctx.fillStyle = color;
    rr(ctx, x, y, bw, bh, r);
    ctx.fill();
  };
  // 侧面的键压在手机壳后面，壳的下沿有一道暗边
  for (const [x, y, bh] of [
    [-187, -hh + 182, 24],
    [-187, -hh + 230, 60],
    [-187, -hh + 307, 60],
    [179, -hh + 257, 103],
  ]) {
    box(x, y, 9, bh, 4, "#635366");
    box(x + 1, y + 3, 5, bh - 6, 2, "#b9a3b2");
  }
  box(-180, -hh + 7, 360, 2 * hh, 55, "#5b4356");
  box(-180, -hh, 360, 2 * hh, 55, caseColor);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.save();
  rr(ctx, -177, -hh + 3, 354, 2 * hh - 6, 52);
  ctx.clip();
  const finish = ctx.createLinearGradient(-180, -hh, 180, hh);
  finish.addColorStop(0, "rgba(255,242,248,0.19)");
  finish.addColorStop(0.43, "rgba(255,240,248,0.03)");
  finish.addColorStop(1, "rgba(67,30,57,0.24)");
  ctx.fillStyle = finish;
  ctx.fillRect(-180, -hh, 360, 2 * hh);
  // 壳边凸起的一圈，和里面的一道缝
  rr(ctx, -172, -hh + 8, 344, 2 * hh - 16, 49);
  ctx.strokeStyle = "rgba(255,227,241,0.5)";
  ctx.lineWidth = 3;
  ctx.stroke();
  rr(ctx, -164, -hh + 16, 328, 2 * hh - 32, 43);
  ctx.strokeStyle = "rgba(103,55,81,0.22)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // 几道磨花的印子
  ctx.lineCap = "round";
  ctx.strokeStyle = "rgba(255,233,243,0.26)";
  ctx.lineWidth = 1.4;
  for (const [x, y, dx, dy] of [
    [128, -hh + 105, -7, 20],
    [142, hh - 140, -8, 17],
    [-136, hh - 91, 8, -14],
    [75, hh - 55, 18, -4],
  ]) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + dx, y + dy);
    ctx.stroke();
  }
  ctx.restore();
  // 镜头那一块；里面的位置都从它的左上角算
  const b = 156,
    bx = -148,
    by = -hh + 30;
  box(bx + 3, by + 6, b, b, 31, "rgba(41,24,37,0.35)");
  box(bx, by, b, b, 31, cameraColor);
  ctx.strokeStyle = "#6e4059";
  ctx.lineWidth = 3;
  ctx.stroke();
  rr(ctx, bx + 4, by + 4, b - 8, b - 8, 27);
  ctx.strokeStyle = "rgba(255,222,237,0.42)";
  ctx.lineWidth = 1.7;
  ctx.stroke();
  const lenses = look.triple
    ? [
        [0.29, 0.28],
        [0.29, 0.72],
        [0.72, 0.5],
      ]
    : [
        [0.3, 0.29],
        [0.3, 0.71],
      ];
  const r = b * 0.167;
  for (const [u, v] of lenses) {
    const x = bx + b * u,
      y = by + b * v;
    circle(x + 1.3, y + 2.6, r + 2, "rgba(45,23,39,0.48)");
    const metal = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
    metal.addColorStop(0, "#bdafb9");
    metal.addColorStop(0.35, "#716574");
    metal.addColorStop(1, "#423a4d");
    circle(x, y, r, metal, "#24202d", 2);
    circle(x, y, r * 0.79, "#121420", "#c4b7c2", 0.8);
    const glass = ctx.createRadialGradient(x - r * 0.28, y - r * 0.3, 0, x, y, r * 0.67);
    glass.addColorStop(0, "#375b75");
    glass.addColorStop(0.55, "#182438");
    glass.addColorStop(1, "#080d19");
    circle(x, y, r * 0.63, glass);
    circle(x + r * 0.05, y + r * 0.03, r * 0.31, "#080d18", "rgba(107,132,158,0.35)", 0.7);
    ctx.strokeStyle = "rgba(159,191,214,0.65)";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.73, -2.6, -1.2);
    ctx.stroke();
    circle(x - r * 0.3, y - r * 0.34, r * 0.1, "#b6d1e0");
    circle(x + r * 0.3, y + r * 0.3, r * 0.08, "rgba(106,133,176,0.65)");
  }
  const fx = bx + b * 0.72,
    fy = by + b * (look.triple ? 0.17 : 0.29);
  circle(fx, fy, b * 0.067, "#e8d9cc", "#926d7e", 1.4);
  circle(fx, fy, b * 0.042, "#fff0d9");
  circle(fx - 2, fy - 2, 2, "#fff8ec");
  circle(bx + b * 0.72, by + b * (look.triple ? 0.84 : 0.71), b * 0.045, "#34343e", "#ad879b", 1.3);
  circle(bx + b * 0.89, by + b * 0.23, 1.5, "#5f4358");
  // 下沿的充电口和出声的小孔
  box(-15, hh - 3, 30, 3.2, 1.6, "#5f4358");
  for (const side of [-1, 1])
    for (let i = 0; i < 4; i++) circle(side * (29 + i * 6), hh - 1, 1.2, "#705063");
  ctx.restore();
}

/**
 * 手机的背面。中心在 cx, cy，宽高是 w、h，转 rot 弧度；torch 大于 0.5 时手电筒亮着。
 * 远处的手机画个大概就够；look.detailed 是近景，看得清每个零件，颜色怎么写见 detailedPhoneBack。
 */
export function phoneBack(ctx, cx, cy, w, h, rot = 0, torch = 0, look = {}) {
  if (look.detailed) {
    detailedPhoneBack(ctx, cx, cy, w, h, rot, look);
    return;
  }
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  const spill = ctx.createRadialGradient(0, -h / 2, 0, 0, -h / 2, w * 1.3);
  spill.addColorStop(0, "rgba(180,210,255,0.35)");
  spill.addColorStop(1, "rgba(180,210,255,0)");
  ctx.fillStyle = spill;
  ctx.fillRect(-w * 1.3, -h / 2 - w * 1.3, w * 2.6, w * 1.6);
  ctx.fillStyle = "#1b1b20";
  rr(ctx, -w / 2, -h / 2, w, h, w * 0.18);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(2.5, w * 0.06);
  ctx.stroke();
  const b = w * 0.42,
    bx = -w / 2 + w * 0.1,
    by = -h / 2 + w * 0.1;
  ctx.fillStyle = "#2e2e36";
  rr(ctx, bx, by, b, b, b * 0.28);
  ctx.fill();
  ctx.lineWidth = Math.max(1.5, w * 0.035);
  ctx.stroke();
  ctx.fillStyle = "#0c0c10";
  for (const [u, v] of [
    [0.3, 0.3],
    [0.3, 0.72],
  ]) {
    ctx.beginPath();
    ctx.arc(bx + b * u, by + b * v, b * 0.17, 0, Math.PI * 2);
    ctx.fill();
  }
  const lx = bx + b * 0.74,
    ly = by + b * 0.3;
  ctx.fillStyle = torch > 0.5 ? "#fffdf2" : "#cfcfc6";
  ctx.beginPath();
  ctx.arc(lx, ly, b * 0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** 信号的四格，x, y 是左下角 */
function signalIcon(ctx, x, y, color) {
  ctx.fillStyle = color;
  for (let i = 0; i < 4; i++) {
    rr(ctx, x + i * 9, y - 6 - i * 5, 6, 8 + i * 5, 2);
    ctx.fill();
  }
}

/** 无线网的三道弧，x, y 是下面那个尖 */
function wifiIcon(ctx, x, y, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  for (let i = 1; i <= 3; i++) {
    ctx.beginPath();
    ctx.arc(x, y + 6, i * 7, -Math.PI * 0.75, -Math.PI * 0.25);
    ctx.stroke();
  }
}

/** 电池，x, y 是左边的中间；level 是剩多少电，0 到 1，少于两成变红 */
function battery(ctx, x, y, level, color) {
  ctx.strokeStyle = color;
  ctx.globalAlpha *= 0.9;
  ctx.lineWidth = 2.5;
  rr(ctx, x, y - 11, 44, 22, 6);
  ctx.stroke();
  ctx.fillStyle = level < 0.2 ? COLOR.red : color;
  rr(ctx, x + 4, y - 7, 36 * level, 14, 3);
  ctx.fill();
  ctx.fillStyle = color;
  rr(ctx, x + 46, y - 4, 4, 8, 2);
  ctx.fill();
}

/** 屏幕最上面一行：时间、信号、无线网、电池。bar.time 是时间，battery 是剩多少电（0 到 1），dark 是写成黑字，浅色的界面用。 */
export function statusBar(ctx, bar) {
  const color = bar.dark ? "#111" : "#fff";
  const right = SW - 70;
  ctx.save();
  // 时间写长了就缩小，不碰到中间那一块
  const size = fit(ctx, bar.time, 30, 150, FONT.ui, 700);
  text(ctx, bar.time, 96, 46, { size, font: FONT.ui, weight: 700, fill: color });
  battery(ctx, right - 26, 46, bar.battery ?? 0.34, color);
  ctx.restore();
  ctx.save();
  wifiIcon(ctx, right - 66, 46, color);
  signalIcon(ctx, right - 128, 54, color);
  ctx.restore();
}
