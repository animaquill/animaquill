// 他拿手机照明，拉下控制中心，看见飞行模式一直开着。他关掉它，颜色从按钮那里一圈圈回到画面里。
import { desk } from "../../code/bedroom.js";
import { cupcake } from "../../code/birthday-things.js";
import { roomBehind } from "../../code/desk.js";
import {
  backOut,
  bloom,
  blurred,
  camera,
  easeIn,
  easeInOut,
  easeOut,
  fillBg,
  fit,
  flash,
  glow,
  grade,
  H,
  handheld,
  hash,
  lerp2,
  measure,
  onScreen,
  rootScale,
  rr,
  text,
  W,
} from "../../code/draw.js";
import { lightPool } from "../../code/light.js";
import { COLOR, FONT, GREY, INK, penFont } from "../../code/look.js";
import { clamp, phase, smooth } from "../../code/math.js";
import {
  airplaneIcon,
  controlCenter,
  drawKidWithPhone,
  glassGlare,
  HELD_PHONE,
  inPhone,
  lockScreen,
  phone,
  phoneButtons,
  phoneSize,
  SH,
  SW,
} from "../../code/phone.js";
import { actor, aside, carried, person, stage } from "../../code/stage.js";
import { EV } from "../../code/timing.js";
import { fingerAt, touchDot } from "../../code/touch.js";

const he = person("he", "他", { wears: "hat" });
const hisPhone = actor("phone", "他的手机");
const cake = actor("cake", "纸杯蛋糕", {}, { round: true });
const thought = actor("thought", "他心里的疑问");
const shout = actor("shout", "头上的惊叹号");

/** 拿到眼前的手机，中心在这里 */
const PHONE_AT = [540, 900];

/** 它有多大 */
const PHONE_S = 0.78;

/** 它连边框的宽和高 */
const PHONE_BOX = phoneSize(PHONE_S);

/** 飞行模式按钮在屏幕上的位置 */
const TOGGLE = [128, 228];

/** 手机拿到眼前以后，这个按钮在画面里的位置 */
const TOGGLE_AT = [406, 579];

/** 手电筒按钮在画面里的位置 */
const TORCH_AT = [649, 909];

/** 右手拇指走过的路 [时刻, 屏幕上的 x, y, 按下去多少]：从右上角往下拉，再点亮手电筒 */
const RIGHT_THUMB = [
  [EV.dark, 450, 960, 0.2],
  [EV.swipe - 0.06, 548, 52, 0],
  [EV.swipe, 540, 40, 1],
  [EV.swipe + 0.26, 520, 520, 1],
  [EV.swipe + 0.33, 480, 600, 0],
  [EV.torch - 0.04, 440, 652, 0],
  [EV.torch, 440, 652, 1],
  [EV.torch + 0.14, 440, 652, 1],
  [EV.torch + 0.24, 455, 700, 0],
  [EV.thumbBack, 450, 960, 0.2],
];

/** 左手拇指走过的路，写法一样：关掉飞行模式 */
const LEFT_THUMB = [
  [EV.tap - 0.3, 150, 960, 0.25],
  [EV.tap - 0.16, 150, 262, 0],
  [EV.tap, ...TOGGLE, 1],
  [EV.tap + 0.12, ...TOGGLE, 1],
  [EV.tap + 0.3, 170, 400, 0],
  [EV.flood, 150, 960, 0.25],
];

/** 手机从下面拿上来了多少，0 到 1 */
const lifted = (abs) => easeOut(phase(abs, EV.dark, EV.dark + 0.5));

/** 控制中心拉下来了多少，0 到 1 */
const pulledDown = (abs) => smooth(phase(abs, EV.swipe, EV.swipe + 0.26));

/** 圈住飞行模式按钮的红圈画出了多少，0 到 1 */
const circled = (abs) => phase(abs, EV.snap + 0.16, EV.snap + 0.64);

/** 手机这一刻的高度 */
const phoneY = (abs) => PHONE_AT[1] + (1 - lifted(abs)) * 900;

/** 画手机上的东西 */
const onPhone = (ctx, abs, draw) => hisPhone(ctx, [PHONE_AT[0], phoneY(abs)], PHONE_BOX, draw);

/** 手机发出的光，跟着手机走 */
const phoneLight = (ctx, abs, draw) => aside(() => onPhone(ctx, abs, draw));

/** 手机屏幕里：锁屏、拉下来的控制中心，手指碰到的地方是一个圆点 */
function screen(p, abs, tapped) {
  const status = { time: aq.param("time"), airplane: !tapped };
  const down = pulledDown(abs);
  lockScreen(p, status);
  if (down > 0) {
    const press = tapped ? Math.max(0, 1 - (abs - EV.tap) * 6) : 0;
    const torch = smooth(phase(abs, EV.torch, EV.torch + 0.12));
    p.save();
    p.translate(0, -(1 - down) * SH);
    controlCenter(p, status, !tapped, press, tapped ? 0 : circled(abs), torch);
    p.restore();
  }
  if (tapped && abs < EV.tap + 0.5) {
    const r = phase(abs, EV.tap, EV.tap + 0.5);
    p.save();
    p.globalAlpha = 1 - r;
    p.strokeStyle = "#fff";
    p.lineWidth = 6;
    p.beginPath();
    p.arc(...TOGGLE, 60 + r * 120, 0, Math.PI * 2);
    p.stroke();
    p.restore();
  }
  glassGlare(p, 0);
  touchDot(p, fingerAt(abs, RIGHT_THUMB));
  touchDot(p, fingerAt(abs, LEFT_THUMB));
}

/** 手机背面的手电筒照亮的书桌，和他刚吹灭的蛋糕，蜡烛还冒着一缕烟 */
function torchLight(ctx, abs) {
  const torch = smooth(phase(abs, EV.torch, EV.torch + 0.12));
  if (torch === 0) return;
  const table = (c) => {
    desk(c, 1180);
    cake(c, [850, 1264], [290, 430], (k) => cupcake(k, 850, 1330, 1.1, abs, 0, 1));
  };
  blurred(ctx, onScreen(ctx, 7), table, "torchBg", torch);
  phoneLight(ctx, abs, (c) => glow(c, 540, 1000, 1250, "rgba(225,232,255,0.4)", torch));
}

/** 黑屋子里拿着手机。alive 是 0 到 1：0 是灰的房间，1 是颜色回来以后的房间 */
function phoneInDark(ctx, abs, tapped, alive = 0) {
  const rise = lifted(abs);
  const air = alive > 0.5 ? "150,120,200" : "120,150,255";
  fillBg(ctx, "#03040b");
  phoneLight(ctx, abs, (c) => glow(c, 540, 900, 900, `rgba(${air},0.25)`, rise));
  roomBehind(ctx, abs, alive * rise);
  torchLight(ctx, abs);
  onPhone(ctx, abs, (c) => {
    phoneButtons(c, PHONE_AT[0], phoneY(abs), PHONE_S, 0);
    phone(c, PHONE_AT[0], phoneY(abs), PHONE_S, 0, (p) => screen(p, abs, tapped));
  });
}

/**
 * 镜头对着手机的哪里 [x, y, 放大多少]：先跟到手电筒按钮，再猛地凑近飞行模式，慢慢推；关掉以后退回来。
 * 推近的时候，对着的那一点在画面上不动：最后对着飞行模式按钮，所以颜色从 TOGGLE_AT 散开正好。
 */
function closerLook(abs, tapped) {
  const drift = easeInOut(phase(abs, EV.swipe + 0.26, EV.torch));
  const snap = easeOut(phase(abs, EV.snap, EV.snap + 0.16));
  const creep = easeInOut(phase(abs, EV.snap + 0.16, EV.snap + 0.7));
  const [x, y] = lerp2(lerp2(PHONE_AT, TORCH_AT, drift), TOGGLE_AT, snap);
  let zoom = 1 + 0.15 * drift + 0.4 * snap + 0.2 * creep;
  if (tapped) zoom -= 0.75 * smooth(phase(abs, EV.tap + 0.1, EV.tap + 0.5));
  return [x, y, zoom];
}

/** 灰的画面里只有飞行模式按钮是橙色的，外面一个红圈 */
function orangeToggle(ctx, abs) {
  const down = pulledDown(abs);
  if (down <= 0.02) return;
  const ring = circled(abs);
  const draw = (p) => {
    // 控制中心拉下来的路上，按钮还在屏幕上边外面
    rr(p, 0, 0, SW, SH, 70);
    p.clip();
    p.translate(TOGGLE[0], TOGGLE[1] - (1 - down) * SH);
    glow(p, 0, 0, 130, "rgba(255,159,10,0.5)");
    p.fillStyle = COLOR.orange;
    p.beginPath();
    p.arc(0, 0, 54, 0, Math.PI * 2);
    p.fill();
    airplaneIcon(p, 0, 0, 58, "#fff");
    if (ring <= 0) return;
    p.strokeStyle = COLOR.red;
    p.lineWidth = 8;
    p.beginPath();
    p.ellipse(0, 0, 116 * 0.66, 116 * 0.62, -0.1, 0, Math.PI * 2 * clamp(ring * 1.3));
    p.stroke();
  };
  onPhone(ctx, abs, (c) => inPhone(c, PHONE_AT[0], phoneY(abs), PHONE_S, 0, draw));
}

/** 他心里冒出来的疑问，写在按钮下面 */
function thoughtWords(ctx, abs) {
  const words = aq.param("thought");
  const alpha = smooth(phase(abs, EV.snap + 0.38, EV.snap + 0.62));
  if (words === "" || alpha === 0) return;
  const font = penFont(words);
  const size = fit(ctx, words, 84, 880, font);
  const box = [measure(ctx, words, size, font) + 24, size * 1.4];
  thought(ctx, [600, 800], box, (c) => {
    c.save();
    c.globalAlpha = alpha;
    c.translate(600, 800);
    c.rotate(-0.06);
    text(c, words, 0, 0, { size, font, fill: "#fff", stroke: INK, lw: 12 });
    c.restore();
  });
}

/** 从 (x, y) 散开、半径是 r 的一圈暖光，边上分出红黄蓝三道，走得越远越淡。gone 是散开了多少，0 到 1 */
function colourRing(ctx, x, y, r, gone) {
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  const band = ctx.createRadialGradient(x, y, Math.max(0, r - 180), x, y, r + 24);
  band.addColorStop(0, "rgba(255,214,150,0)");
  band.addColorStop(0.86, `rgba(255,214,150,${(0.4 * (1 - gone)).toFixed(3)})`);
  band.addColorStop(1, "rgba(255,214,150,0)");
  ctx.fillStyle = band;
  ctx.fillRect(-60, -60, W + 120, H + 120);
  for (const [apart, rgb] of [
    [12, "255,90,130"],
    [0, "255,236,160"],
    [-12, "90,205,255"],
  ]) {
    ctx.strokeStyle = `rgba(${rgb},${(0.85 * (1 - gone)).toFixed(3)})`;
    ctx.lineWidth = 7 * (1 - gone) + 2;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(1, r + apart * (1 + 2 * gone)), 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

/** 光圈经过的地方留下的星星点点，闪一下就灭 */
function sparks(ctx, x, y, abs) {
  const colors = ["255,214,140", "255,150,195", "150,215,255", "255,255,240"];
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 48; i++) {
    const a = hash(i * 3.7) * Math.PI * 2,
      far = 70 + hash(i * 5.3) * 1250;
    const born = EV.tap + 0.02 + 0.48 * Math.cbrt((far - 40) / 2300);
    const life = phase(abs, born, born + 0.5);
    if (life <= 0 || life >= 1) continue;
    const sx = x + Math.cos(a) * (far + 50 * life),
      sy = y + Math.sin(a) * (far + 50 * life);
    const alpha = Math.sin(Math.PI * life),
      size = 5 + 9 * hash(i * 7.9);
    const rgb = colors[i % 4];
    glow(ctx, sx, sy, size * 3, `rgba(${rgb},${(0.5 * alpha).toFixed(3)})`);
    ctx.fillStyle = `rgba(${rgb},${alpha.toFixed(3)})`;
    ctx.fillRect(sx - size, sy - 1, size * 2, 2);
    ctx.fillRect(sx - 1, sy - size, 2, size * 2);
  }
  ctx.restore();
}

/** 飞行模式按钮这一刻在画面的哪里：手机挪开了就跟着手机。view 摆镜头，dx、dy 是镜头晃了多少 */
function toggleOnScreen(ctx, view, dx, dy) {
  if (!hisPhone.moved()) return [TOGGLE_AT[0] + dx, TOGGLE_AT[1] + dy];
  ctx.save();
  view(ctx);
  const [x, y] = carried(ctx, hisPhone, PHONE_AT, TOGGLE_AT);
  const at = ctx.getTransform().transformPoint({ x, y });
  ctx.restore();
  return [at.x / rootScale(), at.y / rootScale()];
}

/** 他点亮手电筒，看见飞行模式开着；关掉它，颜色一圈圈散开，房间亮起来 */
function discover(ctx, abs) {
  const tapped = abs >= EV.tap;
  const [x, y, zoom] = closerLook(abs, tapped);
  // 镜头凑近按钮时顿一下
  const jolt = Math.sin(Math.PI * phase(abs, EV.snap, EV.snap + 0.22)) * 10;
  const [hx, hy, hr] = handheld(abs, 5, 12);
  const dx = hx + jolt,
    dy = hy - jolt * 0.6;
  const view = (c) => camera(c, x, y, zoom, hr, dx, dy);
  const scene = (c, alive) => {
    c.save();
    view(c);
    phoneInDark(c, abs, tapped, alive);
    c.restore();
  };
  if (!tapped) {
    grade(ctx, GREY, (c) => scene(c, 0));
    ctx.save();
    view(ctx);
    orangeToggle(ctx, abs);
    ctx.restore();
    thoughtWords(ctx, abs);
    return;
  }
  const gone = easeIn(phase(abs, EV.tap + 0.02, EV.tap + 0.5));
  const r = 40 + 2300 * gone;
  const [ox, oy] = toggleOnScreen(ctx, view, dx, dy);
  if (gone < 1) grade(ctx, GREY, (c) => scene(c, 0));
  ctx.save();
  ctx.beginPath();
  ctx.arc(ox, oy, r, 0, Math.PI * 2);
  ctx.clip();
  scene(ctx, 1);
  ctx.restore();
  if (gone < 1) colourRing(ctx, ox, oy, r, gone);
  sparks(ctx, ox, oy, abs);
  flash(ctx, 0.2 * (1 - phase(abs, EV.tap, EV.tap + 0.25)), "#fff2d8");
}

/** 他拿着手机的近景，头的中心在这里 */
const HIS_HEAD = [540, 800];

/** 近景里他有多大 */
const HIS_SIZE = 1.2;

/** 屏幕照亮的一圈，中心比手机低一点 */
const SCREEN_LIGHT = [540, 1200];

/** draw 画的跟着他走。平时画面下边挡着他的腿，挪开了才看得见全身 */
const asHim = (ctx, draw) => he(ctx, HIS_HEAD, HIS_SIZE, draw, 480, 850);

/** 他从屏幕上看见了，瞪大眼睛。返回屏幕照亮的一圈的中心 */
function startled(ctx) {
  const pose = he.mood({
    body: he.moved() ? "full" : "bust",
    hat: true,
    eyes: "wide",
    mouth: "o",
    look: [0, 0.6],
  });
  let light = SCREEN_LIGHT;
  const outer = ctx.getTransform().inverse();
  asHim(ctx, (c) => {
    drawKidWithPhone(c, ...HIS_HEAD, HIS_SIZE, pose, hisPhone, 1);
    if (!he.moved() && !hisPhone.moved()) return;
    const [dx, dy] = HELD_PHONE.at;
    const middle = [HIS_HEAD[0] + dx * HIS_SIZE, HIS_HEAD[1] + dy * HIS_SIZE];
    const [x, y] = carried(c, hisPhone, middle, SCREEN_LIGHT);
    const at = outer.multiply(c.getTransform()).transformPoint({ x, y });
    light = [at.x, at.y];
  });
  return light;
}

/** 惊叹号的位置，在他的帽子右边；字多了往右挪一点，不压住帽子 */
const SHOUT_AT = [800, 420];

/** 惊叹号用马克笔的字体，它没有的字用圆体 */
const SHOUT_FONT = `${FONT.marker}, ${FONT.cn}`;

/** 他头上弹出来的惊叹号。pop 是弹出来多大，1 是正好 */
function shoutWords(ctx, pop) {
  const words = aq.param("shout");
  if (words === "") return;
  const size = fit(ctx, words, 150, 380, SHOUT_FONT);
  const wide = measure(ctx, words, size, SHOUT_FONT);
  const at = [Math.max(SHOUT_AT[0], 670 + wide / 2), SHOUT_AT[1]];
  asHim(ctx, (c) =>
    shout(c, at, [wide + 30, size * 1.2], (k) => {
      k.save();
      k.translate(...at);
      k.scale(pop, pop);
      text(k, words, 0, 0, { size, font: SHOUT_FONT, fill: "#ffe45c", stroke: INK, lw: 14 });
      k.restore();
    }),
  );
}

/** 手机的光照着他的脸：他愣住了 */
function hisFace(ctx, abs) {
  const pop = backOut(phase(abs, EV.face[0], EV.face[0] + 0.18));
  const [hx, hy, hr] = handheld(abs, 8, 11);
  grade(ctx, GREY, (c) => {
    fillBg(c, "#03040b");
    c.save();
    camera(c, 540, 820, 1.08 + 0.05 * pop, hr, hx, hy);
    const [x, y] = startled(c);
    lightPool(c, x, y, 900, 0.8, "rgba(140,170,255,0.25)");
    c.restore();
  });
  shoutWords(ctx, pop);
}

stage(EV.dark, (ctx, abs) => {
  if (abs >= EV.face[0] && abs < EV.face[1]) hisFace(ctx, abs);
  else discover(ctx, abs);
  bloom(ctx, 0.3);
});
