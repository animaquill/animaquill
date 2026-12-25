// 手机界面上的小零件：玫瑰、字、心和气泡的图标、头像、提醒人看这里的黄框、键盘、换页、从屏幕里拖出来的东西。
import { fit, fitLines, measure, ROW, rr, text } from "./draw.js";
import { drawKid } from "./kid.js";
import { FONT } from "./look.js";
import { clamp } from "./math.js";
import { SH, SW } from "./phone.js";

/** 爸爸每句话后面都带的那朵玫瑰。x, y 是左边的中间，和 size 这么大的字一样高。 */
function rose(c, x, y, size) {
  const s = size / 40;
  c.save();
  c.translate(x + 16 * s, y + 1 * s);
  c.scale(s, s);
  c.lineCap = "round";
  c.strokeStyle = "#3d8b3a";
  c.lineWidth = 3.6;
  c.beginPath();
  c.moveTo(-1, 2);
  c.quadraticCurveTo(3, 12, -4, 22);
  c.stroke();
  c.fillStyle = "#4caf50";
  c.beginPath();
  c.ellipse(5, 13, 7, 3.4, -0.6, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#e8394f";
  c.beginPath();
  c.ellipse(0, -6, 11.5, 10.5, 0, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = "#a3162b";
  c.lineWidth = 2.2;
  c.beginPath();
  c.arc(0, -6, 6.2, 0.4, 5.6);
  c.stroke();
  c.beginPath();
  c.arc(0.8, -7, 2.6, 2, 7.6);
  c.stroke();
  c.restore();
}

/**
 * 在界面上写一行字，返回有多宽。x 是左边，align 写 "center" 是中间，写 "right" 是右边；y 是字的中间。
 * room 是最多这么宽，放不下就缩小；rose 是后面跟一朵玫瑰。color、weight、font、alpha 可以不写。
 */
export function say(c, s, x, y, size, o = {}) {
  const fam = o.font ?? FONT.ui;
  if (o.room) size = fit(c, s, size, o.room - (o.rose ? size * 1.05 : 0), fam, o.weight ?? 400);
  const w = measure(c, s, size, fam, o.weight ?? 400);
  const total = w + (o.rose ? size * 1.05 : 0);
  const x0 = o.align === "center" ? x - total / 2 : o.align === "right" ? x - total : x;
  c.save();
  if (o.alpha !== undefined) c.globalAlpha *= o.alpha;
  text(c, s, x0, y, {
    size,
    font: fam,
    weight: o.weight ?? 400,
    fill: o.color ?? "#fff",
    align: "left",
  });
  if (o.rose) rose(c, x0 + w + size * 0.05, y, size);
  c.restore();
  return total;
}

/**
 * 后面跟着玫瑰的一句粗体字，最多 room 这么宽（连玫瑰）：长了先缩小，再折行。返回 fitLines 的 { size, rows }，
 * more 是比一行多占了多高。一行一行用 say 写，行距是 ROW * size。
 */
export function roseLines(c, words, size, room) {
  const made = fitLines(c, words, size, [room - size * 1.05, size * 2.25], FONT.ui, 700);
  return { ...made, more: (made.rows.length - 1) * ROW * made.size };
}

/** 空心的小爱心，x, y 是中心 */
export function heartIcon(c, x, y, size, color) {
  const s = size / 30;
  c.save();
  c.translate(x, y);
  c.scale(s, s);
  c.strokeStyle = color;
  c.lineWidth = 2.6;
  c.beginPath();
  c.moveTo(0, 10);
  c.bezierCurveTo(-16, 0, -14, -12, -6, -12);
  c.bezierCurveTo(-2, -12, 0, -8, 0, -6);
  c.bezierCurveTo(0, -8, 2, -12, 6, -12);
  c.bezierCurveTo(14, -12, 16, 0, 0, 10);
  c.stroke();
  c.restore();
}

/** 空心的小气泡，x, y 是中心 */
export function bubbleIcon(c, x, y, size, color) {
  const s = size / 30;
  c.save();
  c.translate(x, y);
  c.scale(s, s);
  c.strokeStyle = color;
  c.lineWidth = 2.6;
  c.beginPath();
  c.ellipse(0, -1, 13, 10, 0, 0.35, Math.PI * 2 - 0.1);
  c.lineTo(-10, 12);
  c.closePath();
  c.stroke();
  c.restore();
}

/** 从来没换过头像的号：一个灰色的人影。x, y 是中心，r 是半径 */
export function grayAvatar(c, x, y, r) {
  c.save();
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fillStyle = "#bfc0c6";
  c.fill();
  c.clip();
  c.fillStyle = "#eeeef1";
  c.beginPath();
  c.arc(x, y - r * 0.16, r * 0.36, 0, Math.PI * 2);
  c.fill();
  c.beginPath();
  c.ellipse(x, y + r * 0.8, r * 0.7, r * 0.52, 0, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

/** 她的头像，切成圆的。x, y 是中心，r 是半径 */
export function herAvatar(c, x, y, r) {
  c.save();
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.clip();
  herPortrait(c, x, y, r * 2.3);
  c.restore();
}

/** 爸爸的头像：一张日落的风景照。x, y 是中心，size 是边长 */
export function dadAvatar(c, x, y, size) {
  c.save();
  rr(c, x - size / 2, y - size / 2, size, size, size * 0.14);
  c.clip();
  const g = c.createLinearGradient(0, y - size / 2, 0, y + size / 2);
  g.addColorStop(0, "#f7b267");
  g.addColorStop(0.55, "#f4845f");
  g.addColorStop(1, "#7d4f8f");
  c.fillStyle = g;
  c.fillRect(x - size / 2, y - size / 2, size, size);
  c.fillStyle = "#ffe08a";
  c.beginPath();
  c.arc(x + size * 0.12, y + size * 0.02, size * 0.16, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#3b2f5c";
  c.beginPath();
  c.moveTo(x - size / 2, y + size * 0.3);
  c.lineTo(x - size * 0.2, y);
  c.lineTo(x + size * 0.02, y + size * 0.22);
  c.lineTo(x + size * 0.28, y + size * 0.02);
  c.lineTo(x + size / 2, y + size * 0.26);
  c.lineTo(x + size / 2, y + size / 2);
  c.lineTo(x - size / 2, y + size / 2);
  c.fill();
  c.restore();
}

/** 提醒人看这里：一圈黄框从长方形上荡开，k 从 0 到 1 荡完。x, y 是左上角 */
export function pulseBox(c, x, y, w, h, k) {
  if (k <= 0 || k >= 1) return;
  c.save();
  for (let i = 0; i < 2; i++) {
    const u = clamp(k * 1.6 - i * 0.45);
    if (u <= 0 || u >= 1) continue;
    c.globalAlpha = 0.9 * (1 - u);
    c.strokeStyle = "#ffd84a";
    c.lineWidth = 6;
    const g = 10 + u * 26;
    rr(c, x - g, y - g, w + g * 2, h + g * 2, 18 + g);
    c.stroke();
  }
  c.restore();
}

/**
 * 一直框着的黄框，告诉人看这里。mark 是一个数时只荡开一圈，和 pulseBox 一样；写成对象时：
 * ring 荡开到哪了，a 是框有多实，gap 是离长方形多远，thump 是跟着心跳往里收一下（都是 0 到 1，gap 除外）。
 */
export function guideBox(c, x, y, w, h, mark) {
  if (typeof mark === "number") return pulseBox(c, x, y, w, h, mark);
  if (mark.ring !== undefined) pulseBox(c, x, y, w, h, mark.ring);
  const a = clamp(mark.a ?? 0);
  if (a <= 0) return;
  const thump = clamp(mark.thump ?? 0);
  const gap = (mark.gap ?? 10) - 4 * thump;
  c.save();
  rr(c, x - gap, y - gap, w + gap * 2, h + gap * 2, 18 + gap);
  if (thump > 0) {
    c.globalAlpha = a * 0.3 * thump;
    c.strokeStyle = "#ffd84a";
    c.lineWidth = 20;
    c.stroke();
  }
  c.globalAlpha = a * (0.85 + 0.15 * thump);
  c.strokeStyle = "#ffd84a";
  c.lineWidth = 6 + 3 * thump;
  c.stroke();
  c.restore();
}

/** 他那张旧贴膜上的裂纹，从右边裂到下边 */
export function crackedGlass(c) {
  c.save();
  c.strokeStyle = "rgba(255,255,255,0.32)";
  c.lineWidth = 1.6;
  const lines = [
    [
      [600, 880],
      [520, 930],
      [470, 1010],
      [430, 1060],
      [380, 1180],
    ],
    [
      [520, 930],
      [560, 1010],
      [600, 1040],
    ],
    [
      [470, 1010],
      [400, 990],
      [330, 1010],
    ],
    [
      [430, 1060],
      [470, 1130],
      [500, 1280],
    ],
  ];
  for (const l of lines) {
    c.beginPath();
    l.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.stroke();
  }
  c.restore();
}

/** 点进下一页：新的一页从右边进来，旧的往左让开一点、变暗。k 从 0 到 1 换完 */
export function slide(c, k, drawOld, drawNew) {
  const u = clamp(k);
  const e = 1 - Math.pow(1 - u, 3);
  if (u < 1) {
    c.save();
    c.translate(-SW * 0.3 * e, 0);
    drawOld(c);
    c.fillStyle = `rgba(0,0,0,${(0.4 * e).toFixed(3)})`;
    c.fillRect(0, 0, SW, SH);
    c.restore();
  }
  if (u > 0) {
    c.save();
    c.translate(SW * (1 - e), 0);
    c.shadowColor = "rgba(0,0,0,0.4)";
    c.shadowBlur = 30;
    c.fillStyle = "#000";
    c.fillRect(0, 0, SW, SH);
    c.shadowColor = "transparent";
    drawNew(c);
    c.restore();
  }
}

/** 键盘上的字母，一行一条 */
const KEY_ROWS = ["QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"];

/** 打字的键盘，从 y 往下铺满屏幕 */
export function keyboard(c, y) {
  c.fillStyle = "#d1d3d9";
  c.fillRect(0, y, SW, SH - y);
  const wide = (SW - 24) / 10,
    high = 84;
  KEY_ROWS.forEach((row, r) => {
    const left = (SW - row.length * wide) / 2,
      top = y + 18 + r * (high + 10);
    Array.from(row).forEach((letter, i) => {
      c.fillStyle = "#fff";
      rr(c, left + i * wide + 4, top, wide - 8, high, 10);
      c.fill();
      text(c, letter, left + i * wide + wide / 2, top + high / 2, {
        size: 30,
        font: FONT.ui,
        fill: "#222",
      });
    });
  });
}

/** 她的头像：笑着的她，方的，粉色底。x, y 是中心，size 是边长 */
export function herPortrait(ctx, x, y, size) {
  ctx.save();
  rr(ctx, x - size / 2, y - size / 2, size, size, size * 0.18);
  ctx.fillStyle = "#ffd9e2";
  ctx.fill();
  ctx.clip();
  drawKid(ctx, x, y + size * 0.12, size / 300, {
    who: "girl",
    body: "bust",
    eyes: "happy",
    mouth: "smile",
  });
  ctx.restore();
}

/** 界面上不能单独拖的东西，直接画 */
export const inPlace = (c, _at, _size, draw) => draw(c);

/**
 * 手机屏幕里能单独拖的东西（actor）。没拖开时画在界面上，拖开以后画在手机外面，不会被屏幕的边切掉：
 *   const loose = outOfScreen();
 *   drawPhone(c, abs, P, (p) => page(p, { avatar: loose.hold(avatar) }));
 *   loose.draw(c);
 */
export function outOfScreen() {
  const out = [];
  return {
    hold: (thing) => (c, at, size, draw) => {
      if (thing.moved()) out.push({ view: c.getTransform(), thing, at, size, draw });
      else thing(c, at, size, draw);
    },
    draw(c) {
      for (const { view, thing, at, size, draw } of out.splice(0)) {
        c.save();
        c.setTransform(view);
        thing(c, at, size, draw);
        c.restore();
      }
    },
  };
}
