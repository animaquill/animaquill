// 教室里全班都在笑，他跟着笑，手捂住脸。窗边的她从本子上抬起头看他。
import {
  backOut,
  blinkEyes,
  blob,
  blurred,
  camera,
  easeInOut,
  easeOut,
  figureMask,
  fitLines,
  glow,
  H,
  handheld,
  ik2,
  inkLine,
  measure,
  motes,
  onFigure,
  oval,
  paint,
  poly,
  rbox,
  rimLight,
  ROW,
  shaded,
  text,
  tubePts,
  W,
} from "../../code/draw.js";
import { drawKid } from "../../code/kid.js";
import { vignette } from "../../code/lens.js";
import { FONT, HER, HIM, INK } from "../../code/look.js";
import { phase, smooth } from "../../code/math.js";
import { drawPerson } from "../../code/people.js";
import { classroomBack, classroomSun, deskAt } from "../../code/sets.js";
import { actor, person, stage } from "../../code/stage.js";
import { birthmark } from "../../code/story.js";
import { EV } from "../../code/timing.js";

const he = person("he", "他");
const she = person("she", "她", { who: "girl" });

/** 同学脸上能换的表情，和 drawPerson 的 face 对应。“按剧情”是镜头里演的那样 */
const FACES = {
  按剧情: undefined,
  平静: "flat",
  开心: "smile",
  大笑: "laugh",
  惊讶: "o",
  难过: "sad",
};

/** 一个同学：能挪、能缩放、能转，能换表情 */
function classmate(id, name) {
  const mood = { type: "choice", name: "表情", options: Object.keys(FACES), default: "按剧情" };
  const put = actor(id, name, { mood }, { round: true });
  return {
    /** 头在 x, y、大小是 s，draw 画他。框从头顶到课桌边，挪开了到脚；往左伸着手的，left 写手到哪里 */
    put: (ctx, [x, y], s, draw, left = -205) => {
      const box = [Math.min(left, -205), -242, 205, put.moved() ? 602 : 242];
      const size = box.map((each) => each * s);
      put(ctx, [x, y + 118 * s], size, draw);
    },
    /** 换过表情就用换的，没换就用 played */
    face: (played) => FACES[put.value("mood")] ?? played,
    /** 平时课桌挡着，只画上半身；被挪开了，连腿一起画 */
    body: () => (put.moved() ? "full" : "bust"),
  };
}

const pointer = classmate("pointer", "指着他笑的同学");
const leftBoy = classmate("leftBoy", "左边的同学");
const backBoy = classmate("backBoy", "后排的男生");
const backGirl = classmate("backGirl", "后排的女生");
const frontBoy = actor("frontBoy", "前排的同学", {}, { round: true });
const laughsLeft = actor("laughsLeft", "左边的笑声", {}, { sparse: true });
const laughsRight = actor("laughsRight", "右边的笑声", {}, { sparse: true });

/** 坐着的人大小是 s 时，头的中心在多高。他的桌沿在头下面 300·s */
const seatY = (s) => 520 + 264 * s;

/** a 到 b 之间，走到 k 成的地方 */
const mix = (a, b, k) => a + (b - a) * k;

/** 他坐在哪里、多大 */
const HE_S = 1.15;

const HE_AT = [520, seatY(HE_S)];

/** 她在最后一排靠窗，坐在太阳里：全片第一次出现 */
const SHE_S = 0.42;

const SHE_AT = [300, seatY(SHE_S)];

/** 他右后方的同学，趴在桌上指着他脸上的胎记 */
const POINTER_S = 0.85;

const POINTER_AT = [905, seatY(POINTER_S)];

/** 指着他时手腕在哪里，从同学的头算起 */
const POINTING = [-206, 212];

/** 左边那个同学 */
const LEFT_S = 0.72;

const LEFT_AT = [150, seatY(LEFT_S)];

/** 她捧在身前的速写本，和正在画的铅笔。x、y、s 和画她时一样 */
function sketchbook(ctx, x, y, s, abs) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.translate(18, 262);
  ctx.rotate(-0.12);
  rbox(ctx, -98, -66, 196, 132, 6, 7700, 0.6);
  paint(ctx, "#fbf6ea", INK, 4.5);
  for (let i = 0; i < 8; i++) {
    oval(ctx, -84 + i * 24, -66, 5, 7, 7701 + i, 0.3);
    paint(ctx, null, "#8a8a8a", 2.4);
  }
  inkLine(
    ctx,
    [
      [-50, -20],
      [-20, -34],
      [14, -26],
      [30, 0],
    ],
    7710,
    2.4,
    "rgba(90,90,100,0.6)",
  );
  inkLine(
    ctx,
    [
      [-40, 10],
      [-6, 24],
      [26, 16],
    ],
    7711,
    2.4,
    "rgba(90,90,100,0.6)",
  );
  const w = Math.sin(abs * 9) * 6;
  inkLine(
    ctx,
    [
      [46 + w, 2],
      [96 + w, -50],
    ],
    7712,
    9,
    "#f2c14e",
  );
  inkLine(
    ctx,
    [
      [46 + w, 2],
      [96 + w, -50],
    ],
    7712,
    2.4,
    INK,
  );
  for (const [hx, hy] of [
    [-96, 20],
    [56 + w, 6],
  ]) {
    oval(ctx, hx, hy, 26, 24, 7720 + hx, 0.6);
    paint(ctx, HER.skin, INK, 4);
  }
  ctx.restore();
}

/** 他硬挤出笑的时候，太阳穴边上的一滴汗，跟着头动 */
function sweatDrop(ctx, at, s, pose, abs) {
  const k = smooth(phase(abs, EV.laughAlong, EV.laughAlong + 0.2));
  if (k <= 0) return;
  ctx.save();
  ctx.translate(at[0], at[1]);
  ctx.scale(s, s);
  ctx.translate(pose.headX ?? 0, pose.headY ?? 0);
  ctx.rotate(pose.tilt ?? 0);
  const slide = 14 * phase(abs, EV.laughAlong + 0.2, EV.next);
  ctx.translate(140, -60 + slide);
  ctx.scale(k, k);
  blob(
    ctx,
    [
      [0, -26],
      [12, -2],
      [10, 12],
      [0, 18],
      [-10, 12],
      [-12, -2],
    ],
    7730,
    0.5,
  );
  paint(ctx, "#bfe6ff", INK, 3.5);
  ctx.restore();
}

/** 从拳头里伸出来的食指。w 是手腕，ang 是手的方向，mirror 是画面左边的那只手 */
function indexFinger(ctx, w, ang, mirror, seed) {
  ctx.save();
  ctx.translate(w[0], w[1]);
  ctx.rotate(ang);
  ctx.scale(0.86, mirror ? -0.86 : 0.86);
  shaded(
    ctx,
    () =>
      blob(
        ctx,
        tubePts(
          [
            [44, -15],
            [74, -18],
            [104, -17],
          ],
          [23, 22, 20],
        ),
        seed,
        0.5,
      ),
    HIM.skin,
    () => {
      blob(
        ctx,
        [
          [70, -8],
          [104, -10],
          [104, -4],
          [70, -2],
        ],
        seed + 1,
        0.4,
      );
      paint(ctx, "rgba(200,150,95,0.3)", null);
    },
    INK,
    4.5,
  );
  inkLine(
    ctx,
    [
      [72, -27],
      [74, -20],
    ],
    seed + 2,
    2,
    "#a8865c",
  );
  inkLine(
    ctx,
    [
      [96, -24],
      [104, -22],
    ],
    seed + 3,
    2.2,
    "#c99f75",
  );
  ctx.restore();
}

/** 他桌上的东西：摊开的练习本、笔袋、一支笔。桌面从 y -64 到 0 */
function hisDeskThings(c) {
  c.save();
  c.translate(-30, -30);
  c.rotate(-0.04);
  shaded(
    c,
    () =>
      poly(
        c,
        [
          [-124, -24],
          [0, -27],
          [0, 24],
          [-132, 20],
        ],
        7801,
        0.6,
      ),
    "#fbf8ef",
    () => {
      for (let i = 0; i < 3; i++)
        inkLine(
          c,
          [
            [-112, -12 + i * 12],
            [-14, -14 + i * 12],
          ],
          7802 + i,
          1.6,
          "rgba(90,120,170,0.45)",
        );
    },
    INK,
    3.5,
  );
  shaded(
    c,
    () =>
      poly(
        c,
        [
          [0, -27],
          [126, -24],
          [132, 20],
          [0, 24],
        ],
        7806,
        0.6,
      ),
    "#f4efe2",
    () => {
      for (let i = 0; i < 3; i++)
        inkLine(
          c,
          [
            [14, -14 + i * 12],
            [112, -12 + i * 12],
          ],
          7807 + i,
          1.6,
          "rgba(90,120,170,0.45)",
        );
    },
    INK,
    3.5,
  );
  c.restore();
  rbox(c, 128, -56, 88, 30, 12, 7811, 0.6);
  paint(c, "#6f9fd0", INK, 3.5);
  inkLine(
    c,
    [
      [-200, -18],
      [-150, -40],
    ],
    7812,
    8,
    "#e9534c",
  );
  inkLine(
    c,
    [
      [-200, -18],
      [-150, -40],
    ],
    7813,
    2,
    INK,
  );
}

/** 前排回过头看他的同学，离镜头最近，只看见后脑勺和肩膀 */
function turnedHead(c, abs) {
  const bob = Math.sin(abs * 15) * 6;
  shaded(
    c,
    () =>
      blob(
        c,
        [
          [-200, 2000],
          [-120, 1830],
          [20, 1770],
          [250, 1766],
          [400, 1830],
          [480, 2000],
        ],
        7901,
        2,
      ),
    "#f1f2ee",
    () => {
      blob(
        c,
        [
          [200, 1776],
          [400, 1840],
          [480, 2000],
          [260, 2000],
        ],
        7902,
        2,
      );
      paint(c, "rgba(0,0,0,0.1)", null);
    },
    INK,
    6,
  );
  blob(
    c,
    [
      [110, 1786],
      [186, 1786],
      [192, 1740],
      [106, 1740],
    ],
    7903,
    1,
  );
  paint(c, "#e8cda4", INK, 5);
  shaded(
    c,
    () => oval(c, 150, 1650 + bob, 132, 140, 7904, 3),
    "#5b4130",
    () => {
      inkLine(
        c,
        [
          [60, 1580 + bob],
          [130, 1540 + bob],
          [210, 1552 + bob],
        ],
        7905,
        22,
        "rgba(255,214,160,0.35)",
      );
      inkLine(
        c,
        [
          [50, 1640 + bob],
          [90, 1600 + bob],
        ],
        7907,
        10,
        "rgba(255,214,160,0.25)",
      );
    },
    INK,
    6,
  );
  oval(c, 14, 1666 + bob, 17, 26, 7906, 1);
  paint(c, "#ecd0a6", INK, 5);
}

/** 反光的一闪：一颗四角的小星 */
function glint(ctx, x, y, r, a) {
  if (a <= 0.01) return;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  glow(ctx, x, y, r * 2.4, `rgba(255,236,180,${(0.55 * a).toFixed(3)})`);
  ctx.fillStyle = `rgba(255,255,240,${a.toFixed(3)})`;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const ang = (i * Math.PI) / 4 + 0.2;
    const rr = i % 2 ? r * 0.2 : r;
    ctx[i ? "lineTo" : "moveTo"](x + Math.cos(ang) * rr, y + Math.sin(ang) * rr);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** 镜头绕着这一点推 */
const AIM = [520, 830];

/** 一镜到底：先看着全班笑，他跟着笑时推近，他往右让开，露出窗边的她；她抬头时焦点从他移到她身上 */
function classView(abs) {
  const push = easeInOut(phase(abs, EV.laughAlong - 0.1, EV.herLook + 0.08));
  const drift = easeInOut(phase(abs, EV.herLook, EV.next));
  const intro = 1 - easeOut(phase(abs, EV.classroom, EV.classroom + 0.5));
  const [hx, hy, hr] = handheld(abs, 2.5, 31);
  return {
    z: 1.02 + 0.3 * push + 0.07 * drift,
    dx: 160 * push + 24 * drift - 30 * intro + hx,
    dy: 40 * push + hy,
    rot: hr + 0.012 * push,
    focus: easeInOut(phase(abs, EV.herLook - 0.04, EV.herLook + 0.3)),
  };
}

/** 把镜头用到一层上。depth 越大离镜头越近，挪得越多：后排 0.6，他 1，前排 1.6 */
function layer(c, v, depth) {
  camera(c, AIM[0], AIM[1], 1 + (v.z - 1) * depth, v.rot * depth, v.dx * depth, v.dy * depth);
}

/** 手掌捂在脸的这里，正好盖住胎记 */
const PALM_ON = [100, 94];

/**
 * 他：低着眼咬着嘴唇，躲开那根手指；然后跟着大家笑，眼睛眯着，眉毛还皱着，手抬起来托住脸，捂住胎记。
 * cover 是手抬到了几成；palm、wrist、elbow 是手掌、手腕、手肘在哪里，从他的头算起。
 */
function laughingAlong(abs) {
  if (abs < EV.laughAlong) {
    const pose = {
      body: "bust",
      eyes: blinkEyes(abs, 12, "sad"),
      look: [-0.4, 0.55],
      brows: "worried",
      mouth: "bite",
      turn: -0.18,
      tilt: -0.05,
      headY: 6,
      arms: "down",
      shapeL: "hidden",
      shapeR: "hidden",
    };
    return { pose, cover: 0, palm: [0, 0], elbow: [0, 0], wrist: [0, 0] };
  }
  const up = backOut(phase(abs, EV.laughAlong, EV.laughAlong + 0.22));
  const laugh = Math.sin(abs * 14);
  const tilt = 0.04 + 0.06 * Math.min(1, up) + 0.015 * laugh,
    headY = laugh * 2.5,
    turn = -0.06;
  // 头是歪的，换算成从身子看手掌在哪里
  const hx = PALM_ON[0] + turn * 14,
    hy = PALM_ON[1];
  const target = [
    hx * Math.cos(tilt) - hy * Math.sin(tilt),
    headY + hx * Math.sin(tilt) + hy * Math.cos(tilt),
  ];
  const palm = [mix(130, target[0], up), mix(470, target[1], up)];
  const elbow = [mix(150, 232, up), mix(330, 262, up)];
  const len = Math.hypot(elbow[0] - palm[0], elbow[1] - palm[1]);
  const wrist = [
    palm[0] + ((elbow[0] - palm[0]) / len) * 44,
    palm[1] + ((elbow[1] - palm[1]) / len) * 44,
  ];
  const pose = {
    body: "bust",
    eyes: "happy",
    brows: "worried",
    mouth: "grin",
    turn,
    tilt,
    headY,
    arms: "custom",
    elbowR: elbow,
    handR: wrist,
    shapeR: "hidden",
    handL: [-120, 432],
    shapeL: "hidden",
  };
  return { pose, cover: up, palm, elbow, wrist };
}

/** 捂着脸的小臂和手，画在下巴前面：drawKid 的胳膊都在头后面 */
function coverHand(c, elbow, wrist, palm, seed) {
  const cuffStart = [
    elbow[0] + (wrist[0] - elbow[0]) * 0.84,
    elbow[1] + (wrist[1] - elbow[1]) * 0.84,
  ];
  const mid = [(elbow[0] + cuffStart[0]) / 2, (elbow[1] + cuffStart[1]) / 2];
  shaded(
    c,
    () => blob(c, tubePts([elbow, mid, cuffStart], [54, 50, 47], true, false), seed, 1),
    HIM.hoodie,
    () => {
      blob(
        c,
        tubePts(
          [
            [elbow[0] + 14, elbow[1] + 4],
            [mid[0] + 14, mid[1] + 4],
            [cuffStart[0] + 14, cuffStart[1] + 4],
          ],
          [36, 34, 32],
          true,
          false,
        ),
        seed + 1,
        1,
      );
      paint(c, HIM.hoodieDark, null);
    },
    INK,
    5.5,
  );
  blob(c, tubePts([cuffStart, wrist], [48, 44], false, false), seed + 2, 0.8);
  paint(c, HIM.hoodieDark, INK, 4.5);
  const ang = Math.atan2(palm[1] - wrist[1], palm[0] - wrist[0]);
  c.save();
  c.translate(palm[0], palm[1]);
  c.rotate(ang);
  shaded(
    c,
    () =>
      blob(
        c,
        [
          [-40, -30],
          [6, -36],
          [38, -31],
          [56, -14],
          [58, 10],
          [40, 29],
          [6, 35],
          [-40, 30],
          [-48, 0],
        ],
        seed + 3,
        0.8,
      ),
    HIM.skin,
    () => {
      oval(c, -12, 16, 34, 18, seed + 4, 0.6);
      paint(c, "rgba(196,150,96,0.3)", null);
    },
    INK,
    4.5,
  );
  for (const y of [-15, 0, 15])
    inkLine(
      c,
      [
        [20, y],
        [52, y * 0.88],
      ],
      seed + 5 + y,
      2.2,
      "#c99f75",
    );
  c.restore();
}

/** 全班笑到了几成 */
const laughing = (abs) => smooth(phase(abs, EV.jokes - 0.12, EV.jokes + 0.1));

/** 笑得前仰后合。seed 让每个人不一样 */
const rock = (abs, seed) => laughing(abs) * Math.sin(abs * 16 + seed) * 0.05;

/** 笑到 k 成以后，从微笑变成大笑 */
const laughFace = (abs, k) => (laughing(abs) > k ? "laugh" : "smile");

/** 教室和最后一排：两个在笑的同学；她在窗边的太阳里画画，听见了，抬头看他，发卡闪了一下 */
function backRow(ctx, abs, v) {
  const look = smooth(phase(abs, EV.herLook, EV.herLook + 0.16));
  const [x, y] = SHE_AT;
  const girl = she.mood({
    who: "girl",
    body: she.moved() ? "full" : "bust",
    legs: "sit",
    eyes: "open",
    look: [mix(0.1, 0.85, look), mix(0.9, 0.2, look)],
    brows: look > 0.5 ? "worried" : "flat",
    mouth: "flat",
    arms: "custom",
    handL: [-30, 300],
    handR: [70, 286],
    shapeL: "hidden",
    shapeR: "hidden",
    turn: mix(0.05, 0.3, look),
    headY: 10 * (1 - look),
    tilt: 0.06 * (1 - look),
    seed: 41,
  });
  ctx.save();
  layer(ctx, v, 0.6);
  blurred(
    ctx,
    mix(1.8, 0.3, v.focus),
    (c) => {
      classroomBack(c, abs, aq.param("board"));
      const sit = (who, at, s, pose) => {
        who.put(c, [at, seatY(s)], s, (k) =>
          drawPerson(k, at, seatY(s), s, {
            body: who.body(),
            top: "#eef1f0",
            ...pose,
          }),
        );
        deskAt(c, at, seatY(s) + 300 * s, s, pose.seed + 7000);
      };
      sit(backBoy, 735, 0.42, {
        hair: "buzz",
        hairColor: "#222",
        face: backBoy.face(laughFace(abs, 0.5)),
        turn: -0.45,
        tilt: rock(abs, 1),
        seed: 801,
      });
      sit(backGirl, 972, 0.44, {
        hair: "bob",
        hairColor: "#4a3020",
        face: backGirl.face(laughFace(abs, 0.4)),
        turn: -0.6,
        tilt: rock(abs, 2) - 0.04,
        seed: 802,
      });
      she(
        c,
        SHE_AT,
        SHE_S,
        (k) => {
          drawKid(k, x, y, SHE_S, girl);
          sketchbook(k, x, y, SHE_S, abs);
        },
        330,
      );
      deskAt(c, x, y + 300 * SHE_S, SHE_S, 7540);
    },
    "back row",
  );
  classroomSun(ctx, abs);
  motes(ctx, abs, 330, 600, 200, 260, 18, 71, "255,240,205", 0.8, 2.4);
  // 焦点移过来时，照着她的太阳更暖
  she(ctx, SHE_AT, SHE_S, (k) => {
    k.save();
    k.globalCompositeOperation = "lighter";
    const warm = (0.12 + 0.16 * v.focus).toFixed(3);
    glow(k, x - 10, y + 10, 150, `rgba(255,214,150,${warm})`);
    k.restore();
    const clip = [x - 98 * SHE_S, y + (-66 + 10 * (1 - look)) * SHE_S];
    const flash = Math.sin(Math.PI * phase(abs, EV.herLook + 0.08, EV.herLook + 0.4));
    glint(k, clip[0], clip[1], 26, flash);
  });
  ctx.restore();
}

/** 趴在桌上指着他的同学：手指一戳一戳的；他跟着笑以后收回手，笑得直晃 */
function pointingBoy(k, abs) {
  const [x, y] = POINTER_AT;
  const s = POINTER_S;
  const back = smooth(phase(abs, EV.laughAlong - 0.06, EV.laughAlong + 0.18));
  const jab = Math.sin(abs * 18) * 5 * laughing(abs) * (1 - back);
  const wrist = [mix(POINTING[0] + jab, -118, back), mix(POINTING[1] - jab * 0.4, 300, back)];
  const pose = {
    hair: "short",
    hairColor: "#2a1d18",
    top: "#e9edf2",
    face: pointer.face(laughFace(abs, 0.2)),
    handL: wrist,
    bendL: 1,
    shapeL: back > 0.5 ? "relax" : "fist",
    body: pointer.body(),
    turn: -0.6 + 0.2 * back,
    tilt: rock(abs, 4) - 0.1 + 0.14 * back,
    seed: 804,
  };
  const figure = (c) => drawPerson(c, x, y, s, pose);
  pointer.put(k, POINTER_AT, s, figure, back < 0.5 ? wrist[0] - 78 : undefined);
  deskAt(k, x + 40, y + 300 * s, s, 7570);
  // 小臂搁在桌面上：桌子画完，把这一块再画一遍，然后是手指
  pointer.put(k, POINTER_AT, s, (c) => {
    c.save();
    c.beginPath();
    c.rect(x - 420 * s, y + 150 * s, 318 * s, 146 * s);
    c.clip();
    drawPerson(c, x, y, s, pose);
    c.restore();
    if (back >= 0.5) return;
    c.save();
    c.translate(x, y);
    c.scale(s, s);
    const [elbow, hand] = ik2([-90, 156], wrist, 128, 124, 1);
    indexFinger(c, hand, Math.atan2(hand[1] - elbow[1], hand[0] - elbow[0]), true, 7580);
    c.restore();
  });
}

/** 他坐在背光的地方，身上发冷，只有朝窗的一边有一点暖 */
function him(k, abs) {
  const { pose: played, cover, palm, elbow, wrist } = laughingAlong(abs);
  const pose = he.mood(played);
  // 平时课桌挡着，只画上半身；他被挪开了，连腿和垂着的手一起画
  if (he.moved()) {
    Object.assign(pose, { body: "full", legs: "sit", shapeL: "relax" });
    if (cover <= 0) pose.shapeR = "relax";
  }
  const [x, y] = HE_AT;
  const shade = (c) => {
    const g = c.createLinearGradient(300, 0, 760, 0);
    g.addColorStop(0, "rgba(40,50,90,0.1)");
    g.addColorStop(1, "rgba(40,50,90,0.24)");
    c.fillStyle = g;
    c.fillRect(-500, -500, W + 1000, H + 1000);
  };
  const drawHim = (c) => {
    drawKid(c, x, y, HE_S, pose);
    birthmark(c, x, y, HE_S, pose);
  };
  he(
    k,
    HE_AT,
    HE_S,
    (c) => {
      drawHim(c);
      const mask = figureMask(c, drawHim, "him");
      onFigure(c, mask, shade);
      rimLight(c, mask, -1, -0.5, 5, "rgb(255,222,170)", 0.35, "lighter", 6.5);
      sweatDrop(c, HE_AT, HE_S, pose, abs);
    },
    cover > 0 ? [-210, -200, elbow[0] + 32, 300] : 300,
  );
  deskAt(k, x, y + 300 * HE_S, HE_S, 7560, hisDeskThings);
  if (cover <= 0) return;
  // 捂脸的手在桌面上边，抬起来以前被桌沿挡住
  const drawCover = (c) => {
    c.save();
    c.translate(x, y);
    c.scale(HE_S, HE_S);
    c.beginPath();
    c.rect(-600, -600, 1200, 896);
    c.clip();
    coverHand(c, elbow, wrist, palm, 7590);
    c.restore();
  };
  he(k, HE_AT, HE_S, (c) => {
    drawCover(c);
    onFigure(c, figureMask(c, drawCover, "his hand"), shade);
  });
}

/** 中间两排：左边在笑的同学、指着他的同学、他 */
function middleRow(k, abs) {
  leftBoy.put(k, LEFT_AT, LEFT_S, (c) =>
    drawPerson(c, LEFT_AT[0], LEFT_AT[1], LEFT_S, {
      hair: "short",
      hairColor: "#1f1a17",
      top: "#eef1f0",
      face: leftBoy.face(laughFace(abs, 0.3)),
      body: leftBoy.body(),
      turn: 0.55,
      tilt: rock(abs, 3) + 0.05,
      seed: 803,
    }),
  );
  deskAt(k, LEFT_AT[0], LEFT_AT[1] + 300 * LEFT_S, LEFT_S, 7550);
  pointingBoy(k, abs);
  him(k, abs);
}

/**
 * 左右两边的每一声笑：中心 x、y，多大，歪多少，什么时候蹦出来，颜色。都绕开了脸。room 是写长了以后换到的地方，
 * 中心 x、y 和宽高，按整个画面算：在小标题下面、同学头顶上面，让开黑板的标题。
 */
const LAUGHS = {
  left: [
    [150, 430, 54, -0.12, EV.jokes + 0.1, "#fff", [208, 466, 360, 104]],
    [200, 330, 44, 0.1, EV.laughAlong + 0.1, "#ffe45c", [208, 322, 360, 104]],
  ],
  right: [
    [930, 372, 62, 0.08, EV.jokes - 0.1, "#ffe45c", [896, 486, 306, 104]],
    [830, 470, 50, -0.1, EV.jokes + 0.3, "#fff", [567, 486, 306, 104]],
  ],
};

/** 笑声比这还宽（字号的几倍），就算写长了 */
const LONG_LAUGH = 3.2;

/** 写在同学头顶的笑声，一声接一声蹦出来。写长了就不跟着镜头推近，不然会滑出画面 */
function laughter(ctx, abs, v) {
  const words = aq.param("laugh");
  if (!words.trim()) return;
  const long = words.includes("\n") || measure(ctx, words, 100) > LONG_LAUGH * 100;
  ctx.save();
  layer(ctx, v, long ? 0 : 1);
  laughsOf(ctx, abs, laughsLeft, LAUGHS.left, words, long);
  laughsOf(ctx, abs, laughsRight, LAUGHS.right, words, long);
  ctx.restore();
}

/** 一边的笑声。put 是能拖的那一片，框只套着已经蹦出来的 */
function laughsOf(ctx, abs, put, laughs, words, long) {
  const all = laughs.map(([x, y, full, rot, at, fill, room]) => {
    const [left, top, ...space] = long ? room : [x, y];
    const { size, rows } = long ? fitLines(ctx, words, full, space) : { size: full, rows: [words] };
    const wide = Math.max(...rows.map((row) => measure(ctx, row, size)));
    const half = [wide / 2 + size * 0.16, (rows.length * ROW * size) / 2];
    // 越宽歪得越少、晃得越轻，两头不会甩到别处去
    const calm = long ? Math.min(1, 160 / space[0]) : 1;
    return { x, y, left, top, rot, fill, size, rows, half, calm, k: phase(abs, at, at + 0.16) };
  });
  const out = all.filter(({ k }) => k > 0);
  if (!out.length) return;
  const mean = (key) => all.reduce((sum, each) => sum + each[key], 0) / all.length;
  const middle = [mean("left"), mean("top")];
  const box = [
    Math.min(...out.map(({ left, half }) => left - half[0])) - middle[0],
    Math.min(...out.map(({ top, half }) => top - half[1])) - middle[1],
    Math.max(...out.map(({ left, half }) => left + half[0])) - middle[0],
    Math.max(...out.map(({ top, half }) => top + half[1])) - middle[1],
  ];
  put(ctx, middle, box, (c) => {
    for (const { x, y, left, top, rot, fill, size, rows, calm, k } of out) {
      c.save();
      c.translate(left, top + Math.sin(abs * 17 + x) * 4);
      c.rotate((rot + Math.sin(abs * 13 + y) * 0.04) * calm);
      const grown = backOut(k);
      c.scale(grown, grown);
      rows.forEach((row, i) =>
        text(c, row, 0, (i - (rows.length - 1) / 2) * ROW * size, {
          size,
          font: FONT.cn,
          fill,
          stroke: INK,
          lw: size * 0.16,
        }),
      );
      c.restore();
    }
  });
}

/** 最前面一排，离镜头太近，是虚的；镜头推近时滑出画面 */
function frontRow(c, abs) {
  frontBoy(c, [140, 1755], [680, 500], (k) => turnedHead(k, abs));
  deskAt(c, 1090, 1650, 2.1, 7910);
}

stage(EV.classroom, (ctx, abs) => {
  const v = classView(abs);
  backRow(ctx, abs, v);
  ctx.save();
  layer(ctx, v, 1);
  const soft = 2.2 * v.focus;
  if (soft > 0.2) blurred(ctx, soft, (c) => middleRow(c, abs), "middle row");
  else middleRow(ctx, abs);
  ctx.restore();
  laughter(ctx, abs, v);
  ctx.save();
  layer(ctx, v, 1.6);
  blurred(ctx, 9, (c) => frontRow(c, abs), "front row");
  ctx.restore();
  vignette(ctx, 0.22);
});
