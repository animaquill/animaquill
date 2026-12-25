// 她把手机举到脸旁边给他看：锁屏是偷画的他。然后她在自己脸上也画了一片枫叶。
import {
  backOut,
  bloom,
  bokehDisc,
  camera,
  easeInOut,
  fit,
  glow,
  handheld,
  inkLine,
  oval,
  paint,
  poly,
  rbox,
  shaded,
  text,
} from "../../code/draw.js";
import { drawKid } from "../../code/kid.js";
import { vignette } from "../../code/lens.js";
import { FONT, HER, INK } from "../../code/look.js";
import { HER_MARK, markPoint } from "../../code/marks.js";
import { phase, smooth } from "../../code/math.js";
import { LOCK_SCREEN_PAGE, sketchPage } from "../../code/pages.js";
import { drawPhone, PHONE_SIZE, SH, SW } from "../../code/phoneui.js";
import { actor, carried, person, stage } from "../../code/stage.js";
import { mapleLeaf } from "../../code/story.js";
import { backlit, herBackground } from "../../code/sunset.js";
import { EV } from "../../code/timing.js";

const she = person("she", "她", { who: "girl" });
const phone = actor("phone", "她的手机");

/** 她在这两个镜头里都一样的地方 */
const GIRL = {
  who: "girl",
  body: "full",
  legs: "stand",
  arms: "custom",
  shapeR: "hidden",
  brows: "flat",
  mouth: "smile",
};

const RED = "#e2483f";

/** 手上的阴影 */
const PALM = "rgba(196,150,96,0.35)";

/** 她身后低低的太阳：一团光和几个光斑，中心在 x, y */
function lowSun(ctx, x, y, a) {
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  glow(ctx, x, y, 340, `rgba(255,210,150,${(0.35 * a).toFixed(3)})`);
  for (const [k, r, alpha] of [
    [0.35, 42, 0.1],
    [0.6, 26, 0.09],
    [0.9, 64, 0.07],
  ])
    bokehDisc(ctx, x + (540 - x) * k * 2, y + (900 - y) * k * 2, r, "255,220,170", alpha * a);
  ctx.restore();
}

/** 锁屏：壁纸是她画的他，脸上一片红枫叶，上面是时间 */
function lockScreen(c) {
  c.fillStyle = "#f4ecdc";
  c.fillRect(0, 0, SW, SH);
  c.save();
  c.translate(0, 330);
  sketchPage(c, LOCK_SCREEN_PAGE);
  c.restore();
  const shade = c.createLinearGradient(0, 0, 0, 420);
  shade.addColorStop(0, "rgba(40,30,40,0.42)");
  shade.addColorStop(1, "rgba(40,30,40,0)");
  c.fillStyle = shade;
  c.fillRect(0, 0, SW, 420);
  // 小锁
  c.strokeStyle = "#fff";
  c.lineWidth = 5;
  c.beginPath();
  c.arc(300, 92, 13, Math.PI, 0);
  c.stroke();
  const block = (x, y, w, h, r, color = "#fff") => {
    c.fillStyle = color;
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    c.fill();
  };
  const dot = (x, y, r, color) => {
    c.fillStyle = color;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  };
  block(282, 92, 36, 28, 6);
  const time = aq.param("time");
  const size = fit(c, time, 150, SW - 60, FONT.ui, 700);
  text(c, time, 300, 228, { size, font: FONT.ui, weight: 700, fill: "#fff", shadow: 12 });
  // 手电和相机两个按钮，最下面一条横杠
  for (const x of [96, 504]) dot(x, 1168, 46, "rgba(40,34,44,0.42)");
  block(84, 1146, 24, 40, 6);
  block(484, 1154, 40, 30, 6);
  dot(504, 1169, 8, "rgba(40,34,44,0.5)");
  block(210, 1244, 180, 10, 5, "rgba(60,50,60,0.7)");
}

/** 举手机时她的头在这里、有多大 */
const BESIDE = [420, 760];

const BESIDE_S = 1.9;

/** 手机举在她脸旁边；0, 0 是她的头，单位和 drawKid 一样。PHONE_K 是手机屏幕的一个单位有多大 */
const PHONE_AT = [222, 30];

const PHONE_K = 0.2;

/** 从下面握着手机的手，手机的中心在 x, y */
function holdingHand(c, x, y) {
  shaded(
    c,
    () => oval(c, x + 8, y + 124, 30, 28, 9580, 0.8),
    HER.skin,
    () => {
      oval(c, x + 20, y + 138, 24, 18, 9581, 0.6);
      paint(c, PALM, null);
    },
    INK,
    4.5,
  );
  for (const dy of [-8, 6]) {
    const finger = [
      [x - 12, y + 124 + dy],
      [x + 4, y + 126 + dy],
    ];
    inkLine(c, finger, 9582 + dy, 2.2, "#c99f75");
  }
}

/** 她眯着眼，把手机举到脸旁边给他看；镜头推过去，直到锁屏占满画面 */
function showPhone(ctx, abs) {
  const up = backOut(phase(abs, EV.lock, EV.lock + 0.24));
  const push = easeInOut(phase(abs, EV.lock + 0.5, EV.lock + 1.1));
  herBackground(ctx, abs, 1.8 + 0.5 * push, "bgLock");
  lowSun(ctx, 860, 760, 0.7 * (1 - push));
  const [hx, hy, hr] = handheld(abs, 2.2, 77).map((v) => v * (1 - 0.7 * push));
  const [x, y] = BESIDE,
    s = BESIDE_S;
  const lift = 170 * (1 - up);
  const at = [PHONE_AT[0], PHONE_AT[1] + lift];
  const pose = she.mood({
    ...GIRL,
    eyes: "happy",
    blush: 0.95,
    look: [-0.3, 0.2],
    tilt: 0.08 + 0.02 * Math.sin(abs * 7),
    turn: -0.1,
  });
  /** 她的胳膊伸到手机下面：手机挪到哪里，就伸到哪里 */
  const armTo = (c) => {
    const wrist = [at[0] - 4, at[1] + 120];
    const now = carried(c, phone, at, wrist, s);
    const elbow = [176, 300 + 0.4 * lift];
    return {
      elbowR: elbow.map((v, i) => v + 0.4 * (now[i] - wrist[i])),
      handR: now,
    };
  };
  const phoneAt = [x + at[0] * s, y + at[1] * s];
  ctx.save();
  camera(
    ctx,
    phoneAt[0],
    phoneAt[1],
    1 + (2.6 - 1) * push,
    hr,
    hx + (540 - phoneAt[0]) * push,
    hy + (900 - phoneAt[1]) * push,
  );
  she(
    ctx,
    BESIDE,
    s,
    (c) => {
      const drawHer = (k) => drawKid(k, x, y, s, { ...pose, ...armTo(k) });
      drawHer(c);
      backlit(c, drawHer, "showPhone", 0.7, 0.14);
      const k = PHONE_K * s;
      // 手机有一点歪，下面还有握着它的手
      const [w, h] = PHONE_SIZE.map((each) => (each * k) / 2);
      phone(c, phoneAt, [-w - 15, -h - 7, w + 15, h + 39], (p) => {
        drawPhone(p, ...phoneAt, k, -0.06, lockScreen);
        p.save();
        p.translate(x, y);
        p.scale(s, s);
        holdingHand(p, ...at);
        p.restore();
      });
    },
    [-185, -165, 240, 600],
  );
  ctx.restore();
}

/** 画枫叶时她的头在这里、有多大 */
const DRAWING = [500, 760];

const DRAWING_S = 2.0;

/** 记号笔和枫叶的大小 */
const PEN_K = DRAWING_S / 1.55;

/** 记号笔斜着的角度 */
const PEN_ROT = -0.75;

/** 她手里的红色记号笔，笔尖在 tip */
function marker(c, tip) {
  c.save();
  c.translate(...tip);
  c.rotate(PEN_ROT);
  c.scale(PEN_K, PEN_K);
  shaded(
    c,
    () => rbox(c, -4, -12, 210, 26, 12, 9591, 0.6),
    RED,
    () => {
      c.fillStyle = "rgba(255,255,255,0.25)";
      c.fillRect(10, -10, 190, 6);
    },
    INK,
    4,
  );
  const nib = [
    [-4, -9],
    [-22, -2],
    [-4, 9],
  ];
  poly(c, nib, 9592, 0.3);
  paint(c, "#b8322c", INK, 3);
  shaded(
    c,
    () => oval(c, 120, 4, 38, 36, 9593, 0.8),
    HER.skin,
    () => {
      oval(c, 134, 18, 28, 22, 9594, 0.6);
      paint(c, PALM, null);
    },
    INK,
    4.5,
  );
  c.restore();
}

/** 她在自己脸上和他胎记一样的地方画一片小枫叶，画完把笔放下，笑了 */
function herLeaf(ctx, abs) {
  herBackground(ctx, abs, 2.0, "bgLeaf");
  const t0 = EV.herLeaf;
  const drawn = phase(abs, t0 + 0.15, t0 + 0.95);
  const done = abs > t0 + 1.0;
  const [hx, hy, hr] = handheld(abs, 2, 79);
  const [x, y] = DRAWING,
    s = DRAWING_S;
  const tilt = done ? -0.06 : 0.04;
  const [lx, ly] = markPoint(x, y, s, { tilt }, HER_MARK);
  // 笔尖抖着画，画完挪开
  const away = smooth(phase(abs, t0 + 1.0, t0 + 1.3));
  const wobble = drawn > 0 && drawn < 1 ? Math.sin(abs * 28) * 10 : 0;
  const tip = [lx + 26 * PEN_K + wobble + 180 * away, ly + 10 * PEN_K + 340 * away];
  const hand = [
    tip[0] + PEN_K * (120 * Math.cos(PEN_ROT) - 4 * Math.sin(PEN_ROT)),
    tip[1] + PEN_K * (120 * Math.sin(PEN_ROT) + 4 * Math.cos(PEN_ROT)),
  ];
  const pose = she.mood({
    ...GIRL,
    elbowR: [172, 300 - 40 * (1 - away)],
    handR: [(hand[0] - x) / s, (hand[1] - y) / s],
    eyes: done ? "happy" : "open",
    look: [-0.35, 0],
    blush: 0.4,
    tilt,
  });
  ctx.save();
  camera(ctx, x, y, 1 + 0.05 * smooth(phase(abs, t0, EV.laugh)), hr, hx, hy);
  she(
    ctx,
    DRAWING,
    s,
    (c) => {
      const drawHer = (k) => drawKid(k, x, y, s, pose);
      drawHer(c);
      backlit(c, drawHer, "herLeaf", 0.75, 0.12);
      mapleLeaf(c, lx, ly, 52 * PEN_K, -0.3 + tilt, 9590, drawn, RED, 3.5 * PEN_K);
      marker(c, tip);
    },
    [-185, -165, Math.max(185, (tip[0] - x) / s + 100), 570],
  );
  ctx.restore();
  lowSun(ctx, 880, 980, 0.8);
}

stage(EV.lock, (ctx, abs) => {
  if (abs < EV.herLeaf) showPhone(ctx, abs);
  else herLeaf(ctx, abs);
  bloom(ctx, 0.22, 26, 2.6);
  vignette(ctx, 0.3);
});
