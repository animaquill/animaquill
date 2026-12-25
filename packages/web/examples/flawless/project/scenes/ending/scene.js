// 回到开头那面镜子。他撕掉报纸，把她的画贴在镜子角上。
import {
  backOut,
  blob,
  bloom,
  camera,
  devScale,
  easeIn,
  easeInOut,
  flash,
  glow,
  handheld,
  inkLine,
  motes,
  oval,
  paint,
  poly,
  rbox,
  shaded,
  vgrad,
  W,
} from "../../code/draw.js";
import { drawKid } from "../../code/kid.js";
import { vignette } from "../../code/lens.js";
import { INK } from "../../code/look.js";
import { clamp, phase, smooth } from "../../code/math.js";
import { whiteCatFace } from "../../code/phoneui.js";
import { BATH, bathDoorLight, bathLight, bathroom } from "../../code/sets.js";
import { actor, person, stage, through } from "../../code/stage.js";
import { birthmark, MARK_AT, newspaper, penHeart, reachIn, tape } from "../../code/story.js";
import { EV } from "../../code/timing.js";

const he = person("he", "他");
const papers = actor("papers", "报纸");
const drawing = actor("drawing", "她的画");
const hands = actor("hands", "他的手", {}, { sparse: true });

// 一左一右，中间是报纸
const heart = actor("heart", "双击的爱心");

/** 镜子的中心，镜头对着这里 */
const MIRROR = [540, 780];

/** 镜子里的他：头的中心在哪里、多大。镜子里左右是反的，胎记在画面左边。 */
const HE = [540, 800];

const HE_S = 0.62;

/** 她的画贴在镜子左下角 */
const TAPED = [392, 888];

/** 蒙在镜子上的三张报纸：左上角、宽高、斜多少，撕下来以后往哪里飞、转多少 */
const SHEETS = [
  { x: 336, y: 598, w: 142, h: 362, rot: 0, seed: 7330, fly: [-700, -260], spin: -1.4 },
  { x: 462, y: 602, w: 284, h: 192, rot: -0.012, seed: 7300, fly: [620, -520], spin: 1.1 },
  { x: 458, y: 772, w: 288, h: 186, rot: 0.01, seed: 7310, fly: [700, 380], spin: 0.9 },
];

/** 粘报纸的胶带：中心、宽高、斜多少、种子 */
const TAPES = [
  [478, 612, 62, 16, -0.62, 7320],
  [736, 612, 60, 16, 0.55, 7321],
  [600, 786, 130, 17, 0.02, 7322],
  [738, 944, 62, 16, -0.5, 7323],
  [352, 612, 70, 17, -0.5, 7340],
  [352, 946, 70, 17, 0.45, 7341],
];

/** 手机屏幕上双击的地方 */
const TAP = [770, 1080];

/** 画里那只黑猫的脸，x, y 是中心 */
function blackCatFace(c, x, y, s, seed) {
  c.save();
  c.translate(x, y);
  c.scale(s, s);
  for (const side of [-1, 1]) {
    poly(
      c,
      [
        [side * 30, -8],
        [side * 25, -40],
        [side * 6, -24],
      ],
      seed + side,
      0.4,
    );
    paint(c, "#1c1c22", INK, 2.8);
  }
  oval(c, 0, 4, 33, 28, seed + 3, 0.6);
  paint(c, "#1c1c22", INK, 2.8);
  for (const side of [-1, 1]) {
    oval(c, side * 12, 0, 6, 7, seed + 4 + side, 0.3);
    paint(c, "#f5d64a", null);
    oval(c, side * 12, 1, 2, 5, seed + 6 + side, 0.2);
    paint(c, "#1c1c22", null);
    inkLine(
      c,
      [
        [side * 22, 11],
        [side * 36, 8],
      ],
      seed + 8 + side,
      1.4,
      "#e8e8e8",
      0.2,
    );
  }
  poly(
    c,
    [
      [-3, 10],
      [3, 10],
      [0, 13],
    ],
    seed + 10,
    0.2,
  );
  paint(c, "#ff8fab", null);
  c.restore();
}

/** 她的画：一小张纸上，白猫和黑猫挨着，头顶一颗心，上面两角贴着胶带。grown 是它被放大了多少。 */
function catsDrawing(c, x, y, s, rot, grown) {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.scale(s, s);
  shaded(
    c,
    () => rbox(c, -64, -50, 128, 100, 4, 9701, 0.6),
    "#fbf6ea",
    () => {
      c.fillStyle = "rgba(160,130,90,0.12)";
      c.fillRect(-64, 20, 128, 30);
    },
    "rgba(70,62,52,0.6)",
    2,
  );
  whiteCatFace(c, -24, 6, 0.42, 9702);
  blackCatFace(c, 24, 8, 0.42, 9703);
  penHeart(c, 0, -30, 16 * grown, 1, 9704);
  tape(c, -44, -48, 40, 12, -0.5, 9705);
  tape(c, 44, -48, 40, 12, 0.5, 9706);
  c.restore();
}

/** 镜子里：身后的瓷砖墙、门外照进来的暖光，和他 */
function reflection(c, abs) {
  const [x0, y0, x1, y1] = BATH.glass;
  c.fillStyle = vgrad(c, y0, y1, [
    [0, "#5d707b"],
    [1, "#344149"],
  ]);
  c.fillRect(x0, y0, x1 - x0, y1 - y0);
  c.strokeStyle = "rgba(30,44,52,0.35)";
  c.lineWidth = 1.6;
  for (let y = y0 + 30; y < y1; y += 34) {
    c.beginPath();
    c.moveTo(x0, y);
    c.lineTo(x1, y);
    c.stroke();
  }
  for (let x = x0 + 20; x < x1; x += 34) {
    c.beginPath();
    c.moveTo(x, y0);
    c.lineTo(x, y1);
    c.stroke();
  }
  c.save();
  c.globalCompositeOperation = "lighter";
  glow(c, x1 - 20, 760, 220, "rgba(255,170,90,0.25)");
  c.restore();
  himInMirror(c, abs);
  // 玻璃上斜斜一道反光
  const g = c.createLinearGradient(x0, y0, x0 + 300, y1);
  g.addColorStop(0.3, "rgba(255,255,255,0)");
  g.addColorStop(0.46, "rgba(255,255,255,0.12)");
  g.addColorStop(0.6, "rgba(255,255,255,0)");
  c.fillStyle = g;
  c.fillRect(x0, y0, x1 - x0, y1 - y0);
}

/** 镜子里的他：先愣一下，再对自己笑。鼻子、眼睛旁边冒出和开头一样的心，这次胎记上也有一颗。 */
function himInMirror(ctx, abs) {
  const [nose, eyes, mark] = EV.hearts;
  const startled = abs - EV.rip < 0.45;
  const pose = he.mood(
    startled
      ? {
          body: "bust",
          eyes: "open",
          brows: "up",
          mouth: "o",
          look: [0, 0],
          arms: "down",
          headY: -4,
        }
      : {
          body: "bust",
          eyes: abs > nose - 0.1 && abs < mark + 0.3 ? "happy" : "open",
          brows: "flat",
          mouth: "smile",
          look: [0, 0],
          blush: 0.3,
          arms: "down",
          tilt: 0.03,
        },
  );
  const still = devScale(ctx);
  he(
    ctx,
    HE,
    HE_S,
    (c) => {
      // penHeart 的大小按画面算，他放大缩小时要自己乘上
      const grown = devScale(c) / still;
      c.save();
      c.translate(HE[0], 0);
      c.scale(-1, 1);
      c.translate(-HE[0], 0);
      drawKid(c, HE[0], HE[1], HE_S, pose);
      birthmark(c, HE[0], HE[1], HE_S, pose);
      c.translate(HE[0], HE[1]);
      c.scale(HE_S, HE_S);
      c.rotate(pose.tilt ?? 0);
      // since 开始上下晃，late 秒以后冒出来，用 long 秒长到 size 这么大
      const pop = (x, y, size, since, late, long, seed, bob, color) =>
        penHeart(
          c,
          x,
          y + Math.sin((abs - since) * 6 + bob) * 3,
          size * grown,
          phase(abs, since + late, since + late + long),
          seed,
          color,
        );
      pop(-30, 80, 40, nose, 0, 0.22, 9711, 1);
      pop(-104, 12, 38, eyes, 0, 0.22, 9712, 2);
      pop(100, 4, 38, eyes, 0.06, 0.22, 9713, 3);
      pop(MARK_AT[0], MARK_AT[1], 58, mark, 0, 0.26, 9714, 4, "#ff5d7e");
      c.restore();
    },
    300,
  );
}

/** 蒙着镜子的报纸，和一开始他糊上去时一样。一撕，三张各自飞走，纸屑散开。 */
function tearOff(ctx, abs) {
  const k = easeIn(phase(abs, EV.rip - 0.03, EV.rip + 0.42));
  if (k >= 1) return;
  onPapers(ctx, (c) => {
    for (const { x, y, w, h, rot, seed, fly, spin } of SHEETS) {
      c.save();
      c.globalAlpha *= 1 - k * k;
      c.translate(x + w / 2 + fly[0] * k, y + h / 2 + fly[1] * k);
      c.rotate(spin * k);
      c.scale(1 - 0.3 * k, 1 - 0.3 * k);
      newspaper(c, -w / 2, -h / 2, w, h, rot, seed);
      c.restore();
    }
    if (k <= 0) for (const [x, y, w, h, rot, seed] of TAPES) tape(c, x, y, w, h, rot, seed);
    else
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const r = 80 + 420 * k;
        c.save();
        c.globalAlpha *= 1 - k;
        c.translate(540 + Math.cos(a) * r, 780 + Math.sin(a) * r * 0.7);
        c.rotate(a * 3 + k * 6);
        c.fillStyle = "#e6dfca";
        c.fillRect(-10, -6, 20, 12);
        c.restore();
      }
  });
}

/** 报纸挪到哪里，draw 画的就跟到哪里 */
const onPapers = (ctx, draw) => papers(ctx, MIRROR, [424, 368], draw);

/** 她的画挪到哪里，draw 画的就跟到哪里；at 是画的中心 */
const onDrawing = (ctx, at, draw) => drawing(ctx, at, [128 * 0.9, 100 * 0.9], draw);

/** 他的手：先抓住报纸的两角，撕开时甩出去；后来把她的画按在镜子上 */
function hisHands(ctx, abs) {
  const grab = smooth(phase(abs, EV.grab - 0.25, EV.grab));
  const away = smooth(phase(abs, EV.rip + 0.05, EV.rip + 0.3));
  if (grab > 0 && away < 1) {
    ctx.save();
    ctx.globalAlpha *= 1 - away;
    const both = [
      [550, 700],
      [500, 220],
    ];
    const out = 200 * away;
    reachIn(ctx, onPapers, hands, both, [180 - out, 1160], [352 - out, 640], 30, 9740);
    reachIn(ctx, onPapers, hands, both, [960 + out, 1160], [748 + out, 700], 30, 9741);
    ctx.restore();
  }
  const pat = phase(abs, EV.drawing - 0.1, EV.drawing + 0.5);
  if (pat > 0 && pat < 1) {
    ctx.save();
    ctx.globalAlpha *= 1 - smooth(phase(abs, EV.drawing + 0.3, EV.drawing + 0.5));
    const at = [TAPED[0] + 10, TAPED[1] + 10 - 6 * Math.sin(Math.PI * clamp(pat * 2))];
    const onIt = (c, draw) => onDrawing(c, tapedAt(abs), draw);
    reachIn(ctx, onIt, hands, [at, [100, 100]], [240, 1240], at, 30, 9742);
    ctx.restore();
  }
}

/** 她的画贴上来：从左下方弹到位，k 从 0 到 1 */
const tapedOn = (abs) => backOut(phase(abs, EV.drawing, EV.drawing + 0.25));

/** 这一刻她的画的中心 */
const tapedAt = (abs) => [TAPED[0] - 60 * (1 - tapedOn(abs)), TAPED[1] + 80 * (1 - tapedOn(abs))];

/** 双击屏幕：两圈白圈散开，弹出一颗大红心，再往上飘走 */
function doubleTap(ctx, abs) {
  const t = abs - EV.tap;
  if (t < 0 || t > 1.2) return;
  const [x, y] = TAP;
  heart(ctx, [x, y + 20], [300, 260], (c) => {
    for (const late of [0, 0.14]) {
      const p = clamp((t - late) / 0.35);
      if (p <= 0 || p >= 1) continue;
      c.save();
      c.globalAlpha = 1 - p;
      c.strokeStyle = "#fff";
      c.lineWidth = 6;
      c.beginPath();
      c.arc(x, y, 40 + 120 * p, 0, Math.PI * 2);
      c.stroke();
      c.restore();
    }
    const k = backOut(clamp((t - 0.12) / 0.25));
    c.save();
    c.globalAlpha = 1 - clamp((t - 0.8) / 0.4);
    c.translate(x, y - 30 * clamp((t - 0.6) / 0.6));
    c.rotate(-0.12);
    c.scale(k * 2.2, k * 2.2);
    blob(
      c,
      [
        [0, 0],
        [-40, -36],
        [-62, -32],
        [-62, 4],
        [0, 56],
        [62, 4],
        [62, -32],
        [40, -36],
      ],
      9720,
      0.6,
    );
    paint(c, "#ff3b5c", INK, 3);
    oval(c, -30, -18, 12, 8, 9721, 0.4, -0.5);
    paint(c, "rgba(255,255,255,0.8)", null);
    c.restore();
  });
}

/** 镜头正对着洗手台的镜子：撕报纸、贴画，最后凑近镜子里的他 */
function mirror(ctx, abs) {
  const push = easeInOut(phase(abs, EV.close, EV.close + 0.7));
  const zoom = 1.7 + 0.08 * easeInOut(phase(abs, EV.act4End, EV.rip)) + 0.55 * push;
  const jolt = abs > EV.rip ? Math.exp(-(abs - EV.rip) * 9) : 0;
  const [hx, hy, hr] = handheld(abs, 3, 91);
  const pivot = [MIRROR[0], MIRROR[1] + (HE[1] - MIRROR[1] + 20) * push];
  ctx.save();
  camera(
    ctx,
    pivot[0],
    pivot[1],
    zoom,
    hr,
    540 - pivot[0] + hx + Math.sin(abs * 60) * 6 * jolt,
    880 - pivot[1] + hy,
  );
  bathroom(ctx, abs);
  const [x0, y0, x1, y1] = BATH.glass;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, x1 - x0, y1 - y0);
  ctx.clip();
  // 报纸还蒙着镜子，点不到后面的他
  const covered = abs < EV.rip - 0.03 && !papers.moved();
  through(ctx, covered ? undefined : BATH.glass, () => reflection(ctx, abs));
  ctx.restore();
  tearOff(ctx, abs);
  if (tapedOn(abs) > 0) {
    const at = tapedAt(abs);
    const still = devScale(ctx);
    onDrawing(ctx, at, (c) => catsDrawing(c, at[0], at[1], 0.9, -0.06, devScale(c) / still));
  }
  hisHands(ctx, abs);
  bathDoorLight(ctx);
  bathLight(ctx, abs);
  motes(ctx, abs, 540, 780, 300, 260, 16, 93, "255,236,210", 0.6, 2.2);
  ctx.restore();
}

/** 结尾的大字后面从上往下压暗的一条，字才看得清；dark 是压多暗 */
function shade(ctx, abs, dark) {
  const down = smooth(phase(abs, EV.thanks, EV.thanks + 0.2));
  if (down <= 0 || dark <= 0) return;
  const [top, height] = [200, 320];
  ctx.save();
  ctx.globalAlpha *= dark;
  ctx.fillStyle = vgrad(ctx, top, top + height, [
    [0, "rgba(8,8,14,0)"],
    [0.25, "rgba(8,8,14,1)"],
    [0.75, "rgba(8,8,14,1)"],
    [1, "rgba(8,8,14,0)"],
  ]);
  ctx.fillRect(0, top, W, height * down);
  ctx.restore();
}

stage(EV.act4End, (ctx, abs) => {
  mirror(ctx, abs);
  bloom(ctx, 0.22, 24, 2.6);
  vignette(ctx, 0.34);
  if (abs > EV.rip) flash(ctx, 0.35 * Math.exp(-(abs - EV.rip) * 9), "#fff6e6");
  doubleTap(ctx, abs);
  shade(ctx, abs, aq.param("shade"));
});
