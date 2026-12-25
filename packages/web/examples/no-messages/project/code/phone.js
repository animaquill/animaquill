// 他的手机：机身、锁屏、聊天、控制中心、通知。屏幕里的东西都按 600 × 1280 画，左上角是 0, 0。
import { blob, fit, ik2, lerp2, measure, paint, poly, rr, rrectPts, text } from "./draw.js";
import { drawKid, hand } from "./kid.js";
import { COLOR, FONT, HIM, INK } from "./look.js";
import { clamp } from "./math.js";
import { drawPerson } from "./people.js";
import { carried, through } from "./stage.js";
import { TODAY } from "./story.js";
import { bluetooth, handset, playerKeys } from "./symbols.js";

/** 手机界面上几个镜头都有的字，改这里一起变 */
const WORDS = {
  date: `${TODAY.month}月${TODAY.day}日 星期${TODAY.weekday}`, // 锁屏上，时间上面的日期
  send: "发送", // 聊天输入框右边的按钮
  now: "现在", // 通知右上角，什么时候收到的
  song: "生日歌", // 控制中心的播放器里，歌的名字
  playing: "正在播放", // 控制中心的播放器里，歌名下面
};

/** 屏幕的宽 */
export const SW = 600;

/** 屏幕的高 */
export const SH = 1280;

/** 边框比屏幕每边多出这么多 */
const FRAME = 26;

/** 键盘弹出来有多高 */
const KEYBOARD_H = 420;

/** 键盘上的三排字母 */
const KEYS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];

/** 一台大小是 s 的手机，连边框的宽和高 */
export const phoneSize = (s) => [(SW + FRAME * 2) * s, (SH + FRAME * 2) * s];

/** 换到屏幕的坐标里画：手机的中心在 (cx, cy)。不裁到屏幕里，所以弹出来的菜单拖出手机也看得见。 */
export function inPhone(ctx, cx, cy, s, rot, draw) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.scale(s, s);
  ctx.translate(-SW / 2, -SH / 2);
  draw(ctx);
  ctx.restore();
}

/** 界面上的一行字，比 room 宽就缩小 */
function label(ctx, words, x, y, room, style) {
  const size = fit(ctx, words, style.size, room, FONT.ui, style.weight);
  text(ctx, words, x, y, { ...style, font: FONT.ui, size });
}

/** 一台正面的手机，中心在 (cx, cy)，大小是 s。screen 画屏幕里的东西，seed 让几台手机的边抖得不一样。 */
export function phone(ctx, cx, cy, s, rot, screen, seed = 900) {
  inPhone(ctx, cx, cy, s, rot, () => phoneBody(ctx, screen, seed));
}

/** 边框、屏幕、屏幕上方的挖孔，在屏幕的坐标里画 */
function phoneBody(ctx, screen, seed) {
  blob(ctx, rrectPts(-FRAME, -FRAME, ...phoneSize(1), 92), seed, 1.6);
  paint(ctx, "#121214", INK, 7);
  // 边框的反光，左边暖、右边冷，在黑的房间里也看得出手机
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
  // 挖孔
  ctx.fillStyle = "#000";
  rr(ctx, SW / 2 - 90, 18, 180, 50, 25);
  ctx.fill();
}

/**
 * 从背面看的手机：深色的壳，左上角是镜头，屏幕的光从上沿漏出来。中心在 (cx, cy)，宽 w 高 h，单位随画它的地方。
 * torch 是手电筒有多亮，0 到 1。放在 drawKid 的 grip 或 holding 里画，手指就在它前面。
 */
export function phoneBack(ctx, cx, cy, w, h, rot = 0, torch = 0) {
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
  if (torch > 0) {
    const g = ctx.createRadialGradient(lx, ly, 0, lx, ly, w * 1.6);
    g.addColorStop(0, `rgba(255,255,250,${(0.95 * torch).toFixed(3)})`);
    g.addColorStop(0.15, `rgba(240,245,255,${(0.5 * torch).toFixed(3)})`);
    g.addColorStop(1, "rgba(220,230,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(lx - w * 1.6, ly - w * 1.6, w * 3.2, w * 3.2);
  }
  ctx.restore();
}

/** 他手里的手机，背对着我们：中心和宽高。0, 0 是他的头，单位和 drawKid 一样 */
export const HELD_PHONE = { at: [0, 300], size: [130, 236] };

/** 手能握住手机的地方，从手机的中心量，x 朝外是正：外侧、里侧、两个下角、顶上 */
const GRIPS = [
  [58, 30],
  [-58, 30],
  [44, 104],
  [-44, 104],
  [0, -128],
];

/** 他的两只胳膊：在画面哪边、肩膀在哪里、线条的种子，和 drawKid 画的一样 */
export const ARMS = [
  { side: -1, shoulder: [-100, 192], seed: 291 },
  { side: 1, shoulder: [100, 192], seed: 301 },
];

/** 他的胳膊够得着这么远 */
const REACH = 270;

/** 袖子里从 a 到 b 的 9 个点 */
const along = (a, b) => Array.from({ length: 9 }, (_, i) => lerp2(a, b, i / 8));

/** 这一点在不在他的脸上 */
const onFace = ([x, y]) => (x / 118) ** 2 + ((y - 10) / 118) ** 2 < 1;

/**
 * 一只胳膊（ARMS 里的）伸到 wrist 时的样子，肘往 bend 弯。够不着、肘抬得太高，或者袖子被脸挡住、被手里的东西
 * 挡住（behind 说一点在不在它后面），看着就断了，返回 undefined。
 */
export function armTo({ side, shoulder }, wrist, bend, behind = () => false) {
  if (Math.hypot(wrist[0] - shoulder[0], wrist[1] - shoulder[1]) > REACH) return undefined;
  const [elbow, end] = ik2(shoulder, wrist, 142, 134, bend);
  if (elbow[1] < shoulder[1] - 40) return undefined;
  // 袖口贴着手，被手机压住一点没关系
  const sleeve = [...along(shoulder, elbow), ...along(elbow, end).slice(0, 7)];
  if (sleeve.some((point) => behind(point) || onFace(point))) return undefined;
  const angle = Math.atan2(end[1] - elbow[1], end[0] - elbow[0]);
  return { side, wrist, bend, elbow, end, angle };
}

/** 手机挪开以后，哪只手握着它、握在哪里：先试两只手，再试远的那只、近的那只；都不行就是空的。没有 end 的手在手机背后，看不见 */
function armsHolding(c, thing) {
  const { at, size } = HELD_PHONE;
  const place = (x, y) => carried(c, thing, at, [at[0] + x, at[1] + y]);
  const middle = place(0, 0);
  const scale = thing.value("scale"),
    turn = (thing.value("rotation") * Math.PI) / 180;
  const behindPhone = ([x, y]) => {
    const dx = x - middle[0],
      dy = y - middle[1];
    const u = dx * Math.cos(turn) + dy * Math.sin(turn),
      v = dy * Math.cos(turn) - dx * Math.sin(turn);
    return Math.abs(u) < (size[0] / 2) * scale - 12 && Math.abs(v) < (size[1] / 2) * scale - 12;
  };
  const tries = (arm, grips) => {
    for (const [x, y] of grips)
      for (const bend of [arm.side, -arm.side]) {
        const found = armTo(arm, place(x * arm.side, y), bend, behindPhone);
        if (found) return found;
      }
    return undefined;
  };
  for (const grip of [GRIPS[0], GRIPS[2]]) {
    const both = ARMS.map((arm) => tries(arm, [grip]));
    // 两个肘不能在胸前交叉
    if (both.every((arm) => arm && arm.elbow[0] * arm.side > 40)) return both;
  }
  const farFirst = middle[0] > 0 ? ARMS : ARMS.toReversed();
  for (const arm of farFirst) {
    const one = tries(arm, GRIPS);
    if (!one) continue;
    const { side } = ARMS.find((other) => other !== arm);
    // 垂着的胳膊整截在手机后面，只露一只手就像浮着的：那只手托在手机背后
    const covered = [330, 390].every((y) => behindPhone([side * 130, y]));
    return covered ? [one, { side, wrist: place(0, 30), bend: side }] : [one];
  }
  return [];
}

/**
 * 他双手捧着手机。头在 (x, y)，s 是大小，pose 和 drawKid 的一样，thing 是手机（actor），torch 是手电筒有多亮。
 * 手机挪到哪里，手就跟到哪里：两只手不顺就一只手拿，另一只垂下来；够不着就都放下。
 */
export function drawKidWithPhone(ctx, x, y, s, pose, thing, torch = 0) {
  const { at, size } = HELD_PHONE;
  const held = (c) => thing(c, at, size, (k) => phoneBack(k, ...at, ...size, 0, torch));
  if (!thing.moved()) {
    drawKid(ctx, x, y, s, { ...pose, arms: "phone", grip: held });
    return;
  }
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  const holding = armsHolding(ctx, thing);
  ctx.restore();
  const arms = { arms: "down" };
  for (const { side, wrist, bend } of holding) {
    const key = side < 0 ? "L" : "R";
    Object.assign(arms, { [`hand${key}`]: wrist, [`bend${key}`]: bend, [`shape${key}`]: "hidden" });
  }
  // 垂下来的手比上衣长，腿也要画
  if (holding.length < 2) arms.body = "full";
  drawKid(ctx, x, y, s, { ...pose, ...arms });
  // 手机在他前面，握着它的手又在手机前面
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  held(ctx);
  for (const { side, end, angle } of holding)
    if (end) hand(ctx, end, angle, "hold", side < 0, ARMS[side < 0 ? 0 : 1].seed);
  ctx.restore();
}

/** 手机侧面的按键，画在 phone 之前、位置一样，只从边框后面露出一条边。press 是电源键按下去多少，0 到 1。 */
export function phoneButtons(ctx, cx, cy, s, rot, press = 0) {
  inPhone(ctx, cx, cy, s, rot, () => sideKeys(ctx, press));
}

/** 右边一个电源键，左边两个音量键，在屏幕的坐标里画 */
function sideKeys(ctx, press) {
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
}

/** 玻璃上斜着的一道淡反光，画在屏幕里。shift 是手晃了多少，反光跟着滑；a 是深浅。 */
export function glassGlare(ctx, shift, a = 1) {
  const g = ctx.createLinearGradient(-200 + shift * 6, 0, SW + 200 + shift * 6, SH);
  g.addColorStop(0.2, "rgba(255,255,255,0)");
  g.addColorStop(0.3, `rgba(255,255,255,${(0.06 * a).toFixed(3)})`);
  g.addColorStop(0.4, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, SW, SH);
}

/** 飞行模式的小飞机，中心在 (x, y)，size 是宽 */
export function airplaneIcon(ctx, x, y, size, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0.5, 0);
  ctx.quadraticCurveTo(0.5, -0.06, 0.38, -0.06);
  ctx.lineTo(0.12, -0.06);
  ctx.lineTo(-0.12, -0.5);
  ctx.lineTo(-0.24, -0.5);
  ctx.lineTo(-0.1, -0.06);
  ctx.lineTo(-0.34, -0.06);
  ctx.lineTo(-0.44, -0.22);
  ctx.lineTo(-0.52, -0.22);
  ctx.lineTo(-0.46, 0);
  ctx.lineTo(-0.52, 0.22);
  ctx.lineTo(-0.44, 0.22);
  ctx.lineTo(-0.34, 0.06);
  ctx.lineTo(-0.1, 0.06);
  ctx.lineTo(-0.24, 0.5);
  ctx.lineTo(-0.12, 0.5);
  ctx.lineTo(0.12, 0.06);
  ctx.lineTo(0.38, 0.06);
  ctx.quadraticCurveTo(0.5, 0.06, 0.5, 0);
  ctx.fill();
  ctx.restore();
}

/** 四格信号，(x, y) 是左下角 */
function signalIcon(ctx, x, y, color) {
  ctx.fillStyle = color;
  for (let i = 0; i < 4; i++) {
    rr(ctx, x + i * 9, y - 6 - i * 5, 6, 8 + i * 5, 2);
    ctx.fill();
  }
}

/** 无线网的三道弧，中心在 (x, y) */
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

/** 电池，level 是还剩几成，不到两成变红 */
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

/**
 * 屏幕最上面一条。st 里 time 是时间；airplane 是飞行模式开没开，开着画小飞机，关着画信号和无线网；battery 是电量，
 * 0 到 1；dark 是字用深色，底色亮的时候用。
 */
export function statusBar(ctx, st) {
  const col = st.dark ? "#111" : "#fff";
  ctx.save();
  label(ctx, st.time, 96, 46, 156, { size: 30, weight: 700, fill: col });
  const rx = SW - 70;
  battery(ctx, rx - 26, 46, st.battery ?? 0.34, col);
  ctx.restore();
  ctx.save();
  if (st.airplane) airplaneIcon(ctx, rx - 70, 46, 40, col);
  else {
    wifiIcon(ctx, rx - 66, 46, col);
    signalIcon(ctx, rx - 128, 54, col);
  }
  ctx.restore();
}

/** 他的壁纸：傍晚的天从深蓝到地平线上的粉红，有星星和一弯月亮，山坡上一架空着的秋千。 */
export function wallpaper(ctx) {
  const g = ctx.createLinearGradient(0, 0, 0, SH);
  g.addColorStop(0, "#121843");
  g.addColorStop(0.42, "#262a66");
  g.addColorStop(0.68, "#4d3a7a");
  g.addColorStop(0.82, "#9a5f86");
  g.addColorStop(0.9, "#c98a8e");
  g.addColorStop(1, "#c98a8e");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, SW, SH);
  // 星星，位置固定；大的几颗带十字的光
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
  // 山坡后面的余光
  const hg = ctx.createRadialGradient(300, 1080, 0, 300, 1080, 460);
  hg.addColorStop(0, "rgba(255,190,170,0.35)");
  hg.addColorStop(1, "rgba(255,190,170,0)");
  ctx.fillStyle = hg;
  ctx.fillRect(-160, 620, 920, 920);
  // 山坡，坡顶还照着一点余光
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
  // 秋千，座板有点歪，像是刚有人离开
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

/** 锁屏：壁纸、日期、大大的时间。st 同 statusBar。 */
export function lockScreen(ctx, st) {
  wallpaper(ctx);
  statusBar(ctx, st);
  label(ctx, WORDS.date, SW / 2, 170, SW - 80, {
    size: 34,
    weight: 700,
    fill: "rgba(255,255,255,0.85)",
  });
  label(ctx, st.time, SW / 2, 290, SW - 40, {
    size: 170,
    weight: 700,
    fill: "rgba(255,255,255,0.95)",
  });
  // 底下两个圆按钮：手电筒和相机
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

// ---------------------------------------------------------------- 聊天
/** 聊天里的头像，中心在 (x, y)：me 是他自己，不然画 p 这个同学（drawPerson 的样子） */
function avatar(ctx, x, y, p, me) {
  ctx.save();
  rr(ctx, x - 34, y - 34, 68, 68, 12);
  ctx.fillStyle = me ? "#9ec3dc" : "#d7d2c8";
  ctx.fill();
  ctx.clip();
  if (me) {
    // 只画他的脸和一头乱发
    ctx.fillStyle = HIM.skin;
    ctx.beginPath();
    ctx.arc(x, y + 12, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = HIM.hair;
    ctx.beginPath();
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI + (i / 10) * Math.PI;
      const r = i % 2 ? 36 : 26;
      ctx.lineTo(x + Math.cos(a) * r, y + 4 + Math.sin(a) * r);
    }
    ctx.fill();
  } else if (p) {
    drawPerson(ctx, x, y + 10, 0.3, { ...p, body: "bust" });
  }
  ctx.restore();
}

/** 一句话的气泡有多大：字分成几行、连边的宽和高 */
function bubble(ctx, words) {
  ctx.save();
  ctx.font = `400 30px ${FONT.ui}`;
  const lines = wrap(ctx, words, 330);
  const width = Math.max(...lines.map((line) => ctx.measureText(line).width)) + 44;
  ctx.restore();
  return { lines, width, height: lines.length * 42 + 36 };
}

/** 输入框那一条的上沿，键盘弹出来就跟着抬高 */
const inputTop = (typing) => SH - 120 - (typing ? KEYBOARD_H : 0);

/** 最下面一句是他发的 words 时，气泡的上沿 top 和左边红色感叹号的中心 mark */
export function myLastBubble(ctx, words, typing) {
  const { width, height } = bubble(ctx, words);
  const top = inputTop(typing) - 40 - height;
  return { top, mark: [SW - 106 - width - 34, top + height / 2] };
}

/** 发送失败的红色感叹号，中心在 0, 0，半径 20 */
export function failMark(ctx) {
  ctx.fillStyle = "#f04343";
  ctx.beginPath();
  ctx.arc(0, 0, 20, 0, Math.PI * 2);
  ctx.fill();
  text(ctx, "!", 0, 1, { size: 30, font: FONT.ui, weight: 700, fill: "#fff" });
}

/**
 * 聊天：最上面是群名，中间是消息，最新的在底下，最下面是输入框。o 里：
 *   status     statusBar 的 st
 *   title      群名
 *   messages   一条条消息。别人的写 { from, text, avatar, time }，time 是消息上面的时间，可以不给；他的写
 *              { me: true, text, sending, failed }：sending 是发了几秒还没成，转圈；failed 是感叹号出来多少，0 到 1
 *   input      输入框里的字
 *   caret      这一刻光标亮不亮
 *   keyboard   键盘弹没弹出来
 */
export function chatScreen(ctx, o) {
  ctx.fillStyle = "#ededed";
  ctx.fillRect(0, 0, SW, SH);
  statusBar(ctx, { ...o.status, dark: true });
  ctx.fillStyle = "#ededed";
  ctx.fillRect(0, 80, SW, 80);
  text(ctx, "‹", 40, 120, { size: 60, font: FONT.ui, fill: "#111" });
  label(ctx, o.title, SW / 2, 120, 360, { size: 32, weight: 700, fill: "#111" });
  text(ctx, "···", SW - 50, 116, { size: 40, font: FONT.ui, weight: 700, fill: "#111" });
  ctx.fillStyle = "#d6d6d6";
  ctx.fillRect(0, 160, SW, 2);
  const inputY = inputTop(o.keyboard);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 162, SW, inputY - 162);
  ctx.clip();
  // 从最下面一条往上排，y 是已经排到的地方
  let y = inputY - 40;
  for (const message of o.messages.toReversed()) {
    y -= bubble(ctx, message.text).height;
    chatMessage(ctx, message, y);
    y -= message.from && !message.me ? 70 : 40;
    if (message.time) {
      label(ctx, message.time, SW / 2, y + 10, SW - 80, { size: 22, fill: "#9a9a9a" });
      y -= 48;
    }
  }
  ctx.restore();
  inputBar(ctx, inputY, o);
  if (o.keyboard) keyboard(ctx);
}

/** 一条消息：头像、名字、气泡，还有转圈或感叹号。y 是气泡的上沿 */
function chatMessage(ctx, m, y) {
  const { lines, width, height } = bubble(ctx, m.text);
  avatar(ctx, m.me ? SW - 56 : 56, y + 34, m.avatar, m.me);
  const x = m.me ? SW - 106 - width : 106;
  if (!m.me && m.from)
    label(ctx, m.from, x + 6, y - 14, 380, { size: 22, fill: "#888", align: "left" });
  ctx.fillStyle = m.me ? "#95ec69" : "#fff";
  rr(ctx, x, y, width, height, 12);
  ctx.fill();
  lines.forEach((line, i) =>
    text(ctx, line, x + 22, y + 38 + i * 42, {
      size: 30,
      font: FONT.ui,
      fill: "#111",
      align: "left",
    }),
  );
  ctx.save();
  ctx.translate(x - 34, y + height / 2);
  if (m.sending) {
    ctx.rotate(m.sending * 12);
    ctx.strokeStyle = "#999";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 14, 0, Math.PI * 1.4);
    ctx.stroke();
  } else if (m.failed) {
    const k = clamp(m.failed);
    ctx.scale(0.4 + 0.6 * k, 0.4 + 0.6 * k);
    ctx.globalAlpha = k;
    failMark(ctx);
  }
  ctx.restore();
}

/** 输入框那一条，y 是上沿：有字时右边是发送按钮，没字时是加号 */
function inputBar(ctx, y, { input, caret }) {
  ctx.fillStyle = "#f7f7f7";
  ctx.fillRect(0, y, SW, SH - y);
  ctx.fillStyle = "#fff";
  rr(ctx, 90, y + 22, SW - 200, 72, 10);
  ctx.fill();
  ctx.save();
  ctx.beginPath();
  ctx.rect(90, y + 22, SW - 200, 72);
  ctx.clip();
  const tw = measure(ctx, input, 30, FONT.ui);
  const tx = Math.min(110, SW - 130 - tw);
  text(ctx, input, tx, y + 59, { size: 30, font: FONT.ui, fill: "#111", align: "left" });
  if (caret) {
    ctx.fillStyle = "#07c160";
    ctx.fillRect(tx + tw + 4, y + 38, 3, 42);
  }
  ctx.restore();
  ctx.strokeStyle = "#333";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(48, y + 58, 22, 0, Math.PI * 2);
  ctx.stroke();
  if (input) {
    ctx.fillStyle = "#07c160";
    rr(ctx, SW - 100, y + 30, 84, 58, 10);
    ctx.fill();
    label(ctx, WORDS.send, SW - 58, y + 59, 72, { size: 28, weight: 700, fill: "#fff" });
  } else {
    ctx.beginPath();
    ctx.arc(SW - 50, y + 58, 22, 0, Math.PI * 2);
    ctx.stroke();
    text(ctx, "+", SW - 50, y + 57, { size: 36, font: FONT.ui, fill: "#333" });
  }
}

/** 弹出来的键盘，盖住屏幕最下面 KEYBOARD_H 高 */
function keyboard(ctx) {
  const top = SH - KEYBOARD_H;
  ctx.fillStyle = "#d1d3d9";
  ctx.fillRect(0, top, SW, KEYBOARD_H);
  const width = 52,
    pitch = 58; // 一个键的宽，和到下一个键的距离
  KEYS.forEach((row, r) => {
    const left = (SW - (row.length * pitch - 6)) / 2;
    [...row].forEach((letter, i) => {
      ctx.fillStyle = "#fff";
      rr(ctx, left + i * pitch, top + 20 + r * 92, width, 76, 8);
      ctx.fill();
      text(ctx, letter, left + i * pitch + width / 2, top + 58 + r * 92, {
        size: 28,
        font: FONT.ui,
        fill: "#222",
      });
    });
  });
}

/** 把一段话按 room 这么宽分成几行，用 ctx 现在的字体量；话里的换行照样换 */
function wrap(ctx, words, room) {
  const lines = [];
  for (const paragraph of words.split("\n")) {
    let line = "";
    for (const letter of paragraph) {
      if (line && ctx.measureText(line + letter).width > room) {
        lines.push(line);
        line = letter;
      } else line += letter;
    }
    lines.push(line);
  }
  return lines;
}

// ---------------------------------------------------------------- 控制中心
/**
 * 从右上角拉下来的控制中心。airplaneOn 是飞行模式开没开；press 是手指按下它多少，highlight 是圈住它的红圈画了多少，
 * torch 是手电筒亮不亮，都是 0 到 1。
 */
export function controlCenter(ctx, st, airplaneOn, press, highlight, torch = 0) {
  ctx.fillStyle = "rgba(20,22,32,0.92)";
  ctx.fillRect(0, 0, SW, SH);
  statusBar(ctx, st);
  const x0 = 50,
    y0 = 150,
    cell = 116,
    gap = 20;
  ctx.fillStyle = "rgba(255,255,255,0.12)";
  rr(ctx, x0, y0, cell * 2 + gap * 3, cell * 2 + gap * 3, 44);
  ctx.fill();
  // 左上角四个圆按钮：关掉飞行模式，另外三个一起亮起来
  const toggles = [
    ["air", airplaneOn, COLOR.orange],
    ["cell", !airplaneOn, "#34c759"],
    ["wifi", !airplaneOn, "#0a84ff"],
    ["bt", !airplaneOn, "#0a84ff"],
  ];
  toggles.forEach(([id, on, color], i) => {
    const cx = x0 + gap + cell / 2 + (i % 2) * (cell + gap);
    const cy = y0 + gap + cell / 2 + Math.floor(i / 2) * (cell + gap);
    const sc = id === "air" ? 1 - 0.12 * press : 1;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(sc, sc);
    ctx.fillStyle = on ? color : "rgba(255,255,255,0.22)";
    ctx.beginPath();
    ctx.arc(0, 0, cell / 2 - 4, 0, Math.PI * 2);
    ctx.fill();
    if (id === "air") airplaneIcon(ctx, 0, 0, 58, "#fff");
    else if (id === "cell") {
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(0, -24);
      ctx.lineTo(0, 24);
      ctx.moveTo(-14, -10);
      ctx.arc(0, -10, 14, Math.PI, 0);
      ctx.stroke();
    } else if (id === "wifi") wifiIcon(ctx, 0, 6, "#fff");
    else bluetooth(ctx, 0, 0, 50, "#fff");
    ctx.restore();
    if (id === "air" && highlight > 0) {
      ctx.save();
      ctx.globalAlpha = clamp(highlight);
      ctx.strokeStyle = COLOR.red;
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.ellipse(cx, cy, cell * 0.66, cell * 0.62, -0.1, 0, Math.PI * 2 * clamp(highlight * 1.3));
      ctx.stroke();
      ctx.restore();
    }
  });
  // 右上角的播放器
  ctx.fillStyle = "rgba(255,255,255,0.12)";
  rr(ctx, x0 + cell * 2 + gap * 4, y0, SW - x0 * 2 - (cell * 2 + gap * 4), cell * 2 + gap * 3, 44);
  ctx.fill();
  label(ctx, WORDS.song, x0 + cell * 2 + gap * 5, y0 + 70, 150, {
    size: 24,
    weight: 700,
    fill: "#fff",
    align: "left",
  });
  label(ctx, WORDS.playing, x0 + cell * 2 + gap * 5, y0 + 106, 150, {
    size: 22,
    fill: "rgba(255,255,255,0.6)",
    align: "left",
  });
  playerKeys(ctx, x0 + cell * 2 + gap * 5 + 74, y0 + 210, 24, 50, "#fff");
  // 亮度和音量两根滑杆
  for (let i = 0; i < 2; i++) {
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    rr(ctx, x0 + i * 140, y0 + 300, 116, 260, 36);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    rr(ctx, x0 + i * 140, y0 + 300 + 260 * (i ? 0.45 : 0.7), 116, 260 * (i ? 0.55 : 0.3), 36);
    ctx.fill();
  }
  ctx.fillStyle = "rgba(255,255,255,0.12)";
  rr(ctx, x0 + 280, y0 + 300, 220, 116, 36);
  ctx.fill();
  const lit = torch > 0.5;
  ctx.fillStyle = lit ? "#f4f4f6" : "rgba(255,255,255,0.12)";
  rr(ctx, x0 + 280, y0 + 444, 220, 116, 36);
  ctx.fill();
  // 手电筒
  const fx = x0 + 390,
    fy = y0 + 502;
  ctx.fillStyle = lit ? "#1c1c1e" : "#fff";
  ctx.beginPath();
  ctx.moveTo(fx - 20, fy - 30);
  ctx.lineTo(fx + 20, fy - 30);
  ctx.lineTo(fx + 12, fy - 8);
  ctx.lineTo(fx - 12, fy - 8);
  ctx.closePath();
  ctx.fill();
  rr(ctx, fx - 12, fy - 6, 24, 40, 6);
  ctx.fill();
  ctx.fillStyle = lit ? "#f4f4f6" : "rgba(20,22,32,0.9)";
  ctx.beginPath();
  ctx.arc(fx, fy + 10, 4, 0, Math.PI * 2);
  ctx.fill();
}

// ---------------------------------------------------------------- 通知
/** 通知的正文分成几行，w 是整条通知的宽；最多留两行 */
function noteLines(ctx, w, body) {
  ctx.save();
  ctx.font = `400 27px ${FONT.ui}`;
  const lines = wrap(ctx, body, w - 140).slice(0, 2);
  ctx.restore();
  return lines;
}

/** 一条通知有多高：正文一行矮，两行高 */
export const notificationHeight = (ctx, w, n) => (noteLines(ctx, w, n.body).length > 1 ? 166 : 128);

/**
 * 一条通知，左上角在 (x, y)，宽 w，alpha 是深浅。n 里 title 是谁，body 是说了什么，time 是右上角的时间（不给就是
 * “现在”），count 是图标上的红色数字（可以不给），kind 是 "call" 时图标是电话，不然是聊天的气泡。
 */
export function notification(ctx, x, y, w, n, alpha = 1) {
  const lines = noteLines(ctx, w, n.body);
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = "rgba(245,245,247,0.94)";
  rr(ctx, x, y, w, notificationHeight(ctx, w, n), 32);
  ctx.fill();
  ctx.fillStyle = n.kind === "call" ? "#34c759" : "#07c160";
  rr(ctx, x + 22, y + 30, 68, 68, 16);
  ctx.fill();
  if (n.kind === "call") handset(ctx, x + 56, y + 64, 40, "#fff");
  else {
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.ellipse(x + 56, y + 62, 22, 18, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  label(ctx, n.title, x + 110, y + 44, w - 220, {
    size: 28,
    weight: 700,
    fill: "#111",
    align: "left",
  });
  label(ctx, n.time ?? WORDS.now, x + w - 26, y + 44, 76, {
    size: 22,
    fill: "#888",
    align: "right",
  });
  lines.forEach((line, i) =>
    text(ctx, line, x + 110, y + 88 + i * 38, {
      size: 27,
      font: FONT.ui,
      fill: "#333",
      align: "left",
    }),
  );
  if (n.count) {
    const size = fit(ctx, n.count, 22, 44, FONT.ui, 700);
    const width = measure(ctx, n.count, size, FONT.ui, 700) + 22;
    ctx.fillStyle = COLOR.red;
    rr(ctx, x + 94 - width / 2, y + 18, width, 34, 17);
    ctx.fill();
    text(ctx, n.count, x + 94, y + 36, { size, font: FONT.ui, weight: 700, fill: "#fff" });
  }
  ctx.restore();
}
