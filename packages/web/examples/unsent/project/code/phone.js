// 手机本身：外框、背面、状态栏、锁屏、通知。
import { devScale, fit, fitLines, measure, paint, poly, ROW, rr, text } from "./draw.js";
import { COLOR, FONT, INK } from "./look.js";
import { through } from "./stage.js";

/** 通知上通用的字 */
const WORDS = {
  now: "现在", // 刚到的通知，没写几点的时候
};

/** 屏幕有多宽。屏幕上的东西都按 600 × 1280 画，左上角是 0, 0 */
export const SW = 600;

/** 屏幕有多高 */
export const SH = 1280;

/** 一部手机，中心在 cx, cy，s 是大小，rot 是弧度。screen 画屏幕里的东西 */
export function phone(ctx, cx, cy, s, rot, screen) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.scale(s, s);
  ctx.translate(-SW / 2, -SH / 2);
  rr(ctx, -26, -26, SW + 52, SH + 52, 96);
  paint(ctx, "#121214", INK, 7);
  // 金属边框左边映着暖光，右边映着冷光，在暗的房间里也看得清
  const rim = ctx.createLinearGradient(-26, 0, SW + 26, 0);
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
  // 前置摄像头
  ctx.fillStyle = "#000";
  rr(ctx, SW / 2 - 90, 18, 180, 50, 25);
  ctx.fill();
  ctx.restore();
}

/** 手机的屏幕照亮的一圈，在 phone 之前画，位置一样。a 是多亮，rgb 是光的颜色，写成 "r,g,b" */
export function phoneHalo(ctx, cx, cy, s, rot = 0, a = 1, rgb = "120,150,255") {
  if (a <= 0) return;
  const col = (k) => `rgba(${rgb},${(k * a).toFixed(3)})`;
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.scale(s, s);
  // 很淡很宽的一层
  const R = 1000,
    wy = -160;
  const w = ctx.createRadialGradient(0, wy, 0, 0, wy, R);
  w.addColorStop(0, col(0.15));
  w.addColorStop(0.28, col(0.09));
  w.addColorStop(0.55, col(0.035));
  w.addColorStop(0.8, col(0.01));
  w.addColorStop(1, col(0));
  ctx.fillStyle = w;
  ctx.fillRect(-R, wy - R, 2 * R, 2 * R);
  // 贴着边的两层：用投影画，形状比手机小一圈，被手机盖住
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
 * 手机的背面，中心在 cx, cy，宽 w 高 h，rot 是弧度。look 是它的样子：caseColor 是壳的颜色，cameraColor 是镜头那一块
 * 的颜色，triple 是三个镜头。
 */
export function phoneBack(ctx, cx, cy, w, h, rot = 0, look = {}) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.scale(w / 360, w / 360);
  const hh = (h / w) * 180;
  const { caseColor = "#262832", cameraColor = "#363944", triple = false } = look;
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
  // 侧边的按键，被壳的边挡住一半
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
  // 壳边鼓起的一圈和里面的缝
  rr(ctx, -172, -hh + 8, 344, 2 * hh - 16, 49);
  ctx.strokeStyle = "rgba(255,227,241,0.5)";
  ctx.lineWidth = 3;
  ctx.stroke();
  rr(ctx, -164, -hh + 16, 328, 2 * hh - 32, 43);
  ctx.strokeStyle = "rgba(103,55,81,0.22)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // 几道浅浅的划痕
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
  // 镜头那一块，边长 b，左上角在 bx, by；里面的东西都按它算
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
  const lenses = triple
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
    fy = by + b * (triple ? 0.17 : 0.29);
  circle(fx, fy, b * 0.067, "#e8d9cc", "#926d7e", 1.4);
  circle(fx, fy, b * 0.042, "#fff0d9");
  circle(fx - 2, fy - 2, 2, "#fff8ec");
  circle(bx + b * 0.72, by + b * (triple ? 0.84 : 0.71), b * 0.045, "#34343e", "#ad879b", 1.3);
  circle(bx + b * 0.89, by + b * 0.23, 1.5, "#5f4358");
  // 底边的充电口和喇叭孔
  box(-15, hh - 3, 30, 3.2, 1.6, "#5f4358");
  for (const side of [-1, 1])
    for (let i = 0; i < 4; i++) circle(side * (29 + i * 6), hh - 1, 1.2, "#705063");
  ctx.restore();
}

/** 手机两边的按键，在 phone 之前画，位置一样，只露出一点边。press 是电源键按进去多少，0 到 1 */
export function phoneButtons(ctx, cx, cy, s, rot, press = 0) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.scale(s, s);
  ctx.translate(-SW / 2, -SH / 2);
  const px = SW + 22 - 9 * press;
  poly(
    ctx,
    [
      [px, 300],
      [px + 14, 306],
      [px + 14, 456],
      [px, 462],
    ],
    1501,
    0.6,
  );
  paint(ctx, "#2a2a2e", INK, 4);
  for (const [y0, y1] of [
    [250, 330],
    [356, 436],
  ]) {
    poly(
      ctx,
      [
        [-22, y0],
        [-36, y0 + 6],
        [-36, y1 - 6],
        [-22, y1],
      ],
      1502 + y0,
      0.6,
    );
    paint(ctx, "#2a2a2e", INK, 4);
  }
  ctx.restore();
}

/** 状态栏上的信号格 */
function signalIcon(ctx, x, y, color) {
  ctx.fillStyle = color;
  for (let i = 0; i < 4; i++) {
    rr(ctx, x + i * 9, y - 6 - i * 5, 6, 8 + i * 5, 2);
    ctx.fill();
  }
}

/** 状态栏上的无线网 */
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

/** 状态栏上的电池，level 是还剩多少，0 到 1，不到两成变红 */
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

/** 屏幕最上面一条：时间、信号、电池。st.time 是时间，st.battery 是电量，浅色的界面上 st.dark 用黑字 */
export function statusBar(ctx, st) {
  const col = st.dark ? "#111" : "#fff";
  ctx.save();
  text(ctx, st.time, 96, 46, {
    size: fit(ctx, st.time, 30, 150, FONT.ui, 700),
    font: FONT.ui,
    weight: 700,
    fill: col,
  });
  const rx = SW - 70;
  battery(ctx, rx - 26, 46, st.battery ?? 0.34, col);
  ctx.restore();
  wifiIcon(ctx, rx - 66, 46, col);
  signalIcon(ctx, rx - 128, 54, col);
}

/** 锁屏的壁纸：傍晚的天，星星和月牙，山坡上一架空着的秋千 */
function wallpaper(ctx) {
  const g = ctx.createLinearGradient(0, 0, 0, SH);
  g.addColorStop(0, "#121843");
  g.addColorStop(0.42, "#262a66");
  g.addColorStop(0.68, "#4d3a7a");
  g.addColorStop(0.82, "#9a5f86");
  g.addColorStop(0.9, "#c98a8e");
  g.addColorStop(1, "#c98a8e");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, SW, SH);
  // 星星，几颗大的带十字光
  let s = 77;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 46; i++) {
    const x = rnd() * SW,
      y = 60 + rnd() * 820,
      big = rnd() > 0.86;
    ctx.fillStyle = `rgba(235,238,255,${(0.35 + 0.5 * rnd()) * (1 - y / 1100)})`;
    ctx.beginPath();
    ctx.arc(x, y, big ? 3 : 1.6, 0, Math.PI * 2);
    ctx.fill();
    if (big) {
      ctx.fillRect(x - 9, y - 0.8, 18, 1.6);
      ctx.fillRect(x - 0.8, y - 9, 1.6, 18);
    }
  }
  // 月牙和它的光晕
  const mg = ctx.createRadialGradient(470, 448, 0, 470, 448, 130);
  mg.addColorStop(0, "rgba(255,240,215,0.35)");
  mg.addColorStop(1, "rgba(255,240,215,0)");
  ctx.fillStyle = mg;
  ctx.fillRect(340, 318, 260, 260);
  ctx.save();
  ctx.beginPath();
  ctx.arc(470, 448, 32, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = "#fff1d6";
  ctx.fillRect(430, 410, 80, 80);
  ctx.fillStyle = "#2c2d6b";
  ctx.beginPath();
  ctx.arc(484, 438, 30, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  // 山坡后面的余晖
  const hg = ctx.createRadialGradient(300, 1080, 0, 300, 1080, 460);
  hg.addColorStop(0, "rgba(255,190,170,0.35)");
  hg.addColorStop(1, "rgba(255,190,170,0)");
  ctx.fillStyle = hg;
  ctx.fillRect(-160, 620, 920, 920);
  // 山坡，坡顶一线亮边
  const hill = () => {
    ctx.beginPath();
    ctx.moveTo(-10, 1110);
    ctx.bezierCurveTo(140, 1010, 420, 990, 610, 1090);
    ctx.lineTo(610, SH + 10);
    ctx.lineTo(-10, SH + 10);
    ctx.closePath();
  };
  hill();
  ctx.fillStyle = "#14143a";
  ctx.fill();
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-10, 1110);
  ctx.bezierCurveTo(140, 1010, 420, 990, 610, 1090);
  ctx.strokeStyle = "rgba(255,200,190,0.45)";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.restore();
  // 秋千，座板歪着一点，像刚有人离开
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const frame = () => {
    ctx.beginPath();
    ctx.moveTo(196, 1022);
    ctx.lineTo(240, 820);
    ctx.lineTo(268, 1018);
    ctx.moveTo(392, 1020);
    ctx.lineTo(420, 820);
    ctx.lineTo(452, 1030);
    ctx.moveTo(226, 822);
    ctx.lineTo(436, 822);
  };
  frame();
  ctx.strokeStyle = "rgba(255,200,190,0.3)";
  ctx.lineWidth = 13;
  ctx.stroke();
  frame();
  ctx.strokeStyle = "#14143a";
  ctx.lineWidth = 8;
  ctx.stroke();
  ctx.translate(330, 824);
  ctx.rotate(0.07);
  ctx.strokeStyle = "#14143a";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-34, 0);
  ctx.lineTo(-34, 140);
  ctx.moveTo(34, 0);
  ctx.lineTo(34, 140);
  ctx.stroke();
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(-46, 142);
  ctx.lineTo(46, 142);
  ctx.stroke();
  ctx.restore();
}

/** 锁屏：壁纸、状态栏、日期和大大的时间。st 是给 statusBar 的，opts.date 是日期 */
export function lockScreen(ctx, st, { date = "" } = {}) {
  wallpaper(ctx);
  statusBar(ctx, st);
  // 日期长了折成几行，往上长，不压着下面的时间
  const { size, rows } = fitLines(ctx, date, 34, [SW - 80, 110], FONT.ui, 700);
  rows.forEach((row, i) =>
    text(ctx, row, SW / 2, 170 - (rows.length - 1 - i) * ROW * size, {
      size,
      font: FONT.ui,
      weight: 700,
      fill: "rgba(255,255,255,0.85)",
    }),
  );
  text(ctx, st.time, SW / 2, 290, {
    size: fit(ctx, st.time, 170, SW - 60, FONT.ui, 700),
    font: FONT.ui,
    weight: 700,
    fill: "rgba(255,255,255,0.95)",
  });
  // 左下角和右下角的两个按钮
  for (const x of [90, SW - 90]) {
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    ctx.beginPath();
    ctx.arc(x, SH - 120, 44, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = "rgba(255,255,255,0.8)";
  rr(ctx, SW / 2 - 90, SH - 30, 180, 8, 4);
  ctx.fill();
}

/** 界面上的一行字，比 room 宽就缩小 */
export function label(ctx, words, x, y, room, style) {
  const size = fit(ctx, words, style.size, room, FONT.ui, style.weight);
  text(ctx, words, x, y, { ...style, font: FONT.ui, size });
}

/** 把一段字按 maxW 的宽度折成几行，用 ctx 现在的字体 */
export function wrap(ctx, s, maxW) {
  const out = [];
  let cur = "";
  for (const ch of Array.from(s)) {
    if (ctx.measureText(cur + ch).width > maxW && cur) {
      out.push(cur);
      cur = ch;
    } else cur += ch;
  }
  if (cur) out.push(cur);
  return out.length ? out : [""];
}

/** 一条通知有多高：正文一行矮一点，两行高一点 */
export function notificationHeight(ctx, w, n) {
  ctx.save();
  ctx.font = `400 27px ${FONT.ui}`;
  const lines = wrap(ctx, n.body, w - 140).length;
  ctx.restore();
  return lines > 1 ? 166 : 128;
}

/** 一条通知，左上角在 x, y，宽 w。n 是 { title, body, time }，正文最多显示两行。返回它有多高 */
export function notification(ctx, x, y, w, n, alpha = 1) {
  const h = notificationHeight(ctx, w, n);
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = "rgba(245,245,247,0.94)";
  rr(ctx, x, y, w, h, 32);
  ctx.fill();
  ctx.fillStyle = "#07c160";
  rr(ctx, x + 22, y + 30, 68, 68, 16);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.ellipse(x + 56, y + 62, 22, 18, 0, 0, Math.PI * 2);
  ctx.fill();
  // 时间放在右边，名字长了缩小，不压住它
  const time = n.time ?? WORDS.now;
  const timeSize = fit(ctx, time, 22, 150, FONT.ui);
  const room = w - 26 - measure(ctx, time, timeSize, FONT.ui) - 20 - 110;
  text(ctx, n.title, x + 110, y + 44, {
    size: fit(ctx, n.title, 28, room, FONT.ui, 700),
    font: FONT.ui,
    weight: 700,
    fill: "#111",
    align: "left",
  });
  text(ctx, time, x + w - 26, y + 44, {
    size: timeSize,
    font: FONT.ui,
    fill: "#888",
    align: "right",
  });
  ctx.save();
  ctx.font = `400 27px ${FONT.ui}`;
  wrap(ctx, n.body, w - 140)
    .slice(0, 2)
    .forEach((l, k) =>
      text(ctx, l, x + 110, y + 88 + k * 38, {
        size: 27,
        font: FONT.ui,
        fill: "#333",
        align: "left",
      }),
    );
  ctx.restore();
  ctx.restore();
  return h;
}
