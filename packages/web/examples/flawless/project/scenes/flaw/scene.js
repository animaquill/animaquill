// 他的脸。鼓点进来，镜头冲到脸颊的胎记上，红笔圈出「瑕疵」。
import {
  blinkEyes,
  bloom,
  blurred,
  bokehDisc,
  camera,
  easeInOut,
  easeOut,
  figureMask,
  flash,
  grade,
  H,
  handheld,
  hash,
  onFigure,
  rimLight,
  shake,
  W,
  zoomBlur,
} from "../../code/draw.js";
import { drawKid } from "../../code/kid.js";
import { vignette } from "../../code/lens.js";
import { phase, smooth } from "../../code/math.js";
import { hallwayNight } from "../../code/sets.js";
import { actor, person, stage } from "../../code/stage.js";
import {
  birthmark,
  layNote,
  MARK_AT,
  penHeart,
  penRing,
  px,
  redArrow,
  redNote,
  toDesign,
} from "../../code/story.js";
import { EV } from "../../code/timing.js";

const he = person("he", "他");
const note = actor("note", "红笔字");

/** 近景里他的脸：上面留给标题，下面留给字幕 */
const NEAR = [540, 900];

const NEAR_S = 2.3;

/** 从这一刻起，镜头冲进胎记 */
const RUSH = 3.95;

/** 特写里胎记停在画面的这里，脸有这么大 */
const MARK = [560, 900];

const CLOSE_S = 4;

const PEN = "#ff3b3b";

/** 红笔字多大；最多多宽、多高：上面到标题为止，左边不碰到他的眼睛 */
const NOTE_SIZE = 150;

const NOTE_ROOM = [460, 154];

/** 红笔字写到画面的这里为止 */
const NOTE_RIGHT = 1060;

/** 他这一刻的姿势：低着眼不看镜头，被圈住时缩一下。body 是画半身还是全身 */
function facePose(abs, body) {
  const flinch = smooth(phase(abs, EV.flaw, EV.flaw + 0.22));
  const hit = abs > EV.flaw && abs < EV.flaw + 0.32;
  return {
    body,
    legs: "stand",
    eyes: hit ? "shut" : abs > EV.flaw ? "sad" : blinkEyes(abs, 6, "sad"),
    look: [-0.5 - 0.25 * flinch, 0.75],
    brows: abs > EV.flaw ? "worried" : "sad",
    mouth: abs > EV.flaw ? "bite" : "flat",
    tilt: -0.04 - 0.05 * flinch,
    turn: -0.12 - 0.16 * flinch,
    headY: Math.sin(abs * 2.1) * 3 + 6 * flinch,
    arms: "pockets",
  };
}

/** 他站在 at、大小是 s、姿势是 p 时，胎记中心在画面的哪里 */
function markOn(at, s, p) {
  const lx = MARK_AT[0] + (p.turn ?? 0) * 14,
    ly = MARK_AT[1];
  const t = p.tilt ?? 0;
  return [
    at[0] + s * ((p.headX ?? 0) + lx * Math.cos(t) - ly * Math.sin(t)),
    at[1] + s * ((p.headY ?? 0) + lx * Math.sin(t) + ly * Math.cos(t)),
  ];
}

/** 走廊里的他：左边是暖的灯，右边是窗外冷的月光 */
function litFace(ctx, at, s, pose, key) {
  he(
    ctx,
    at,
    s,
    (c) => {
      const drawHim = (k) => drawKid(k, at[0], at[1], s, pose);
      drawHim(c);
      birthmark(c, at[0], at[1], s, pose);
      const mask = figureMask(c, drawHim, key);
      const wash = (from, to, stops) => (k) => {
        const g = k.createLinearGradient(at[0] + from * s, 0, at[0] + to * s, 0);
        for (const [offset, color] of stops) g.addColorStop(offset, color);
        k.fillStyle = g;
        k.fillRect(-2000, -2000, W + 4000, H + 4000);
      };
      const lamp = [
        [0, "rgba(255,176,104,0.34)"],
        [0.5, "rgba(255,176,104,0.06)"],
        [1, "rgba(255,176,104,0)"],
      ];
      const night = [
        [0, "rgba(12,16,40,0)"],
        [1, "rgba(12,16,40,0.36)"],
      ];
      onFigure(c, mask, wash(-150, 160, lamp), "screen");
      onFigure(c, mask, wash(-70, 200, night));
      rimLight(c, mask, 1, -0.2, 6, "rgb(200,226,255)", 0.62, "lighter", 6.5);
      rimLight(c, mask, -1, -0.35, 5, "rgb(255,200,140)", 0.34, "lighter", 6.5);
    },
    430,
  );
}

/** 跟着他的头动：draw 里的 0, 0 是脸的中心，单位和 drawKid 一样 */
function onHead(ctx, at, s, pose, draw) {
  he(ctx, at, s, (c) => {
    c.save();
    c.translate(at[0], at[1]);
    c.scale(s, s);
    c.translate(pose.headX ?? 0, pose.headY ?? 0);
    c.rotate(pose.tilt ?? 0);
    draw(c);
    c.restore();
  });
}

/** 窗外的灯和月亮，虚成一个个光斑：x、y、半径、颜色、深浅 */
const LIGHTS = [
  [752, 1010, 20, "255,200,120", 0.32],
  [806, 962, 15, "255,222,160", 0.28],
  [858, 1040, 24, "255,186,110", 0.3],
  [918, 995, 17, "255,232,184", 0.26],
  [972, 1052, 21, "205,222,255", 0.24],
  [907, 582, 46, "232,238,255", 0.22],
];

/** 从白光里推近，绕着他走一点；最后冲进胎记 */
function near(ctx, abs) {
  const pose = he.mood(facePose(abs, "full"));
  const mark = markOn(NEAR, NEAR_S, pose);
  const arrive = easeOut(phase(abs, EV.face, EV.face + 0.45));
  const drift = easeInOut(phase(abs, EV.face, EV.flaw));
  const r = phase(abs, RUSH, EV.flaw);
  const rush = r * r * r;
  const z = (0.9 + 0.1 * arrive + 0.05 * drift) * (1 + 0.75 * rush);
  const [hx, hy, hr] = handheld(abs, 3, 21);
  // 冲的时候把胎记带到特写里停的位置，两个镜头就接上了
  const tx = mark[0] + (MARK[0] - mark[0]) * rush + hx,
    ty = mark[1] + (MARK[1] - mark[1]) * rush + hy;
  const draw = (c) => {
    // 背后的墙虚着，和他反方向移
    c.save();
    camera(
      c,
      mark[0],
      mark[1],
      1 + (z - 1) * 0.6,
      hr * 0.6 + 0.015 - 0.03 * drift,
      tx - mark[0] + 70 - 140 * drift,
      ty - mark[1],
    );
    camera(c, 600, 900, 1.45, 0, -60, 0);
    blurred(c, 5, (k) => hallwayNight(k, abs), "hallBg");
    c.save();
    c.globalCompositeOperation = "screen";
    for (const [x, y, br, rgb, a] of LIGHTS)
      bokehDisc(c, x, y, br, rgb, a * (0.85 + 0.15 * Math.sin(abs * 2 + x)));
    c.restore();
    c.restore();
    c.save();
    camera(c, mark[0], mark[1], z, hr - 0.01 + 0.02 * drift, tx - mark[0], ty - mark[1]);
    litFace(c, NEAR, NEAR_S, pose, "near");
    // 鼻子和两只眼睛旁边各冒出一颗红笔画的心，先鼻子，后眼睛
    onHead(c, NEAR, NEAR_S, pose, (k) => {
      const fx = (pose.turn ?? 0) * 20;
      const heart = (x, y, at, seed, size) => {
        const bobY = Math.sin((abs - at) * 6 + seed) * 3;
        penHeart(k, x, y + bobY, size, phase(abs, at, at + 0.22), seed);
      };
      heart(-30 + fx * 1.2, 80, EV.nose, 7401, 40);
      heart(-104 + fx, 12, EV.eyes, 7411, 38);
      heart(100 + fx, 4, EV.eyes + 0.06, 7421, 38);
    });
    c.restore();
  };
  const blur = 0.1 * Math.pow(1 - phase(abs, EV.face, EV.face + 0.22), 2) + 0.24 * rush;
  zoomBlur(ctx, draw, tx, ty, blur, "rush");
  flash(ctx, 0.94 * (1 - smooth(phase(abs, EV.face, EV.face + 0.32))), "#fff7ec");
}

/** 砸下来那一下的速度线，从画面四周指向 cx, cy */
function impactLines(ctx, cx, cy, k, abs) {
  if (k <= 0.01) return;
  const f = Math.floor(abs * 24);
  ctx.save();
  ctx.fillStyle = `rgba(236,244,255,${(0.7 * k).toFixed(3)})`;
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2 + (hash(i * 7.1 + f) - 0.5) * 0.1;
    const r0 = 600 + hash(i * 3.3 + f * 1.7) * 300;
    const w = (5 + hash(i * 5.7) * 9) / 1600;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a + w) * 1600, cy + Math.sin(a + w) * 1600);
    ctx.lineTo(cx + Math.cos(a - w) * 1600, cy + Math.sin(a - w) * 1600);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/** 鼓点：胎记撑满画面，颜色褪掉，只有红笔还是红的 */
function close(ctx, abs) {
  const pose = he.mood(facePose(abs, "bust"));
  // 他缩了一下以后，胎记正好停在 MARK
  const m0 = markOn([0, 0], CLOSE_S, facePose(EV.flaw + 0.4, "bust"));
  const at = [MARK[0] - m0[0], MARK[1] - m0[1]];
  const k = phase(abs, EV.flaw, EV.flaw + 0.26);
  const z =
    (0.8 + 0.2 * easeOut(k)) * (1 + 0.04 * easeInOut(phase(abs, EV.flaw + 0.26, EV.classroom)));
  const [hx, hy, hr] = handheld(abs, 3, 41);
  const [jx, jy] = shake(abs, 12 * Math.exp(-(abs - EV.flaw) * 8), 5);
  const sat = 1 - 0.62 * smooth(phase(abs, EV.flaw, EV.flaw + 0.2));
  const view = (c) => camera(c, MARK[0], MARK[1], z, hr, hx + jx, hy + jy);
  const draw = (c) => {
    grade(
      c,
      sat,
      (g) => {
        g.save();
        view(g);
        // 背后是窗，虚得看不清
        g.save();
        camera(g, 864, 780, 1.8, 0, 36, 0);
        blurred(g, 9, (b) => hallwayNight(b, abs), "windowBg");
        g.restore();
        litFace(g, at, CLOSE_S, pose, "close");
        g.restore();
      },
      "drained",
    );
    // 红笔圈住胎记，跟着他的头
    let ringTop;
    c.save();
    view(c);
    onHead(c, at, CLOSE_S, pose, (h) => {
      const mx = MARK_AT[0] + (pose.turn ?? 0) * 14,
        my = MARK_AT[1];
      const drawn = phase(abs, EV.flaw + 0.02, EV.flaw + 0.16);
      penRing(h, mx, my, 60, 47, drawn, 7430, PEN, px(h, 21), 0.3);
      ringTop = toDesign(h, mx + 30, my - 52);
    });
    c.restore();
    impactLines(c, MARK[0], MARK[1], 1 - phase(abs, EV.flaw, EV.flaw + 0.36), abs);
    // 圈上面的字，一个箭头指下来
    const lx = Math.min(ringTop[0] - 40, 1040 - 300),
      ly = Math.max(520, ringTop[1] - 190);
    const words = aq.param("note");
    if (!words.trim()) return;
    const made = layNote(c, words, NOTE_SIZE, NOTE_ROOM);
    const { size, wide, high } = made;
    const left = Math.min(lx, NOTE_RIGHT - wide),
      bottom = ly + NOTE_SIZE / 2;
    note(c, [left + wide / 2, bottom - high / 2], [wide + 40, high + size * 0.3], (n) => {
      const pointed = phase(abs, EV.flaw + 0.08, EV.flaw + 0.26);
      const tip = [ringTop[0] - 4, ringTop[1] + 4];
      const from = [left + Math.min(100, made.last / 2), bottom - 5];
      redArrow(n, from, tip, pointed, 7440, PEN, 10);
      const written = phase(abs, EV.flaw + 0.14, EV.flaw + 0.42);
      redNote(n, made, left, bottom, written, -0.08);
    });
  };
  const crash = 0.2 * Math.pow(1 - phase(abs, EV.flaw, EV.flaw + 0.2), 2);
  zoomBlur(ctx, draw, MARK[0], MARK[1], crash, "crash");
  flash(ctx, 0.34 * Math.exp(-(abs - EV.flaw) * 12), "#dfefff");
}

stage(EV.face, (ctx, abs) => {
  if (abs < EV.flaw) {
    near(ctx, abs);
    bloom(ctx, 0.2, 22, 2.6);
  } else {
    close(ctx, abs);
    bloom(ctx, 0.12, 22, 2.8);
  }
  vignette(ctx, 0.42);
});
