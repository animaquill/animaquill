// 俯拍的书桌：蜡烛、火柴、派对帽，还有一部没有新消息的手机。手机这个镜头和走廊的开头都画它。
import {
  blinkEyes,
  blob,
  blurred,
  camera,
  castShadow,
  easeInOut,
  easeOut,
  fit,
  flicker,
  glow,
  grade,
  H,
  handheld,
  hash,
  inkLine,
  jit,
  measure,
  motes,
  onScreen,
  oval,
  paint,
  poly,
  rbox,
  rr,
  shaded,
  smearV,
  text,
  W,
} from "./draw.js";
import { drawKid } from "./kid.js";
import { paneLight, screenSpill } from "./light.js";
import { FONT, GREY, INK } from "./look.js";
import { phase, smooth } from "./math.js";
import { glassGlare, lockScreen, phone, phoneButtons, SH, SW } from "./phone.js";
import { carried } from "./stage.js";
import { EV, idle } from "./timing.js";
import { fingerAt, tapRipple, touchDot } from "./touch.js";

/** 纸杯蛋糕在桌上的位置，蜡烛插在正中间，桌上的光和影子都从这里来 */
const CAKE = [330, 640];

/** 纸杯蛋糕的宽高 */
const CAKE_SIZE = [240, 230];

/** 手机在桌上的位置，屏幕朝上 */
const PHONE = [640, 1010];

/** 手机在桌上画多大 */
const PHONE_SCALE = 0.4;

/** 手机歪着放的角度，弧度 */
const PHONE_TILT = -0.04;

/** 手机的宽高，连外壳 */
const PHONE_SIZE = [(SW + 52) * PHONE_SCALE, (SH + 52) * PHONE_SCALE];

/** 镜头推近以后，手机放大到这么大 */
const CLOSE_SCALE = 0.88;

/** 镜头推近以后，手机的中心在画面的这个高度 */
const CLOSE_Y = 860;

/** 未读消息那一条的中心在屏幕的这个高度 */
const UNREAD_Y = 568;

/** 黑屏里他的脸在屏幕的哪里 */
const REFLECTION = [300, 560];

/** 黑屏里的他画多大 */
const REFLECTION_SCALE = 1.05;

/** 点亮手机时手指点的地方，在屏幕上 */
const WAKE_TAP = [390, 780];

/** 手指在屏幕上怎么走：[时刻, x, y, 按下多少]。先点一下点亮，再往下拉刷新 */
const FINGER = [
  [EV.tilt, 450, 1000, 0],
  [EV.wake - 0.16, 405, 810, 0],
  [EV.wake - 0.04, ...WAKE_TAP, 1],
  [EV.wake + 0.1, ...WAKE_TAP, 1],
  [EV.wake + 0.26, 450, 960, 0],
  [EV.pull - 0.22, 440, 320, 0],
  [EV.pull - 0.1, 430, 300, 1],
  [EV.pull + 0.4, 430, 410, 1],
  [EV.pull + 0.46, 430, 410, 1],
  [EV.pull + 0.64, 450, 960, 0],
];

/** 影子的颜色 */
const SHADOW = "#0b0604";

/**
 * 桌上零散的东西，从下往上画。id 是对象的名字，at 和 size 是它的中心和宽高。一组里的东西影子一起画；
 * lift 是影子比东西大几倍，越厚的东西影子越长。
 */
const ON_DESK = [
  { lift: 1.3, things: [{ id: "books", at: [45, 1402], size: [130, 260], draw: textbooks }] },
  {
    lift: 1.1,
    things: [
      { id: "matchbox", at: [620, 598], size: [200, 110], draw: matchboxTop },
      { id: "match", at: [517, 718], size: [80, 52], draw: burntMatch },
    ],
  },
  {
    lift: 1.07,
    things: [
      {
        id: "hats",
        at: [849, 653],
        size: [290, 346],
        draw: (c, words) => hatPack(c, words.hats),
      },
    ],
  },
  { lift: 1.12, things: [{ id: "popper", at: [246, 1068], size: [190, 240], draw: partyPopper }] },
];

/** 场景没给对象时，东西就画在原处，不能挪 */
const still = Object.assign((c, at, size, draw) => draw(c), {
  moved: () => false,
  value: () => 0,
  mood: (pose) => pose,
});

/**
 * 俯拍的镜头：手机落在画面的哪里（sx, sy），放大几倍（z），转多少（r）。先接着往下甩的势头滑进来，再慢慢转正，
 * 最后推到手机上，停在 CLOSE_SCALE、CLOSE_Y。arrive 是滑进来了多少。
 */
function viewAt(abs) {
  const [hx, hy, hr] = handheld(abs, 2, 7);
  const arrive = easeOut(phase(abs, EV.tilt, EV.tilt + 0.42));
  const drift = phase(abs, EV.tilt, EV.phone);
  const wideZoom = 1 + 0.05 * drift,
    wideTurn = 0.045 - 0.04 * drift;
  const from = [
    540 + (PHONE[0] - 540) * wideZoom,
    960 + (PHONE[1] - 960) * wideZoom + 430 * (1 - arrive),
  ];
  const k = easeInOut(phase(abs, EV.wake + 0.18, EV.phone));
  const closeZoom = CLOSE_SCALE / PHONE_SCALE;
  return {
    z: wideZoom * Math.pow(closeZoom / wideZoom, k),
    sx: from[0] + (540 + hx - from[0]) * k,
    sy: from[1] + (CLOSE_Y + hy - from[1]) * k,
    r: wideTurn + (hr - wideTurn) * k,
    arrive,
  };
}

/** 刷新完还是 0，镜头往未读消息那一条凑近多少；黑屏之前退回来 */
const leanAt = (abs) =>
  easeInOut(phase(abs, EV.zero - 0.05, EV.zero + 0.55)) *
  (1 - easeInOut(phase(abs, EV.tick + 0.4, EV.off - 0.25)));

/** 手机这一刻在画面上的位置、大小和角度，侧键按下多少，镜头冲进黑屏多少（dive），冲向他的哪只眼睛（ex, ey） */
function phonePose(abs) {
  const v = viewAt(abs);
  const dive = 0.45 * easeInOut(phase(abs, EV.off + 0.08, EV.rewind));
  const press = Math.sin(Math.PI * phase(abs, EV.off - 0.06, EV.off + 0.14));
  const s = v.z * PHONE_SCALE,
    cx = v.sx,
    cy = v.sy,
    rot = v.r + PHONE_TILT;
  const ex = cx + (250 - SW / 2) * s,
    ey = cy + (598 - SH / 2) * s;
  return { v, dive, press, s, cx, cy, rot, ex, ey };
}

/** 黑屏里他的脸在画面的哪里：[x, y, 大小, 弧度]。回忆从同一张脸开始，镜头才接得上 */
export function phoneReflectionAt(abs) {
  const { dive, s, cx, cy, rot, ex, ey } = phonePose(abs);
  const z = 1 + 3.6 * dive;
  const lx = (REFLECTION[0] - SW / 2) * s,
    ly = (REFLECTION[1] - SH / 2) * s;
  const px = cx + lx * Math.cos(rot) - ly * Math.sin(rot),
    py = cy + lx * Math.sin(rot) + ly * Math.cos(rot);
  return [
    ex + (540 - ex) * dive + z * (px - ex),
    ey + (960 - ey) * dive + z * (py - ey),
    z * s * REFLECTION_SCALE,
    rot,
  ];
}

/**
 * 俯拍的书桌：镜头甩下来，推到手机上，最后冲进黑屏里他的眼睛。
 * things 是场景建好的对象，给了的才能挪：he（黑屏里映出来的他）、phone、cake、matchbox、match、hats、popper、books。
 * words 是桌上和屏幕上的字：unread 未读消息，time 和 nextTime 前后两个时间，hats 派对帽包装上的字。不给就空着。
 */
export function deskPhone(ctx, abs, things = {}, words = {}) {
  const { v, dive, press, ex, ey } = phonePose(abs);
  const lean = leanAt(abs);
  const actors = { he: still, phone: still, cake: still };
  for (const { id } of ON_DESK.flatMap((group) => group.things)) actors[id] = still;
  Object.assign(actors, things);
  const shot = (c, layer) => {
    c.save();
    camera(c, ex, ey, 1 + 3.6 * dive, 0, (540 - ex) * dive, (960 - ey) * dive);
    camera(c, 540, CLOSE_Y + (UNREAD_Y - SH / 2) * CLOSE_SCALE, 1 + 0.14 * lean, 0, 0, 60 * lean);
    camera(c, PHONE[0], PHONE[1], v.z, v.r, v.sx - PHONE[0], v.sy - PHONE[1]);
    layer(c);
    c.restore();
  };
  const draw = (c) => {
    grade(c, GREY, (g) => shot(g, (k) => desk(k, abs, press, actors, words)));
    shot(c, (k) => candleLight(k, abs, actors));
  };
  smearV(ctx, draw, 170 * (1 - v.arrive) ** 2, "tiltIn");
}

/** 蜡烛现在在桌上的哪里 */
const candleAt = (c, cake) => carried(c, cake, CAKE, CAKE);

/** 屏幕点亮了多少，0 到 1 */
const awake = (abs) => smooth(phase(abs, EV.wake, EV.wake + 0.22));

/** 在另一张画布 b 上，把 draw 画在 thing 挪过以后的地方。c 是桌子的画布，at 是 thing 的中心 */
function whereItIs(b, c, thing, at, draw) {
  if (!thing.moved()) return draw(b);
  const [x, y] = carried(c, thing, at, at);
  const scale = thing.value("scale");
  b.save();
  b.translate(x, y);
  b.rotate((thing.value("rotation") * Math.PI) / 180);
  b.scale(scale, scale);
  b.translate(-at[0], -at[1]);
  draw(b);
  b.restore();
}

/** 桌子和桌上的东西，颜色是褪过的那一层 */
function desk(c, abs, press, actors, words) {
  const { he, phone: hisPhone, cake } = actors;
  const light = candleAt(c, cake);
  const drawCake = () => cake(c, CAKE, CAKE_SIZE, (k) => cupcakeTop(k, ...CAKE));
  // 蛋糕比手机高：挪到一起时，蛋糕在上面
  const cakeOnTop = cake.moved() || hisPhone.moved();
  deskTop(c);
  for (const { lift, things } of ON_DESK) {
    castShadow(
      c,
      light,
      lift,
      (b) => {
        for (const { id, at, draw } of things)
          whereItIs(b, c, actors[id], at, (k) => draw(k, words));
      },
      SHADOW,
      7,
      0.55,
    );
    for (const { id, at, size, draw } of things) actors[id](c, at, size, (k) => draw(k, words));
  }
  if (!cakeOnTop) drawCake();
  // 烛光照不到的地方是黑的
  const dark = c.createRadialGradient(...light, 90, ...light, 1250);
  dark.addColorStop(0, "rgba(4,5,16,0)");
  dark.addColorStop(0.3, "rgba(4,5,16,0.1)");
  dark.addColorStop(0.65, "rgba(4,5,16,0.5)");
  dark.addColorStop(1, "rgba(4,5,16,0.86)");
  c.fillStyle = dark;
  c.fillRect(-500, -500, W + 1000, H + 1000);
  // 窗外的月光，隔着窗格落在桌角
  paneLight(c, MOONLIGHT, "165,185,255", 0.15, 6);
  castShadow(c, light, 1.035, (b) => whereItIs(b, c, hisPhone, PHONE, phoneShape), SHADOW, 5, 0.6);
  hisPhone(c, PHONE, PHONE_SIZE, (k) => {
    const placed = [PHONE[0], PHONE[1], PHONE_SCALE];
    screenSpill(k, ...placed, abs >= EV.off ? 0 : 0.9 * awake(abs));
    phoneButtons(k, ...placed, PHONE_TILT, press);
    phone(k, ...placed, PHONE_TILT, (p) => {
      if (abs < EV.off) litScreen(p, abs, words);
      else blackScreen(p, abs, he);
    });
  });
  if (cakeOnTop) drawCake();
}

/** 月光落在桌上的四个角：左上、右上、右下、左下 */
const MOONLIGHT = [
  [740, 1170],
  [1080, 1215],
  [1030, 1580],
  [690, 1530],
];

/** 烛光：远处发冷，近处发暖，擦过手机的玻璃，还有火苗和飘着的灰。不褪色，盖在桌子上面 */
function candleLight(c, abs, { phone: hisPhone, cake }) {
  const fl = flicker(abs);
  const [lx, ly] = candleAt(c, cake);
  c.save();
  c.globalCompositeOperation = "soft-light";
  const cold = c.createRadialGradient(lx, ly, 150, lx, ly, 1100);
  cold.addColorStop(0, "rgba(30,55,130,0)");
  cold.addColorStop(1, "rgba(30,55,130,0.6)");
  c.fillStyle = cold;
  c.fillRect(-500, -500, W + 1000, H + 1000);
  c.restore();
  c.save();
  c.globalCompositeOperation = "lighter";
  glow(c, lx, ly, 900, `rgba(255,160,70,${(0.26 * fl).toFixed(3)})`);
  glow(c, lx, ly, 420, `rgba(255,185,105,${(0.12 * fl).toFixed(3)})`);
  c.restore();
  const shine = 0.26 * fl * (abs >= EV.off ? 1 : 1 - 0.7 * awake(abs));
  const [px, py] = carried(c, hisPhone, PHONE, PHONE);
  const round =
    Math.atan2(ly - py, lx - px) -
    Math.atan2(CAKE[1] - PHONE[1], CAKE[0] - PHONE[0]) -
    (hisPhone.value("rotation") * Math.PI) / 180;
  hisPhone(c, PHONE, PHONE_SIZE, (k) => candleOnGlass(k, shine, round));
  cake(c, CAKE, CAKE_SIZE, (k) => {
    const [x, y] = CAKE;
    flameTop(k, x, y, abs);
    k.save();
    k.globalCompositeOperation = "lighter";
    glow(k, x, y - 30, 90, `rgba(255,236,190,${(0.3 * fl).toFixed(3)})`);
    glow(k, x, y - 20, 300, `rgba(255,170,80,${(0.1 * fl).toFixed(3)})`);
    k.restore();
  });
  motes(c, abs, lx + 20, ly - 30, 340, 300, 14, 51, "255,215,160", 0.75, 2.4);
}

/** 手机玻璃上的烛光，从蜡烛那一角亮过来。round 是蜡烛绕着手机转过了多少弧度，没挪过是 0 */
function candleOnGlass(c, shine, round) {
  c.save();
  c.translate(PHONE[0], PHONE[1]);
  c.rotate(PHONE_TILT);
  c.scale(PHONE_SCALE, PHONE_SCALE);
  rr(c, -SW / 2, -SH / 2, SW, SH, 70);
  c.clip();
  const turned = (x, y) => [
    x * Math.cos(round) - y * Math.sin(round),
    x * Math.sin(round) + y * Math.cos(round),
  ];
  const warm = c.createLinearGradient(...turned(-SW / 2, -SH / 2), ...turned(SW * 0.1, SH * 0.05));
  warm.addColorStop(0, `rgba(255,190,120,${shine.toFixed(3)})`);
  warm.addColorStop(1, "rgba(255,190,120,0)");
  c.fillStyle = warm;
  c.fillRect(-SW / 2, -SH / 2, SW, SH);
  c.restore();
}

/** 木头桌面：一条条木板，有缝，有木纹 */
function deskTop(c) {
  c.fillStyle = "#5a3d27";
  c.fillRect(-500, -500, W + 1000, H + 1000);
  for (let i = -3; i < 12; i++) {
    const y0 = -60 + i * 230;
    c.fillStyle = i % 2 ? "rgba(255,220,180,0.035)" : "rgba(0,0,0,0.07)";
    c.fillRect(-500, y0, W + 1000, 230);
    inkLine(
      c,
      [
        [-500, y0],
        [W / 2, y0 + jit(i, 3)],
        [W + 500, y0 - 2],
      ],
      3501 + i,
      4,
      "#2b1a0f",
    );
    c.save();
    c.globalAlpha = 0.45;
    for (let j = 0; j < 5; j++) {
      const gy = y0 + 30 + hash(i * 7 + j) * 170,
        gx = hash(i * 3.1 + j * 1.7) * W;
      inkLine(
        c,
        [
          [gx - 260, gy],
          [gx, gy - 5],
          [gx + 300, gy + 3],
        ],
        3520 + i * 7 + j,
        2,
        "#6f4b31",
      );
    }
    c.restore();
  }
}

/** 手机的外形，给影子用 */
function phoneShape(c) {
  c.save();
  c.translate(PHONE[0], PHONE[1]);
  c.rotate(PHONE_TILT);
  c.scale(PHONE_SCALE, PHONE_SCALE);
  rr(c, -SW / 2 - 26, -SH / 2 - 26, SW + 52, SH + 52, 92);
  c.fillStyle = "#000";
  c.fill();
  c.restore();
}

/** 亮着的锁屏：时间、未读消息，下拉刷新时整屏往下走，手指点在哪里 */
function litScreen(p, abs, { unread = "", time = "", nextTime = "" }) {
  const pull =
    110 *
    smooth(phase(abs, EV.pull - 0.1, EV.pull + 0.38)) *
    (1 - smooth(phase(abs, EV.pull + 0.44, EV.pull + 0.8)));
  const spinning = abs > EV.pull + 0.05 && abs < EV.pull + 0.85;
  const tick = phase(abs, EV.tick, EV.tick + 0.3);
  p.save();
  p.translate(0, pull);
  // 时间和未读消息自己画：时间要翻过去，字要能改
  lockScreen(p, { time: "", airplane: true, battery: 0.21 });
  const shown = tick > 0.5 ? nextTime : time;
  text(p, shown, 96, 46, {
    size: fit(p, shown, 30, 150, FONT.ui, 700),
    font: FONT.ui,
    weight: 700,
    fill: "#fff",
  });
  rollingClock(p, time, nextTime, easeInOut(tick));
  unreadPill(
    p,
    unread,
    smooth(phase(abs, EV.wake + 0.3, EV.wake + 0.55)),
    phase(abs, EV.zero, EV.zero + 0.6),
  );
  p.restore();
  if (spinning) {
    p.save();
    p.translate(SW / 2, 70 + pull * 0.6);
    p.rotate(idle(abs) * 10);
    p.strokeStyle = "#fff";
    p.lineWidth = 5;
    p.beginPath();
    p.arc(0, 0, 18, 0, Math.PI * 1.5);
    p.stroke();
    p.restore();
  }
  // 还没点亮时盖着黑
  p.fillStyle = `rgba(0,0,0,${(1 - awake(abs)).toFixed(3)})`;
  p.fillRect(0, 0, SW, SH);
  glassGlare(p, 0);
  touchDot(p, fingerAt(abs, FINGER));
  tapRipple(p, ...WAKE_TAP, phase(abs, EV.wake, EV.wake + 0.45), 1.4);
}

/** 锁屏上的大时间，从 before 翻到 after，k 是翻了多少。两个一样宽时，只翻不一样的那几位 */
function rollingClock(p, before, after, k) {
  const place = (words) => {
    const size = fit(p, words, 170, SW - 60, FONT.ui, 700);
    const wide = (part) => measure(p, part, size, FONT.ui, 700);
    return { words, size, wide, x: SW / 2 - wide(words) / 2 };
  };
  const from = place(before),
    to = place(after);
  const write = ({ size }, words, x, y, alpha = 1) =>
    text(p, words, x, y, {
      size,
      font: FONT.ui,
      weight: 700,
      fill: "rgba(255,255,255,0.95)",
      align: "left",
      alpha,
    });
  let same = 0;
  if (Math.abs(from.x - to.x) < 0.5 && Math.abs(from.size - to.size) < 0.5)
    while (same < before.length && before[same] === after[same]) same++;
  write(from, before.slice(0, same), from.x, 290);
  const roll = (each, y, alpha) => {
    const rest = each.words.slice(same);
    const x = each.x + each.wide(each.words.slice(0, same));
    p.save();
    p.beginPath();
    p.rect(x - 12, 196, Math.max(150, each.wide(rest) + 24), 190);
    p.clip();
    write(each, rest, x, y, alpha);
    p.restore();
  };
  if (k < 1) roll(from, 290 - 120 * k, 1 - k);
  if (k > 0) roll(to, 290 + 120 * (1 - k), k);
}

/** 未读消息那一条。alpha 是显出来了多少；refreshed 是刷新完亮一圈，走了多少。字删空了就没有这一条 */
function unreadPill(p, words, alpha, refreshed) {
  if (!words) return;
  const wide = Math.min(SW - 60, Math.max(SW - 140, measure(p, words, 34, FONT.ui, 700) + 60));
  const x = (SW - wide) / 2;
  p.save();
  p.globalAlpha = alpha;
  p.fillStyle = "rgba(255,255,255,0.14)";
  rr(p, x, UNREAD_Y - 48, wide, 96, 30);
  p.fill();
  const size = fit(p, words, 34, wide - 60, FONT.ui, 700);
  text(p, words, SW / 2, UNREAD_Y, { size, font: FONT.ui, weight: 700, fill: "#fff" });
  p.restore();
  if (refreshed <= 0 || refreshed >= 1) return;
  const out = 10 * refreshed;
  p.save();
  p.globalAlpha = 0.55 * Math.sin(Math.PI * refreshed);
  p.strokeStyle = "#fff";
  p.lineWidth = 4;
  rr(p, x - out, UNREAD_Y - 48 - out, wide + 2 * out, 96 + 2 * out, 30 + 6 * refreshed);
  p.stroke();
  p.restore();
}

/** 屏幕黑了，玻璃上映出低头看手机的他：先照实画，再压暗、虚掉，胸口往下隐进黑里 */
function blackScreen(p, abs, he) {
  p.fillStyle = "#060608";
  p.fillRect(0, 0, SW, SH);
  blurred(
    p,
    onScreen(p, 1.6),
    (r) => {
      fairyLights(r);
      // 镜子里左右是反的
      r.translate(SW, 0);
      r.scale(-1, 1);
      const at = [SW - REFLECTION[0], REFLECTION[1]];
      const pose = he.mood({
        // 平时胸口往下看不见，挪开了才画全身
        ...(he.moved() ? { body: "full", legs: "stand" } : { body: "bust" }),
        hat: true,
        eyes: blinkEyes(abs, 3, "sleepy"),
        look: [0, 0.3],
        arms: "down",
      });
      he(r, at, REFLECTION_SCALE, (k) => drawKid(k, ...at, REFLECTION_SCALE, pose), 430, 850);
    },
    "reflection",
  );
  const settled = smooth(phase(abs, EV.off, EV.off + 0.3));
  p.fillStyle = `rgba(4,4,6,${(0.97 - 0.27 * settled).toFixed(3)})`;
  p.fillRect(0, 0, SW, SH);
  // 手机旁边的蜡烛从侧下方照着他的脸
  he(p, REFLECTION, REFLECTION_SCALE, (k) => {
    k.save();
    k.globalCompositeOperation = "lighter";
    glow(k, 160, 760, 340, "rgba(255,170,90,0.1)", settled);
    k.restore();
  });
  const fade = p.createLinearGradient(0, 760, 0, 1060);
  fade.addColorStop(0, "rgba(6,6,8,0)");
  fade.addColorStop(1, "rgba(6,6,8,1)");
  p.fillStyle = fade;
  p.fillRect(0, 760, SW, SH - 760);
  const glare = p.createLinearGradient(0, 0, SW, SH);
  glare.addColorStop(0.18, "rgba(255,255,255,0)");
  glare.addColorStop(0.3, "rgba(255,255,255,0.07)");
  glare.addColorStop(0.42, "rgba(255,255,255,0)");
  p.fillStyle = glare;
  p.fillRect(0, 0, SW, SH);
}

/** 映在黑屏里的、他身后墙上的一串小灯 */
function fairyLights(c) {
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    const x = 20 + t * 560,
      y = 140 + 280 * t * (1 - t);
    glow(c, x, y, 30, "rgba(255,230,190,0.85)");
    c.fillStyle = "#fff4dc";
    c.beginPath();
    c.arc(x, y, 5, 0, Math.PI * 2);
    c.fill();
  }
}

/** 从上面看的纸杯蛋糕：带褶的纸杯、三圈奶油、彩色糖粒，中间插着蜡烛 */
function cupcakeTop(c, x, y) {
  glow(c, x + 8, y + 10, 160, "rgba(8,4,2,0.55)");
  oval(c, x, y, 118, 112, 3410, 1.2);
  paint(c, "#ff8fb8", INK, 6);
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    inkLine(
      c,
      [
        [x + Math.cos(a) * 100, y + Math.sin(a) * 95],
        [x + Math.cos(a) * 115, y + Math.sin(a) * 109],
      ],
      3411 + i,
      2.5,
      "#d9658f",
    );
  }
  [
    [98, 3440],
    [72, 3442],
    [46, 3443],
  ].forEach(([r, s], i) => {
    oval(c, x + i * 2, y - i * 3, r, r * 0.94, s, 1.4);
    const g = c.createRadialGradient(x - r * 0.2, y - r * 0.3, r * 0.2, x, y, r);
    g.addColorStop(0, "#fcf1f4");
    g.addColorStop(1, "#e7bccb");
    c.fillStyle = g;
    c.fill();
    c.strokeStyle = i ? "#b07d8f" : INK;
    c.lineWidth = i ? 3 : 5;
    c.stroke();
  });
  for (let i = 0; i < 14; i++) {
    const a = hash(i * 3.3) * Math.PI * 2,
      r = 24 + hash(i * 7.1) * 62;
    c.save();
    c.translate(x + Math.cos(a) * r, y + Math.sin(a) * r);
    c.rotate(hash(i * 5.5) * 3);
    c.fillStyle = ["#ff5a7a", "#ffd84a", "#59c3ff", "#7ee081"][i % 4];
    c.fillRect(-7, -2.5, 14, 5);
    c.restore();
  }
  oval(c, x, y, 13, 13, 3450, 0.4);
  paint(c, "#cfe8ff", INK, 3);
  c.strokeStyle = "#5aa7ff";
  c.lineWidth = 3;
  c.beginPath();
  c.arc(x, y, 9, 0.3, 2.2);
  c.stroke();
}

/** 从上面看的火苗，一直在跳 */
function flameTop(c, x, y, abs) {
  const fl = 1 + Math.sin(idle(abs) * 23) * 0.08 + Math.sin(idle(abs) * 37) * 0.05;
  glow(c, x, y - 18, 110, "rgba(255,190,90,0.45)");
  c.save();
  c.translate(x, y - 2);
  c.rotate(Math.sin(idle(abs) * 5) * 0.1);
  c.scale(0.62 * fl, 0.62 * (fl + Math.sin(idle(abs) * 17) * 0.06));
  blob(
    c,
    [
      [0, -78],
      [22, -30],
      [20, 0],
      [0, 12],
      [-20, 0],
      [-22, -30],
    ],
    3401,
    1.2,
  );
  paint(c, "#ffb43a", "#e0701a", 3);
  blob(
    c,
    [
      [0, -46],
      [11, -16],
      [0, 2],
      [-11, -16],
    ],
    3402,
    0.8,
  );
  paint(c, "#fff6c2", null);
  c.restore();
}

/** 包装里平放的一顶派对帽，和他头上那顶一样：粉色、黄条纹、顶上一个白绒球 */
function hatCone(c, x, y, seed) {
  c.save();
  c.translate(x, y);
  const tri = [
    [0, -44],
    [27, 40],
    [-27, 40],
  ];
  c.save();
  poly(c, tri, seed, 0.5);
  c.clip();
  c.fillStyle = "#e46f9f";
  c.fillRect(-30, -50, 60, 95);
  c.strokeStyle = "#f6d36a";
  c.lineWidth = 9;
  for (let k = -2; k < 4; k++) {
    c.beginPath();
    c.moveTo(-30, -30 + k * 26);
    c.lineTo(30, -50 + k * 26);
    c.stroke();
  }
  c.restore();
  poly(c, tri, seed, 0.5);
  paint(c, null, INK, 3);
  oval(c, 0, -46, 8, 8, seed + 1, 0.4);
  paint(c, "#fff8ee", INK, 2.5);
  c.restore();
}

/** 一包六顶的派对帽，还剩五顶，少的那顶在他头上。words 是包装上的字，太长就缩小 */
function hatPack(c, words = "") {
  c.save();
  c.translate(850, 650);
  c.rotate(0.22);
  rbox(c, -112, -96, 224, 252, 12, 3601, 0.8);
  paint(c, "rgba(200,220,255,0.16)", INK, 3);
  const slots = [
    [-64, -18],
    [0, -18],
    [64, -18],
    [-64, 92],
    [0, 92],
    [64, 92],
  ];
  slots.forEach(([x, y], i) => {
    if (i === 1) {
      c.save();
      c.setLineDash([7, 7]);
      c.strokeStyle = "rgba(230,240,255,0.55)";
      c.lineWidth = 2.5;
      c.beginPath();
      c.moveTo(x, y - 42);
      c.lineTo(x + 26, y + 40);
      c.lineTo(x - 26, y + 40);
      c.closePath();
      c.stroke();
      c.restore();
      return;
    }
    hatCone(c, x, y, 3610 + i);
  });
  c.save();
  c.globalAlpha = 0.3;
  inkLine(
    c,
    [
      [-96, 130],
      [-40, -80],
    ],
    3620,
    6,
    "#ffffff",
  );
  c.restore();
  rbox(c, -116, -150, 232, 62, 6, 3602, 0.6);
  paint(c, "#f3d36b", INK, 4);
  const size = fit(c, words, 26, 212, FONT.marker);
  text(c, words, 0, -118, { size, font: FONT.marker, fill: "#c0396b" });
  c.restore();
}

/** 没拉过的彩带筒，拉绳还在 */
function partyPopper(c) {
  c.save();
  c.translate(220, 1030);
  c.rotate(-0.6);
  inkLine(
    c,
    [
      [0, 66],
      [12, 100],
      [-4, 128],
      [8, 150],
    ],
    3701,
    2.5,
    "#e9e2d0",
  );
  oval(c, 8, 160, 11, 11, 3702, 0.3);
  paint(c, null, "#e9e2d0", 3);
  const body = [
    [-26, -70],
    [26, -70],
    [9, 66],
    [-9, 66],
  ];
  c.save();
  poly(c, body, 3703, 0.6);
  c.clip();
  c.fillStyle = "#f2c14e";
  c.fillRect(-30, -80, 60, 150);
  c.strokeStyle = "#ff7fb0";
  c.lineWidth = 8;
  for (let k = -3; k < 5; k++) {
    c.beginPath();
    c.moveTo(-30, -40 + k * 24);
    c.lineTo(30, -60 + k * 24);
    c.stroke();
  }
  c.restore();
  poly(c, body, 3703, 0.6);
  paint(c, null, INK, 4);
  oval(c, 0, -70, 26, 8, 3704, 0.4);
  paint(c, "#fff3d6", INK, 3.5);
  c.restore();
}

/** 火柴盒，抽屉拉开一半 */
function matchboxTop(c) {
  c.save();
  c.translate(610, 600);
  c.rotate(-0.18);
  rbox(c, -10, -30, 110, 60, 4, 3801, 0.4);
  paint(c, "#efe6d2", INK, 3);
  for (let k = 0; k < 5; k++) {
    const y = -20 + k * 10;
    c.fillStyle = "#d8b07a";
    c.fillRect(4, y - 2, 84, 4);
    c.fillStyle = "#c0392b";
    c.beginPath();
    c.arc(4, y, 4.2, 0, Math.PI * 2);
    c.fill();
  }
  rbox(c, -80, -36, 100, 72, 5, 3802, 0.5);
  paint(c, "#d9534f", INK, 4);
  c.fillStyle = "rgba(255,240,220,0.8)";
  c.fillRect(-70, -10, 80, 20);
  c.restore();
}

/** 点蜡烛用过的那根火柴，头烧黑了 */
function burntMatch(c) {
  c.save();
  c.translate(520, 720);
  c.rotate(0.5);
  c.fillStyle = "#d8b07a";
  c.fillRect(-40, -2.5, 66, 5);
  c.fillStyle = "#2a1d18";
  c.fillRect(14, -3, 14, 6);
  c.beginPath();
  c.arc(30, 0, 5, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

/** 桌子左边摞着的三本课本 */
function textbooks(c) {
  const stack = [
    [-60, 1420, 0.08, "#3f6fa0"],
    [-40, 1400, -0.05, "#c9a14a"],
    [-50, 1385, 0.03, "#b8534d"],
  ];
  stack.forEach(([x, y, r, col], i) => {
    c.save();
    c.translate(x, y);
    c.rotate(r);
    shaded(
      c,
      () => rbox(c, -150, -110, 300, 220, 6, 3901 + i, 0.8),
      col,
      () => {
        c.fillStyle = "rgba(250,246,232,0.85)";
        c.fillRect(-150, -110, 300, 16);
      },
      INK,
      5,
    );
    c.restore();
  });
}
