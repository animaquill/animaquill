// 他转身就跑，朝着镜头冲过来。她在后面喊住他：黑猫！
import {
  backOut,
  blob,
  bloom,
  blurred,
  camera,
  easeIn,
  fit,
  flash,
  groundShadow,
  handheld,
  inkLine,
  measure,
  oval,
  paint,
  text,
} from "../../code/draw.js";
import { drawKid } from "../../code/kid.js";
import { vignette } from "../../code/lens.js";
import { FONT, INK } from "../../code/look.js";
import { clamp, phase, smooth } from "../../code/math.js";
import { backpack, charmSwing, HER_AT, HER_S, ROOF, roofLight, rooftop } from "../../code/roof.js";
import { actor, person, stage } from "../../code/stage.js";
import { disguise, toDesign } from "../../code/story.js";
import { backlit, focusLines } from "../../code/sunset.js";
import { beatAt, EV } from "../../code/timing.js";

const he = person("he", "他");
const she = person("she", "她", { who: "girl" });
const bag = actor("bag", "她的书包");
const bubble = actor("bubble", "气泡");

/** 手柄的框：站着的全身 */
const STANDING = 850;

/** 他的伪装：帽子、口罩，墨镜滑到了鼻梁下面 */
const FULL = { cap: 1, mask: 1, shades: 1, shadesY: 34 };

const GIRL = { who: "girl" };

/** 先是远景：他的脚从这里跑到画面左边外面 */
const RUN_FROM = [470, 1215];

const RUN_TO = [-230, 1345];

/** 从这一刻起，镜头换到楼梯间门口，他正面冲过来 */
const CHARGE = beatAt(57.5);

/** 跑的时候身子往门那边倾多少（弧度） */
const RUN_LEAN = -0.08;

/** a 到 b 之间，走到 k 成的数 */
const lerp = (a, b, k) => a + (b - a) * k;

/** 正面跑步的一只胳膊，返回 [手肘, 手腕]，单位和 drawKid 一样。side 是 1 右、-1 左。f 从 0 到 1，手从胯边摆到胸前。
 *  手肘贴着身子，前臂朝镜头的时候看起来短一点 */
function runArm(f, side) {
  const ex = lerp(142, 126, f) + 10 * Math.sin(Math.PI * f),
    ey = lerp(298, 302, f);
  const ang = lerp(1.43, 3.82, f);
  const len = lerp(96, 88, f) - 22 * Math.sin(Math.PI * f);
  const w = [ex + Math.cos(ang) * len, ey + Math.sin(ang) * len];
  return [
    [side * ex, ey],
    [side * w[0], w[1]],
  ];
}

/** 跑到 ph 这一步时的两只胳膊，和腿反着摆。shape 是手的样子 */
function runArms(ph, shape) {
  const c = Math.sin(ph);
  const [eL, wL] = runArm((1 - c) / 2, -1);
  const [eR, wR] = runArm((1 + c) / 2, 1);
  return {
    arms: "custom",
    elbowL: eL,
    handL: wL,
    elbowR: eR,
    handR: wR,
    shapeL: shape,
    shapeR: shape,
  };
}

/** draw 画的人以脚为中心倾斜 lean（弧度） */
function leaning(ctx, foot, lean, draw) {
  ctx.save();
  ctx.translate(foot[0], foot[1]);
  ctx.rotate(lean);
  ctx.translate(-foot[0], -foot[1]);
  draw();
  ctx.restore();
}

/** 远景里他这一刻的脚、大小、姿势，和跑起来腾空的高度 */
function runner(abs) {
  const t = abs - EV.run;
  const k = easeIn(clamp((t - 0.22) / (CHARGE - EV.run - 0.22)));
  const foot = [
    RUN_FROM[0] + (RUN_TO[0] - RUN_FROM[0]) * k,
    RUN_FROM[1] + (RUN_TO[1] - RUN_FROM[1]) * k,
  ];
  const s = 0.5 + 0.2 * k;
  const ph = abs * 17;
  const pose =
    t < 0.2
      ? { view: "back", body: "full", legs: "stand", arms: "down" }
      : {
          body: "full",
          legs: "run",
          walk: ph,
          ...runArms(ph, "fist"),
          eyes: "wide",
          brows: "up",
          mouth: "flat",
          turn: -0.25,
          look: [-0.5, 0],
          tilt: -0.04 + 0.03 * Math.sin(ph),
        };
  const bounce = t < 0.2 ? 0 : -14 * Math.abs(Math.cos(ph));
  return { foot, s, pose, bounce };
}

/** 她伸手叫住他的那只胳膊，垂着的时候和伸出去的时候：上臂的角度、长度，前臂的角度、长度 */
const HER_ARM_DOWN = [1.736, 122, 1.638, 118];

const HER_ARM_OUT = [3.057, 118, 3.42, 116];

/** 栏杆边的她，朝他伸出手。reach 是伸出去多少，0 到 1 */
function herReaching(ctx, reach) {
  const sh = [-92, 192];
  const a = HER_ARM_DOWN.map((v, i) => lerp(v, HER_ARM_OUT[i], reach));
  const elbow = [sh[0] + Math.cos(a[0]) * a[1], sh[1] + Math.sin(a[0]) * a[1]];
  const wrist = [elbow[0] + Math.cos(a[2]) * a[3], elbow[1] + Math.sin(a[2]) * a[3]];
  const her = she.mood({
    ...GIRL,
    body: "full",
    legs: "stand",
    arms: "custom",
    elbowL: elbow,
    handL: wrist,
    handR: [112, 430],
    shapeL: reach > 0.4 ? "open" : "relax",
    eyes: "open",
    brows: "worried",
    mouth: reach > 0.5 ? "o" : "flat",
    turn: -0.3,
    look: [-0.4, 0],
  });
  const feet = [HER_AT[0], HER_AT[1] + 780 * HER_S];
  const drawHer = (c) =>
    leaning(c, feet, -0.035 * reach, () => drawKid(c, HER_AT[0], HER_AT[1], HER_S, her));
  she(
    ctx,
    HER_AT,
    HER_S,
    (c) => {
      drawHer(c);
      backlit(c, drawHer, "her", 0.7, 0.2);
    },
    STANDING,
  );
}

/** 靠在矮墙边的书包，白猫挂件晃着 */
function herBag(ctx, abs) {
  const [x, y] = ROOF.bag;
  bag(ctx, [x - 10, y - 60], [150, 136], (c) => backpack(c, charmSwing(abs)));
}

/** 他身后的六道速度线 */
function speedLines(ctx, head, s) {
  ctx.save();
  ctx.globalAlpha = 0.7;
  for (let i = 0; i < 6; i++) {
    const y = head[1] + 40 + i * 70 * s;
    inkLine(
      ctx,
      [
        [head[0] + 140 * s + i * 8, y],
        [head[0] + 330 * s + i * 14, y - 30],
      ],
      9320 + i,
      4,
      "#fff",
    );
  }
  ctx.restore();
}

/** 他猛一转身，脚下扬起的灰。p 从 0 到 1，散开、变淡 */
function dust(ctx, p) {
  if (p <= 0 || p >= 1) return;
  ctx.save();
  ctx.globalAlpha = 1 - p;
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI + Math.PI;
    oval(
      ctx,
      RUN_FROM[0] + Math.cos(a) * 60 * (0.5 + p),
      RUN_FROM[1] - 10 + Math.sin(a) * 20 * (0.5 + p),
      26 * (0.6 + p),
      18 * (0.6 + p),
      9330 + i,
      1,
    );
    paint(ctx, "#f3e6d2", "rgba(23,22,26,0.5)", 3);
  }
  ctx.restore();
}

/** 远景：他愣了一下，转身往楼梯间跑，她在后面伸出手 */
function runOff(ctx, abs) {
  const t = abs - EV.run;
  const { foot, s, pose: running, bounce } = runner(abs);
  const pose = he.mood(running);
  const head = [foot[0], foot[1] - 780 * s + bounce * s];
  const [hx, hy, hr] = handheld(abs, 5, 67);
  ctx.save();
  camera(ctx, 540, 1000, 1.12, hr, hx, -20 + hy);
  rooftop(ctx);
  herReaching(ctx, smooth(phase(abs, EV.run + 0.4, EV.run + 0.8)));
  herBag(ctx, abs);
  const drawHim = (c) =>
    leaning(c, foot, t < 0.2 ? 0 : RUN_LEAN, () => {
      drawKid(c, head[0], head[1], s, pose);
      disguise(c, head[0], head[1], s, pose, FULL);
    });
  he(
    ctx,
    head,
    s,
    (c) => {
      groundShadow(c, drawHim, foot, 780 * s, [foot[0] - 260, foot[1] + 260], 0.26, 6);
      if (t > 0.25) speedLines(c, head, s);
      drawHim(c);
      backlit(c, drawHim, "him", 0.5, 0.18);
      dust(c, phase(abs, EV.run + 0.12, EV.run + 0.5));
    },
    STANDING,
  );
  roofLight(ctx);
  ctx.restore();
}

/** 他身上的汗：跑的时候往后甩，停住的一刻蹦出来三滴。每滴是 [左右, 上下, 晚多少] */
const FLYING = [
  [-170, -40, 0],
  [170, -60, 0.33],
];

const JUMPING = [
  [-150, -120, 0],
  [0, -200, 0.05],
  [150, -120, 0.1],
];

/** 他边跑边甩出来的汗，head 是头在哪里，s 是他多大 */
function sweat(ctx, abs, head, s) {
  const frozen = abs >= EV.freeze;
  (frozen ? JUMPING : FLYING).forEach(([dx, dy, late], i) => {
    const q = frozen
      ? smooth(phase(abs, EV.freeze + 0.05 + late, EV.freeze + 0.25 + late))
      : (abs * 2.2 + late) % 1;
    if (q <= 0) return;
    ctx.save();
    ctx.globalAlpha = frozen ? 1 : 1 - q;
    ctx.translate(head[0] + (dx + Math.sign(dx) * 70 * q) * s, head[1] + (dy - 60 * q) * s);
    ctx.scale(1.3 * s, 1.3 * s);
    blob(
      ctx,
      [
        [0, -20],
        [10, -2],
        [8, 10],
        [0, 14],
        [-8, 10],
        [-10, -2],
      ],
      9350 + i,
      0.4,
    );
    paint(ctx, "#bfe6ff", INK, 3);
    ctx.restore();
  });
}

/** 他停住的一刻，头顶上炸开的四道线 */
function shockLines(ctx, abs, head, s) {
  const q = phase(abs, EV.freeze, EV.freeze + 0.3);
  ctx.save();
  ctx.globalAlpha = 1 - 0.6 * q;
  for (let i = 0; i < 4; i++) {
    const a = -2.5 + i * 0.42;
    const r0 = 250 * s,
      r1 = (300 + 30 * q) * s;
    inkLine(
      ctx,
      [
        [head[0] + Math.cos(a) * r0, head[1] - 40 * s + Math.sin(a) * r0],
        [head[0] + Math.cos(a) * r1, head[1] - 40 * s + Math.sin(a) * r1],
      ],
      9356 + i,
      7,
      INK,
    );
  }
  ctx.restore();
}

/** 气泡画多大（1 是下面写的尺寸）；气泡在画面上的高度，和右边最远到哪里 */
const BUBBLE_S = 0.85;

const BUBBLE_Y = 330;

const BUBBLE_RIGHT = 994.5;

/** 气泡里的字写多大，最宽能占多少，左右各留多少空 */
const SHOUT = { size: 92, room: 980, pad: 32 };

/** 她喊的话。气泡跟着字变宽：右边不动，往左长；尖角朝着左下方的她。k 是冒出来多少 */
function speechBubble(ctx, words, k) {
  if (k <= 0 || !words) return;
  const size = fit(ctx, words, SHOUT.size, SHOUT.room, FONT.ui, 700);
  // 字再少，也要留得下尖角
  const half = Math.max(110, measure(ctx, words, size, FONT.ui, 700) / 2 + SHOUT.pad);
  // 比「黑猫！」宽出来的一半。宽了以后上下多垫一个点，边才是平的；尖角留在原处
  const more = Math.max(0, Math.round(half - 170));
  const x = BUBBLE_RIGHT - half * BUBBLE_S;
  const box = [(half + 22) * 2 * BUBBLE_S, 236 * BUBBLE_S];
  bubble(ctx, [x, BUBBLE_Y + 32 * BUBBLE_S], box, (c) => {
    c.save();
    c.translate(x, BUBBLE_Y);
    c.scale(k * BUBBLE_S, k * BUBBLE_S);
    c.rotate(-0.05);
    c.save();
    c.scale(-1, 1);
    blob(
      c,
      [
        [-half, -70],
        ...(more ? [[-more, -86]] : []),
        [more, -86],
        [half, -70],
        [half + 20, 0],
        [half, 70],
        ...(more ? [[half - 110, 82]] : []),
        [60 - more, 82],
        [140 - more, 150],
        [10 - more, 84],
        [-half, 70],
        [-half - 22, 0],
      ],
      9340,
      2,
    );
    paint(c, "#fff", INK, 7);
    c.restore();
    text(c, words, 0, 2, { size, font: FONT.ui, weight: 700, fill: INK });
    c.restore();
  });
}

/** 他正面冲过来，她在身后越来越远。听见她喊，他一只脚还抬着就停住了：背后的颜色褪掉，头慢慢往回转 */
function charge(ctx, abs) {
  const frozen = abs >= EV.freeze;
  // 停住以后，他的动作都留在这一刻
  const held = Math.min(abs, EV.freeze);
  const k = clamp((held - CHARGE) / (EV.freeze - CHARGE));
  // 匀速跑近：大小和距离成反比
  const s = 0.78 / (1 - k * (1 - 0.78 / 1.5));
  // 停住时正好右脚抬着
  const ph = 0.7 + (held - EV.freeze) * 15;
  const bounce = frozen ? 0 : -12 * Math.abs(Math.cos(ph));
  const foot = [lerp(300, 410, k), 830 + 700 * s];
  const head = [foot[0], foot[1] - 780 * s + bounce * s];
  const turnBack = smooth(phase(abs, EV.freeze + 0.42, EV.freeze + 0.74));
  const jolt = frozen
    ? backOut(phase(abs, EV.freeze, EV.freeze + 0.14)) *
      (1 - phase(abs, EV.freeze + 0.14, EV.freeze + 0.3))
    : 0;
  const [hx, hy, hr] = handheld(abs, frozen ? 1.5 : 6, 89);
  // 背后虚掉的天台和她；往左让一点，楼梯间几乎出画
  ctx.save();
  camera(ctx, 700, 900, 1.15, hr * 0.5, -110 + hx * 0.5, -60 + hy * 0.5);
  blurred(
    ctx,
    3.5,
    (c) => {
      rooftop(c);
      herReaching(c, 1);
      herBag(c, held);
      roofLight(c);
    },
    "roofBehind",
    1,
    "source-over",
    frozen ? " saturate(0.3)" : "",
  );
  ctx.restore();
  // 集中线指着他，他挪到哪里就指到哪里
  if (!frozen) {
    let chest;
    he(ctx, head, s, (c) => (chest = toDesign(c, head[0], head[1] + 120 * s)), STANDING);
    focusLines(ctx, chest[0], chest[1], 380 + 260 * s, 0.9, abs, "rgba(255,250,236,0.4)");
  }
  const pose = he.mood({
    body: "full",
    legs: "run",
    walk: ph,
    ...runArms(ph, frozen ? "open" : "fist"),
    eyes: "wide",
    brows: "up",
    mouth: "flat",
    turn: 0.4 * turnBack,
    look: [0.85 * turnBack, -0.08],
    tilt: frozen ? 0.06 * turnBack : 0.05 * Math.sin(ph),
    headY: -8 * jolt,
  });
  const drawHim = (c) => {
    drawKid(c, head[0], head[1], s, pose);
    disguise(c, head[0], head[1], s, pose, FULL);
  };
  ctx.save();
  camera(ctx, 540, 900, 1 + 0.04 * jolt, hr, hx, hy);
  he(
    ctx,
    head,
    s,
    (c) => {
      groundShadow(c, drawHim, foot, 780 * s, [foot[0], foot[1] + 260 * s], 0.24, 6);
      drawHim(c);
      backlit(c, drawHim, "him", 0.55, 0.2);
      sweat(c, abs, head, s);
      if (frozen) shockLines(c, abs, head, s);
    },
    STANDING,
  );
  ctx.restore();
  if (frozen) flash(ctx, 0.5 * Math.exp(-(abs - EV.freeze) * 12), "#fff8e8");
  speechBubble(ctx, aq.param("shout"), backOut(phase(abs, EV.freeze + 0.03, EV.freeze + 0.2)));
}

stage(EV.run, (ctx, abs) => {
  if (abs < CHARGE) runOff(ctx, abs);
  else charge(ctx, abs);
  bloom(ctx, 0.22, 26, 2.6);
  vignette(ctx, 0.3);
});
