// 手机：机身、聊天、视频来电、前置镜头里的他、自拍和修图软件、发送照片的确认框。屏幕里都按 600 × 1280 画。
import {
  backOut,
  blob,
  blurred,
  fit,
  glow,
  inkLine,
  measure,
  oval,
  paint,
  poly,
  rr,
  rrectPts,
  text,
  vgrad,
} from "./draw.js";
import { drawKid } from "./kid.js";
import { FONT, INK } from "./look.js";
import { clamp, smooth } from "./math.js";
import { through } from "./stage.js";
import { birthmark, MARK_AT, newspaper, tape } from "./story.js";

/** 屏幕的宽和高 */
export const SW = 600;

export const SH = 1280;

/** 机身比屏幕每边多出这么多 */
const FRAME = 26;

/** 连边框的宽和高 */
export const PHONE_SIZE = [SW + FRAME * 2, SH + FRAME * 2];

/** 要让屏幕上的 sx, sy 落在画面的 tx, ty，大小是 s 的手机中心放在哪里 */
export const aimPhone = (sx, sy, tx, ty, s) => [tx - (sx - SW / 2) * s, ty - (sy - SH / 2) * s];

/** 两个颜色按 t 混合，颜色写成 [红, 绿, 蓝] */
const mixRGB = (a, b, t) =>
  `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * clamp(t))).join(",")})`;

/** 一台手机，中心在 cx, cy。screen 画屏幕里的东西，左上角是 0, 0。 */
export function drawPhone(ctx, cx, cy, s, rot, screen) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.scale(s, s);
  ctx.translate(-SW / 2, -SH / 2);
  // 侧面的按键，只从边框后面露出一条边
  for (const [x, y, h] of [
    [-38, 250, 64],
    [-38, 350, 110],
    [-38, 476, 110],
    [SW + 24, 380, 170],
  ]) {
    rr(ctx, x, y, 14, h, 6);
    ctx.fillStyle = "#2c2c33";
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = INK;
    ctx.stroke();
  }
  blob(ctx, rrectPts(-FRAME, -FRAME, ...PHONE_SIZE, 92), 900, 1.6);
  paint(ctx, "#121214", INK, 7);
  // 边框的反光：左边是暖的台灯，右边是冷的窗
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
  // 玻璃上斜着的一道淡反光
  const glare = ctx.createLinearGradient(-200, 0, SW + 200, SH);
  glare.addColorStop(0.2, "rgba(255,255,255,0)");
  glare.addColorStop(0.3, "rgba(255,255,255,0.06)");
  glare.addColorStop(0.4, "rgba(255,255,255,0)");
  ctx.fillStyle = glare;
  ctx.fillRect(0, 0, SW, SH);
  ctx.restore();
  // 屏幕上方的挖孔
  ctx.fillStyle = "#000";
  rr(ctx, SW / 2 - 90, 18, 180, 50, 25);
  ctx.fill();
  ctx.restore();
}

/** 从背面看的手机：深色的壳，左上角是镜头。中心在 cx, cy，宽 w 高 h，单位随画它的地方。 */
export function phoneBack(ctx, cx, cy, w, h, rot = 0) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.fillStyle = "#1b1b20";
  rr(ctx, -w / 2, -h / 2, w, h, w * 0.18);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(2.5, w * 0.05);
  ctx.stroke();
  // 屏幕的冷光从上沿漏过来
  ctx.strokeStyle = "rgba(190,215,255,0.55)";
  ctx.lineWidth = Math.max(1.5, w * 0.025);
  ctx.beginPath();
  ctx.moveTo(-w / 2 + w * 0.18, -h / 2 + 1);
  ctx.lineTo(w / 2 - w * 0.18, -h / 2 + 1);
  ctx.stroke();
  // 镜头和闪光灯
  const b = w * 0.42,
    bx = -w / 2 + w * 0.1,
    by = -h / 2 + w * 0.1;
  ctx.fillStyle = "#2e2e36";
  rr(ctx, bx, by, b, b, b * 0.28);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(1.5, w * 0.03);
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
  ctx.fillStyle = "#cfcfc6";
  ctx.beginPath();
  ctx.arc(bx + b * 0.74, by + b * 0.3, b * 0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** 手指按在屏幕上的圆点。finger 是 { x, y, touch }，touch 0 到 1 是按下去多少，没有手指时是 null */
export function touchDot(ctx, finger) {
  if (!finger || finger.touch < 0.35) return;
  ctx.save();
  ctx.globalAlpha *= Math.min(1, (finger.touch - 0.35) / 0.5);
  // 外面一圈淡淡的黑，按在亮的按钮上也看得清
  ctx.strokeStyle = "rgba(0,0,0,0.22)";
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(finger.x, finger.y, 44, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "rgba(255,255,255,0.45)";
  ctx.beginPath();
  ctx.arc(finger.x, finger.y, 40, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.85)";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.restore();
}

/** 手指点下去漾开的一圈，k 从 0 到 1 */
export function tapRing(p, x, y, k) {
  if (k <= 0 || k >= 1) return;
  p.save();
  p.globalAlpha *= 1 - k;
  p.strokeStyle = "#fff";
  p.lineWidth = 5;
  p.beginPath();
  p.arc(x, y, 34 + 70 * k, 0, Math.PI * 2);
  p.stroke();
  p.restore();
}

/** 界面上的一行字，比 room 宽就缩小 */
function label(ctx, words, x, y, room, style) {
  const size = fit(ctx, words, style.size, room, FONT.ui, style.weight);
  text(ctx, words, x, y, { ...style, font: FONT.ui, size });
}

/** 屏幕最上面一条：时间、信号、无线网、电量 */
function statusBar(ctx, time) {
  const color = "#fff";
  label(ctx, time, 96, 46, 150, { size: 30, weight: 700, fill: color });
  const rx = SW - 70;
  ctx.save();
  // 电量
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2.5;
  rr(ctx, rx - 26, 35, 44, 22, 6);
  ctx.stroke();
  rr(ctx, rx - 22, 39, 36 * 0.42, 14, 3);
  ctx.fill();
  rr(ctx, rx + 20, 42, 4, 8, 2);
  ctx.fill();
  // 无线网
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  for (let i = 1; i <= 3; i++) {
    ctx.beginPath();
    ctx.arc(rx - 66, 52, i * 7, -Math.PI * 0.75, -Math.PI * 0.25);
    ctx.stroke();
  }
  // 信号
  for (let i = 0; i < 4; i++) {
    rr(ctx, rx - 128 + i * 9, 48 - i * 5, 6, 8 + i * 5, 2);
    ctx.fill();
  }
  ctx.restore();
}

/** 左上角的返回箭头 */
function chevron(ctx, x, y, col) {
  ctx.save();
  ctx.strokeStyle = col;
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(x + 10, y - 18);
  ctx.lineTo(x - 6, y);
  ctx.lineTo(x + 10, y + 18);
  ctx.stroke();
  ctx.restore();
}

/** 右上角的三个点 */
function moreDots(ctx, x, y, col) {
  ctx.fillStyle = col;
  for (const d of [-15, 0, 15]) {
    ctx.beginPath();
    ctx.arc(x + d, y, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** 摄像机图标，中心在 x, y；fill 是涂实 */
function videoIcon(ctx, x, y, s, col, fill = false) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.strokeStyle = col;
  ctx.fillStyle = col;
  ctx.lineWidth = 3.6;
  ctx.lineJoin = "round";
  rr(ctx, -22, -13, 30, 26, 6);
  if (fill) ctx.fill();
  else ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(10, -5);
  ctx.lineTo(22, -12);
  ctx.lineTo(22, 12);
  ctx.lineTo(10, 5);
  ctx.closePath();
  if (fill) ctx.fill();
  else ctx.stroke();
  ctx.restore();
}

/** 挂断的听筒图标，中心在 x, y */
function handsetIcon(ctx, x, y, s, col) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.strokeStyle = col;
  ctx.lineCap = "round";
  ctx.lineWidth = 11;
  ctx.beginPath();
  ctx.moveTo(-20, 6);
  ctx.quadraticCurveTo(0, -12, 20, 6);
  ctx.stroke();
  ctx.lineWidth = 15;
  for (const sd of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(sd * 21, 6);
    ctx.lineTo(sd * 20, 9);
    ctx.stroke();
  }
  ctx.restore();
}

/** 一颗描了边的心，中心在 x, y */
function heartShape(ctx, x, y, size, color, seed) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  blob(
    ctx,
    [
      [0, 0.42],
      [-0.34, 0.12],
      [-0.5, -0.12],
      [-0.4, -0.38],
      [-0.16, -0.44],
      [0, -0.26],
      [0.16, -0.44],
      [0.4, -0.38],
      [0.5, -0.12],
      [0.34, 0.12],
    ],
    seed,
    0.02,
  );
  paint(ctx, color, INK, 0.12);
  ctx.restore();
}

/** 白猫的脸，眯着眼笑；头的中心在 0, 0，左右各宽 40 */
function whiteCat(ctx, seed) {
  for (const sd of [-1, 1]) {
    poly(
      ctx,
      [
        [sd * 30, -8],
        [sd * 25, -40],
        [sd * 6, -24],
      ],
      seed + sd,
      0.4,
    );
    paint(ctx, "#fffdf8", INK, 2.8);
    poly(
      ctx,
      [
        [sd * 25, -14],
        [sd * 23, -32],
        [sd * 12, -22],
      ],
      seed + 2 + sd,
      0.3,
    );
    paint(ctx, "#ffb3c6", null);
  }
  oval(ctx, 0, 4, 33, 28, seed + 4, 0.6);
  paint(ctx, "#fffdf8", INK, 2.8);
  inkLine(
    ctx,
    [
      [-17, 2],
      [-12, -3],
      [-7, 2],
    ],
    seed + 5,
    2.6,
    INK,
    0.3,
  );
  inkLine(
    ctx,
    [
      [7, 2],
      [12, -3],
      [17, 2],
    ],
    seed + 6,
    2.6,
    INK,
    0.3,
  );
  poly(
    ctx,
    [
      [-3.5, 8],
      [3.5, 8],
      [0, 12],
    ],
    seed + 7,
    0.2,
  );
  paint(ctx, "#ff8fab", null);
  inkLine(
    ctx,
    [
      [-5, 15],
      [-2.5, 17.5],
      [0, 15],
      [2.5, 17.5],
      [5, 15],
    ],
    seed + 8,
    1.8,
    INK,
    0.2,
  );
  for (const sd of [-1, 1]) {
    oval(ctx, sd * 20, 12, 5.5, 3.2, seed + 9 + sd, 0.2);
    paint(ctx, "rgba(255,130,160,0.55)", null);
    inkLine(
      ctx,
      [
        [sd * 24, 9],
        [sd * 38, 6],
      ],
      seed + 11 + sd,
      1.4,
      INK,
      0.2,
    );
    inkLine(
      ctx,
      [
        [sd * 24, 14],
        [sd * 38, 16],
      ],
      seed + 13 + sd,
      1.4,
      INK,
      0.2,
    );
  }
}

/** 他的黑猫，只有背影：看不到脸，月光照着轮廓 */
function blackCatBack(ctx, seed) {
  inkLine(
    ctx,
    [
      [28, 62],
      [44, 46],
      [40, 28],
    ],
    seed,
    8,
    INK,
    0.3,
  );
  inkLine(
    ctx,
    [
      [28, 62],
      [44, 46],
      [40, 28],
    ],
    seed,
    4.5,
    "#141418",
    0.3,
  );
  oval(ctx, 2, 66, 40, 30, seed + 1, 0.5);
  paint(ctx, "#141418", INK, 2.8);
  for (const sd of [-1, 1]) {
    poly(
      ctx,
      [
        [sd * 26, 4],
        [sd * 22, -28],
        [sd * 6, -12],
      ],
      seed + 2 + sd,
      0.4,
    );
    paint(ctx, "#141418", INK, 2.8);
  }
  oval(ctx, 0, 14, 29, 25, seed + 5, 0.6);
  paint(ctx, "#141418", INK, 2.8);
  ctx.save();
  ctx.strokeStyle = "rgba(150,172,236,0.8)";
  ctx.lineWidth = 2.4;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.arc(0, 14, 24.5, -1.25, 0.15);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(2, 66, 35.5, -1.15, -0.35);
  ctx.stroke();
  ctx.restore();
}

/** 聊天头像，中心在 x, y：white 是她，black 是他 */
function catAvatar(ctx, x, y, who, size = 68) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 100, size / 100);
  rr(ctx, -50, -50, 100, 100, 18);
  if (who === "white") {
    ctx.fillStyle = "#ffd6e0";
    ctx.fill();
    ctx.save();
    ctx.clip();
    oval(ctx, 0, 64, 40, 26, 2701, 0.5);
    paint(ctx, "#fffdf8", INK, 2.8);
    ctx.translate(0, 6);
    whiteCat(ctx, 2710);
    ctx.restore();
  } else {
    const g = ctx.createLinearGradient(0, -50, 0, 50);
    g.addColorStop(0, "#2b3a6b");
    g.addColorStop(1, "#141b35");
    ctx.fillStyle = g;
    ctx.fill();
    ctx.save();
    ctx.clip();
    // 月牙和几颗星
    ctx.fillStyle = "#fff4d0";
    ctx.beginPath();
    ctx.arc(27, -27, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(32, -31, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(255,244,208,0.8)";
    for (const [sx, sy] of [
      [-30, -32],
      [-10, -40],
      [6, -22],
    ]) {
      ctx.beginPath();
      ctx.arc(sx, sy, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    blackCatBack(ctx, 2720);
    ctx.restore();
  }
  ctx.restore();
}

/** 白猫的脸画在 x, y，s 是 1 时宽 80。她的头像、挂件、贴纸都是这一张脸 */
export function whiteCatFace(ctx, x, y, s, seed = 2710) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  whiteCat(ctx, seed);
  ctx.restore();
}

/** 她发的贴纸：白猫招手，旁边一颗心 */
function whiteCatSticker(ctx, x, y) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(2, 2);
  oval(ctx, 0, 40, 30, 20, 2741, 0.5);
  paint(ctx, "#fffdf8", INK, 2.6);
  whiteCat(ctx, 2750);
  oval(ctx, 31, 24, 8, 7, 2742, 0.4);
  paint(ctx, "#fffdf8", INK, 2.4);
  heartShape(ctx, 36, -32, 18, "#ff6f91", 2760);
  ctx.restore();
}

/** 气泡里的字有多大、一行多高、一行最宽多少 */
const FONT_SIZE = 37;

const LINE = 50;

const LINE_MAX = 360;

/** 气泡里的字上下一共留多少、两条消息隔多远 */
const PAD = 36;

const GAP = 34;

/** 气泡离屏幕边上多远：中间隔着头像 */
const EDGE = 106;

/** 聊天里照片的宽和高 */
const PHOTO_W = 230;

const PHOTO_H = 330;

const TITLE_H = 160;

const INPUT_H = 128;

const KEYBOARD_H = 420;

/** 聊天的深色配色 */
const CHAT = {
  bg: "#111111",
  bar: "#1b1b1b",
  title: "#e8e8e8",
  mine: "#3eb575", // 他的气泡
  theirs: "#2c2c2c", // 她的气泡
  mineText: "#0b0b0b",
  theirsText: "#dcdcdc",
  time: "#6f6f6f",
  input: "#1e1e1e",
  field: "#2c2c2c",
  keyboard: "#232325",
  key: "#3a3a3c",
  keyDark: "#2c2c2e",
  keyText: "#eeeeee",
  send: "#07c160",
};

/** 不放在一行开头的标点 */
const HANGING = "，。、？！：；…）」";

/** 一条消息折成几行 */
function wrapText(ctx, words) {
  const lines = [];
  for (const row of words.split("\n")) {
    let line = "";
    for (const ch of row) {
      const full = measure(ctx, line + ch, FONT_SIZE, FONT.ui) > LINE_MAX;
      if (line && full && !HANGING.includes(ch)) {
        lines.push(line);
        line = ch;
      } else line += ch;
    }
    lines.push(line);
  }
  return lines;
}

/** 一条记录占多高，连着和下一条的间隔 */
function itemHeight(ctx, item) {
  if (item.kind === "time") return 70;
  if (item.kind === "sticker") return 200;
  if (item.kind === "call") return LINE + PAD + GAP;
  if (item.kind === "photo") return PHOTO_H + GAP;
  return wrapText(ctx, item.text).length * LINE + PAD + GAP;
}

/** 气泡，尖角朝着头像：他的在右边，她的在左边。里面的字宽 wide，返回字从哪里写起 */
function bubble(ctx, y, wide, h, mine) {
  const w = wide + 44;
  const x = mine ? SW - EDGE - w : EDGE;
  ctx.fillStyle = mine ? CHAT.mine : CHAT.theirs;
  rr(ctx, x, y, w, h, 12);
  ctx.fill();
  const side = mine ? x + w : x;
  ctx.beginPath();
  ctx.moveTo(side, y + 22);
  ctx.lineTo(side + (mine ? 12 : -12), y + 30);
  ctx.lineTo(side, y + 38);
  ctx.fill();
  return x + 22;
}

/** 一条记录的内容，头像旁边的那部分，上沿在 y */
function drawItem(ctx, item, y) {
  const mine = !!item.mine;
  const style = {
    size: FONT_SIZE,
    font: FONT.ui,
    fill: mine ? CHAT.mineText : CHAT.theirsText,
    align: "left",
  };
  if (item.kind === "text") {
    const lines = wrapText(ctx, item.text);
    const wide = Math.max(...lines.map((line) => measure(ctx, line, FONT_SIZE, FONT.ui)));
    const x = bubble(ctx, y, wide, lines.length * LINE + PAD, mine);
    lines.forEach((line, i) => text(ctx, line, x, y + 38 + i * LINE, style));
  } else if (item.kind === "call") {
    const icon = 58;
    const size = fit(ctx, item.text, FONT_SIZE, LINE_MAX - icon, FONT.ui);
    const wide = icon + measure(ctx, item.text, size, FONT.ui);
    const x = bubble(ctx, y, wide, LINE + PAD, mine);
    videoIcon(ctx, x + 23, y + 43, 0.92, style.fill);
    text(ctx, item.text, x + icon, y + 38, { ...style, size });
  } else if (item.kind === "sticker") {
    whiteCatSticker(ctx, 210, y + 100);
  } else {
    const x = mine ? SW - EDGE - PHOTO_W : EDGE;
    ctx.save();
    rr(ctx, x, y, PHOTO_W, PHOTO_H, 12);
    ctx.clip();
    ctx.translate(x, y);
    item.draw(ctx, PHOTO_W, PHOTO_H);
    ctx.restore();
    ctx.strokeStyle = "rgba(255,255,255,0.14)";
    ctx.lineWidth = 2;
    rr(ctx, x, y, PHOTO_W, PHOTO_H, 12);
    ctx.stroke();
  }
}

/** 键盘，上沿在 top */
function keyboard(ctx, top) {
  ctx.fillStyle = CHAT.keyboard;
  ctx.fillRect(0, top, SW, KEYBOARD_H);
  ["qwertyuiop", "asdfghjkl", "zxcvbnm"].forEach((row, r) => {
    const n = row.length,
      kw = 52,
      gap = 6;
    const x0 = (SW - (n * kw + (n - 1) * gap)) / 2;
    for (let i = 0; i < n; i++) {
      ctx.fillStyle = CHAT.key;
      rr(ctx, x0 + i * (kw + gap), top + 20 + r * 92, kw, 76, 8);
      ctx.fill();
      text(ctx, row[i], x0 + i * (kw + gap) + kw / 2, top + 54 + r * 92, {
        size: 32,
        font: FONT.en,
        fill: CHAT.keyText,
      });
    }
  });
  // 两边的功能键、空格、发送
  for (const [x, y, w, color] of [
    [14, 204, 70, CHAT.keyDark],
    [SW - 84, 204, 70, CHAT.keyDark],
    [140, 296, 320, CHAT.key],
    [SW - 128, 296, 114, CHAT.send],
    [14, 296, 114, CHAT.keyDark],
  ]) {
    ctx.fillStyle = color;
    rr(ctx, x, top + y, w, 76, 8);
    ctx.fill();
  }
}

/** 输入框那一条，左边是语音，右边是加号，上沿在 top */
function inputBar(ctx, top) {
  ctx.fillStyle = CHAT.input;
  ctx.fillRect(0, top, SW, INPUT_H + KEYBOARD_H);
  ctx.fillStyle = CHAT.field;
  rr(ctx, 84, top + 22, SW - 168, INPUT_H - 44, 10);
  ctx.fill();
  const y = top + INPUT_H / 2;
  ctx.save();
  ctx.strokeStyle = CHAT.title;
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.arc(44, y, 22, 0, Math.PI * 2);
  ctx.stroke();
  for (let r = 1; r <= 2; r++) {
    ctx.beginPath();
    ctx.arc(36, y, r * 7, -0.75, 0.75);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(SW - 46, y, 22, 0, Math.PI * 2);
  ctx.moveTo(SW - 58, y);
  ctx.lineTo(SW - 34, y);
  ctx.moveTo(SW - 46, y - 12);
  ctx.lineTo(SW - 46, y + 12);
  ctx.stroke();
  ctx.restore();
}

/**
 * 他和她的聊天。contact 是联系人的名字，time 是手机上的时间，typing 是她正在输入时换上的字，没在输入就是空的。
 * items 从旧到新，每条有 kind：time（text）、text（text）、call（一次没接的视频，text）、sticker、photo（draw）；
 * mine 是他发的，pop 0 到 1 是正在冒出来。
 */
export function chatScreen(ctx, { contact, time, typing, items }) {
  ctx.fillStyle = CHAT.bg;
  ctx.fillRect(0, 0, SW, SH);
  const inputTop = SH - KEYBOARD_H - INPUT_H;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, TITLE_H, SW, inputTop - TITLE_H);
  ctx.clip();
  // 从最新的一条往上排
  let y = inputTop - 24;
  for (const item of items.toReversed()) {
    const pop = clamp(item.pop ?? 1);
    // 新消息给自己腾地方，旧的往上滑
    const h = itemHeight(ctx, item) * smooth(clamp(pop * 1.6));
    y -= h;
    if (pop <= 0 || y > inputTop + 40 || y + h < 120) continue;
    if (item.kind === "time") {
      label(ctx, item.text, SW / 2, y + 36, SW - 80, { size: 22, fill: CHAT.time });
      continue;
    }
    const mine = !!item.mine;
    catAvatar(ctx, mine ? SW - 56 : 56, y + 34, mine ? "black" : "white");
    // 从头像那一角弹出来
    ctx.save();
    const k = 0.6 + 0.4 * backOut(pop);
    const corner = mine ? SW - EDGE : EDGE;
    ctx.translate(corner, y);
    ctx.scale(k, k);
    ctx.translate(-corner, -y);
    ctx.globalAlpha *= clamp(pop * 2);
    drawItem(ctx, item, y);
    ctx.restore();
  }
  ctx.restore();
  ctx.fillStyle = CHAT.bar;
  ctx.fillRect(0, 0, SW, TITLE_H);
  statusBar(ctx, time);
  chevron(ctx, 38, 118, CHAT.title);
  label(ctx, typing || contact, SW / 2, 118, 400, {
    size: 32,
    weight: 700,
    fill: CHAT.title,
  });
  moreDots(ctx, SW - 50, 118, CHAT.title);
  ctx.fillStyle = "#262626";
  ctx.fillRect(0, TITLE_H - 2, SW, 2);
  inputBar(ctx, inputTop);
  keyboard(ctx, SH - KEYBOARD_H);
}

/** 不能拖的他：原样画出来 */
const still = (ctx, at, s, draw) => draw(ctx);

/**
 * 前置镜头拍到的画面：身后是昏暗的客厅，暖的台灯，贴满报纸的圆镜子；他的脸像照镜子一样左右反过来，胎记在左边。
 * x、y 是头的中心，s 是大小，h 是画面多高。bright 0 到 1 是修图软件加的亮，mark 是胎记还剩多少。him 是能拖的他
 * （person），down 是他露出来到多低。
 */
function frontCamera(ctx, pose, { x, y, s, h, bright = 0, mark = 1, him = still, down }) {
  ctx.fillStyle = vgrad(ctx, 0, h, [
    [0, mixRGB([44, 42, 60], [120, 112, 128], bright)],
    [1, mixRGB([22, 21, 32], [70, 64, 78], bright)],
  ]);
  ctx.fillRect(0, 0, SW, h);
  // 身后的台灯
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  glow(ctx, 590, y - 260, 380, `rgba(255,168,92,${(0.34 + 0.1 * bright).toFixed(3)})`);
  glow(ctx, 610, y - 300, 90, "rgba(255,220,170,0.4)");
  ctx.restore();
  // 沙发上方的圆镜子，用报纸贴住了，虚着
  const mirror = (c) => {
    c.beginPath();
    c.arc(130, y - 330, 150, 0, Math.PI * 2);
    c.fillStyle = "#6a5440";
    c.fill();
    c.beginPath();
    c.arc(130, y - 330, 134, 0, Math.PI * 2);
    c.clip();
    newspaper(c, -20, y - 480, 300, 300, 0.06, 2771);
    tape(c, 130, y - 330, 300, 30, 0.7, 2772);
    tape(c, 130, y - 330, 300, 30, -0.7, 2773);
  };
  blurred(ctx, 3, mirror, "mirror in the photo");
  ctx.save();
  ctx.fillStyle = `rgba(14,12,24,${(0.45 - 0.3 * bright).toFixed(3)})`;
  ctx.fillRect(0, 0, SW, h);
  ctx.restore();
  him(
    ctx,
    [x, y],
    s,
    (c) => {
      c.save();
      c.translate(x, 0);
      c.scale(-1, 1);
      c.translate(-x, 0);
      drawKid(c, x, y, s, pose);
      birthmark(c, x, y, s, pose, mark);
      c.restore();
    },
    down,
  );
  // 屏幕的冷光，修得越亮越淡
  ctx.save();
  ctx.globalCompositeOperation = "soft-light";
  ctx.fillStyle = `rgba(120,160,255,${(0.32 - 0.25 * bright).toFixed(3)})`;
  ctx.fillRect(0, 0, SW, h);
  ctx.restore();
  if (bright > 0) {
    him(ctx, [x, y], s, (c) => {
      c.save();
      c.globalCompositeOperation = "screen";
      glow(c, x, y + 40, 420, `rgba(255,236,226,${(0.22 * bright).toFixed(3)})`);
      c.restore();
    });
  }
  const edges = ctx.createRadialGradient(x, y, h * 0.25, x, y, h * 0.75);
  edges.addColorStop(0, "rgba(0,0,0,0)");
  edges.addColorStop(1, `rgba(0,0,0,${(0.45 - 0.25 * bright).toFixed(3)})`);
  ctx.fillStyle = edges;
  ctx.fillRect(0, 0, SW, h);
}

/** 挂断和接听两个按钮的中心 */
export const HANG_UP = [150, 860];

const ANSWER = [450, 860];

/** 按钮的半径 */
const BUTTON_R = 58;

/**
 * 视频来电：她的名字和 invite 这行字压在他自己前置镜头的画面上。him 是能拖的他，face 是他的姿势；buttons 是挂断、接听
 * 两个能拖的按钮。ring 0 到 1 循环，是接听按钮漾出去的圈；labels 是两个按钮下面的字（hangUp、answer）有多显，
 * 镜头推近他的脸时收起来。
 */
export function callScreen(ctx, him, face, buttons, words) {
  const { contact, time, invite, hangUp, answer, ring, labels } = words;
  frontCamera(ctx, him.mood(face), { x: 300, y: 610, s: 1.7, h: SH, him, down: 380 });
  // 上下压暗，字和按钮才看得清
  let shade = ctx.createLinearGradient(0, 0, 0, 400);
  shade.addColorStop(0, "rgba(0,0,0,0.66)");
  shade.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, SW, 400);
  shade = ctx.createLinearGradient(0, 700, 0, SH);
  shade.addColorStop(0, "rgba(0,0,0,0)");
  shade.addColorStop(1, "rgba(0,0,0,0.75)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 700, SW, SH - 700);
  statusBar(ctx, time);
  catAvatar(ctx, 104, 250, "white", 116);
  const beside = { align: "left", shadow: 8 };
  label(ctx, contact, 186, 224, 380, { ...beside, size: 48, weight: 700, fill: "#fff" });
  label(ctx, invite, 186, 282, 380, { ...beside, size: 27, fill: "rgba(255,255,255,0.9)" });
  /** 一个按钮：颜色、画图标的函数、下面的字；前面先画 rings */
  const button = (put, [x, y], color, icon, name, rings) => {
    const r = BUTTON_R + 4;
    put(ctx, [x, y], [-r, -r, r, r + 43 * labels], (c) => {
      rings?.(c);
      c.fillStyle = color;
      c.beginPath();
      c.arc(x, y, BUTTON_R, 0, Math.PI * 2);
      c.fill();
      icon(c);
      const under = { size: 26, fill: "#fff", shadow: 6, alpha: labels };
      if (labels > 0.01) label(c, name, x, y + 86, 280, under);
    });
  };
  button(
    buttons.hangUp,
    HANG_UP,
    "#fa5151",
    (c) => handsetIcon(c, HANG_UP[0], HANG_UP[1] + 2, 1.15, "#fff"),
    hangUp,
  );
  button(
    buttons.answer,
    ANSWER,
    "#07c160",
    (c) => videoIcon(c, ANSWER[0] - 2, ANSWER[1], 1.25, "#fff", true),
    answer,
    (c) => {
      for (let i = 0; i < 2; i++) {
        const k = (ring + i * 0.5) % 1;
        c.strokeStyle = `rgba(7,193,96,${(0.65 * (1 - k)).toFixed(3)})`;
        c.lineWidth = 6;
        c.beginPath();
        c.arc(ANSWER[0], ANSWER[1], 60 + 50 * k, 0, Math.PI * 2);
        c.stroke();
      }
    },
  );
}

/** 自拍里他的样子：看着镜头，试着笑一下 */
export const SELFIE_POSE = {
  body: "bust",
  eyes: "open",
  look: [0, 0.02],
  brows: "flat",
  mouth: "smile",
  tilt: 0.04,
  arms: "down",
  shapeL: "hidden",
  shapeR: "hidden",
};

/** 自拍里他露出来到头的中心下面多远，手柄的框按它算 */
export const SELFIE_DOWN = 200;

/** 自拍按 600 × 860 画，他的头在这里 */
const SELFIE_FACE = { x: 300, y: 450, s: 1.55 };

/** 自拍里胎记的中心，左右反过来了，所以在左边 */
export const SELFIE_MARK = [
  SELFIE_FACE.x - MARK_AT[0] * SELFIE_FACE.s,
  SELFIE_FACE.y + MARK_AT[1] * SELFIE_FACE.s,
];

/**
 * 他的自拍，画成 w × h，左上角在 0, 0。mark 是胎记还剩多少，1 是原来的样子，0 是抹掉了；bright 是修图软件加的亮；
 * him 是能拖的他（person）。
 */
export function selfie(ctx, w, h, mark, bright = 0.6, pose = SELFIE_POSE, him = still) {
  ctx.save();
  ctx.scale(w / 600, h / 860);
  ctx.beginPath();
  ctx.rect(0, 0, 600, 860);
  ctx.clip();
  through(ctx, [0, 0, 600, 860], () =>
    frontCamera(ctx, pose, { ...SELFIE_FACE, h: 860, bright, mark, him, down: SELFIE_DOWN }),
  );
  ctx.restore();
}

/** 照片上方的计数，「瑕疵：1」翻成「瑕疵：0」。put 是能拖的它；zero 0 到 1：数字滚过去，底色变绿，弹一下 */
function flawBadge(ctx, put, x, y, flaw, zero) {
  const roll = smooth(clamp(zero * 1.6));
  const pop = 1 + 0.32 * Math.sin(Math.PI * clamp(zero * 1.25));
  const words = flaw && `${flaw}：`;
  const size = fit(ctx, words, 46, 360, FONT.ui, 700);
  const wide = measure(ctx, words, size, FONT.ui, 700);
  const digit = 34;
  const w = wide + digit + 60;
  put(ctx, [x, y], [w + 4, 84], (c) => {
    c.save();
    c.translate(x, y);
    c.scale(pop, pop);
    c.fillStyle = mixRGB([238, 72, 72], [7, 180, 92], roll);
    rr(c, -w / 2, -40, w, 80, 40);
    c.fill();
    c.strokeStyle = "rgba(255,255,255,0.85)";
    c.lineWidth = 4;
    c.stroke();
    const style = { font: FONT.ui, weight: 700, fill: "#fff" };
    text(c, words, -w / 2 + 30, 2, { ...style, size, align: "left" });
    const dx = -w / 2 + 30 + wide + digit / 2;
    c.beginPath();
    c.rect(dx - digit / 2 - 6, -38, digit + 12, 76);
    c.clip();
    text(c, "1", dx, 2 - 76 * roll, { ...style, size: 54 });
    text(c, "0", dx, 2 + 76 * (1 - roll), { ...style, size: 54 });
    c.restore();
  });
}

/** 胎记上的黄框和标签，标签的底跟着字宽变 */
function flawTag(ctx, flaw) {
  const x = SELFIE_MARK[0] - 88,
    y = SELFIE_MARK[1] - 72;
  const yellow = "#ffd84d";
  ctx.setLineDash([16, 10]);
  ctx.strokeStyle = yellow;
  ctx.lineWidth = 5;
  rr(ctx, x, y, 176, 144, 18);
  ctx.stroke();
  ctx.setLineDash([]);
  if (!flaw) return;
  const size = fit(ctx, flaw, 30, 440, FONT.ui, 700);
  const wide = measure(ctx, flaw, size, FONT.ui, 700) + 30;
  ctx.fillStyle = yellow;
  rr(ctx, x, y - 50, wide, 44, 8);
  ctx.fill();
  text(ctx, flaw, x + wide / 2, y - 27, { size, font: FONT.ui, weight: 700, fill: "#1a1a1a" });
}

/** 抹掉以后，胎记那里闪几下的四角星，t 是抹掉了几秒 */
function sparkles(ctx, t) {
  for (let i = 0; i < 3; i++) {
    const k = clamp((t - i * 0.08) / 0.55);
    if (k <= 0 || k >= 1) continue;
    const x = SELFIE_MARK[0] + [-34, 36, 4][i],
      y = SELFIE_MARK[1] + [-30, 4, 44][i];
    const r = (16 + i * 7) * Math.sin(Math.PI * k);
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = "rgba(255,255,255,0.95)";
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.quadraticCurveTo(0, 0, r, 0);
    ctx.quadraticCurveTo(0, 0, 0, r);
    ctx.quadraticCurveTo(0, 0, -r, 0);
    ctx.quadraticCurveTo(0, 0, 0, -r);
    ctx.fill();
    ctx.restore();
  }
}

/** 祛斑的滑杆，从 x0 拖到 x1 */
export const SLIDER = { x0: 70, x1: 460, y: 950 };

/** 选中的工具、滑过的一段、「完成」都是这个粉色 */
const PINK = "#ff6f9c";

const GREY = "#8e8e96";

/** 照片在修图软件里往下挪这么多，下面到工具栏为止 */
const PHOTO_TOP = 55;

const TOOLS_TOP = 820;

/**
 * 修图软件：他的自拍，胎记被框出来，标着 flaw 这几个字。tools 是下面一排工具的名字，第三个是选中的祛斑；cancel、done
 * 是最下面两个按钮。him 是能拖的他，badge 是能拖的计数。slider 0 到 1 是滑杆拖了多少，胎记跟着变淡；
 * zero 0 到 1 是计数翻到 0；finger 是手指；cleared 是抹掉了几秒。
 */
export function beautyScreen(ctx, him, app) {
  const { flaw, badge, tools, cancel, done, slider, zero, finger, cleared } = app;
  ctx.fillStyle = "#0e0e10";
  ctx.fillRect(0, 0, SW, SH);
  /** 跟着照片里的他画，坐标是照片的 */
  const onHim = (draw) => {
    ctx.save();
    ctx.translate(0, PHOTO_TOP);
    him(ctx, [SELFIE_FACE.x, SELFIE_FACE.y], SELFIE_FACE.s, draw);
    ctx.restore();
  };
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, SW, TOOLS_TOP);
  ctx.clip();
  ctx.save();
  ctx.translate(0, PHOTO_TOP);
  selfie(ctx, 600, 860, 1 - slider, 0.55 + 0.45 * slider, him.mood(SELFIE_POSE), him);
  ctx.restore();
  const tagged = 1 - smooth(clamp((slider - 0.55) / 0.35));
  if (tagged > 0.01)
    onHim((c) => {
      c.save();
      c.globalAlpha *= tagged;
      flawTag(c, flaw);
      c.restore();
    });
  ctx.restore();
  const shade = ctx.createLinearGradient(0, 0, 0, 170);
  shade.addColorStop(0, "rgba(0,0,0,0.45)");
  shade.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, SW, 170);
  flawBadge(ctx, badge, 300, 236, flaw, zero);
  // 工具栏，选中的是祛斑
  ctx.fillStyle = "#1c1c1f";
  ctx.fillRect(0, TOOLS_TOP, SW, SH - TOOLS_TOP);
  const apart = Math.min(140, 420 / Math.max(1, tools.length - 1));
  tools.forEach((tool, i) => {
    if (!tool) return;
    const x = 90 + i * apart,
      on = i === Math.min(2, tools.length - 1);
    label(ctx, tool, x, 866, apart - 10, {
      size: 30,
      weight: on ? 700 : 400,
      fill: on ? PINK : GREY,
    });
    if (on) {
      ctx.fillStyle = PINK;
      ctx.beginPath();
      ctx.arc(x, 900, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  const { x0, x1, y } = SLIDER;
  ctx.fillStyle = "#3a3a40";
  rr(ctx, x0, y - 5, x1 - x0, 10, 5);
  ctx.fill();
  const knob = x0 + (x1 - x0) * slider;
  if (knob - x0 > 1) {
    ctx.fillStyle = PINK;
    rr(ctx, x0, y - 5, knob - x0, 10, 5);
    ctx.fill();
  }
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(knob, y, 20, 0, Math.PI * 2);
  ctx.fill();
  const amount = String(Math.round(slider * 100));
  label(ctx, amount, 525, y + 1, 90, { size: 32, weight: 700, fill: "#fff" });
  label(ctx, cancel, 90, 1196, 160, { size: 30, fill: GREY });
  label(ctx, done, 510, 1196, 160, { size: 30, weight: 700, fill: PINK });
  touchDot(ctx, finger);
  if (cleared >= 0) onHim((c) => sparkles(c, cleared));
}

/** 「发送」按钮的中心 */
export const SEND_AT = [420, 866];

/** 盖在聊天上的确认框：发给谁、照片、取消和发送。k 0 到 1 是打开多少，press 是发送按下去多少，photo 画照片。 */
export function sendDialog(ctx, k, press, { title, contact, cancel, send }, photo) {
  if (k <= 0) return;
  ctx.save();
  ctx.globalAlpha *= clamp(k * 2);
  ctx.fillStyle = "rgba(0,0,0,0.62)";
  ctx.fillRect(0, 0, SW, SH);
  const s = 0.86 + 0.14 * backOut(clamp(k));
  ctx.translate(SW / 2, 600);
  ctx.scale(s, s);
  ctx.translate(-SW / 2, -600);
  ctx.fillStyle = "#2c2c2e";
  rr(ctx, 60, 300, 480, 600, 18);
  ctx.fill();
  const white = "#e8e8e8";
  label(ctx, title, 100, 352, 400, { size: 30, weight: 700, fill: white, align: "left" });
  catAvatar(ctx, 134, 428, "white", 64);
  label(ctx, contact, 186, 428, 314, { size: 32, fill: white, align: "left" });
  ctx.fillStyle = "#3a3a3c";
  ctx.fillRect(100, 476, 400, 2);
  ctx.save();
  rr(ctx, 180, 500, 240, 310, 10);
  ctx.clip();
  ctx.translate(180, 500 - 17);
  photo(ctx, 240, 344);
  ctx.restore();
  ctx.fillStyle = "#3a3a3c";
  ctx.fillRect(60, 832, 480, 2);
  ctx.fillRect(299, 834, 2, 66);
  if (press > 0) {
    ctx.fillStyle = `rgba(255,255,255,${(0.12 * press).toFixed(3)})`;
    ctx.fillRect(301, 834, 239, 66);
  }
  label(ctx, cancel, 180, SEND_AT[1], 200, { size: 32, fill: white });
  label(ctx, send, SEND_AT[0], SEND_AT[1], 200, {
    size: 32,
    weight: 700,
    fill: press > 0.5 ? "#05a150" : "#07c160",
  });
  ctx.restore();
}
