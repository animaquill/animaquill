// 出门前，他对着镜子上掀开的一条缝试了三套伪装：遮瑕、口罩、全副武装。
import {
  backOut,
  blob,
  bloom,
  camera,
  easeIn,
  easeInOut,
  easeOut,
  glow,
  handheld,
  inkLine,
  motes,
  oval,
  paint,
  poly,
  vgrad,
} from "../../code/draw.js";
import { drawKid } from "../../code/kid.js";
import { vignette } from "../../code/lens.js";
import { INK } from "../../code/look.js";
import { clamp, phase, smooth } from "../../code/math.js";
import { BATH, bathDoorLight, bathLight, bathroom } from "../../code/sets.js";
import { actor, person, stage, through } from "../../code/stage.js";
import { birthmark, disguise, newspaper, reachIn, tape } from "../../code/story.js";
import { EV } from "../../code/timing.js";

const he = person("he", "他");
const paper = actor("paper", "揭开的报纸");
const hand = actor("hand", "他的手");

/** 镜子里的他：头在这里，大小是 REF_S。画的时候左右反过来，胎记就到了左边 */
const REF = [407, 770];

const REF_S = 0.5;

/** 能揭开的那张报纸，贴在镜子左边 */
const SHEET = { x0: 336, y0: 598, x1: 478, y1: 960 };

/** 最多揭到这么低 */
const OPEN_Y = 884;

/** 三次分别戴了什么：遮瑕；口罩；帽子、口罩和墨镜 */
const DISGUISES = [{ concealer: 1 }, { mask: 1 }, { cap: 1, mask: 1, shades: 1 }];

/** 最后一次试完，过这么久他点一下头，太阳穴冒出一滴汗 */
const NOD = 0.45;

const SWEAT = 0.5;

/** 现在试到第几套，从 0 数 */
function tryIndex(abs) {
  let i = 0;
  EV.peeks.forEach((t, k) => {
    if (abs >= t - 0.07) i = k;
  });
  return i;
}

/** 报纸揭到了哪个高度：每次揭开，前两次看完又盖回去 */
function foldY(abs) {
  let y = SHEET.y0;
  EV.peeks.forEach((t, i) => {
    const open = easeOut(phase(abs, t - 0.07, t + 0.07));
    const close = i < 2 ? easeIn(phase(abs, t + 0.66, t + 0.78)) : 0;
    y = Math.max(y, SHEET.y0 + (OPEN_Y - SHEET.y0) * open * (1 - close));
  });
  return y;
}

/** 三次照镜子的神情：先是期待，再是泄气；全副武装以后点点头 */
function peekPose(abs, i) {
  const t = abs - EV.peeks[i];
  if (i === 0)
    return t < 0.32
      ? { body: "full", eyes: "open", brows: "up", mouth: "flat", look: [0, 0.05], arms: "down" }
      : {
          body: "full",
          eyes: "sad",
          brows: "sad",
          mouth: "wobble",
          look: [0.5, 0.35],
          tilt: -0.06,
          arms: "down",
        };
  if (i === 1)
    return {
      body: "full",
      eyes: t < 0.25 ? "open" : "sad",
      brows: "worried",
      mouth: "flat",
      look: [0.5, 0.3],
      tilt: 0.04,
      arms: "down",
    };
  const nod = Math.sin(Math.PI * clamp((t - NOD) / 0.3)) * 10;
  return { body: "full", eyes: "open", brows: "flat", mouth: "flat", headY: nod, arms: "down" };
}

/** 太阳穴上的一滴汗，冒出来以后慢慢往下滑 */
function sweatDrop(c, abs) {
  const out = EV.peeks[2] + SWEAT;
  if (abs <= out) return;
  const k = smooth(phase(abs, out, out + 0.15));
  c.save();
  c.translate(REF[0] - 64, REF[1] - 40 + 8 * phase(abs, out + 0.15, EV.act2End));
  c.scale(k * 0.5, k * 0.5);
  blob(
    c,
    [
      [0, -26],
      [12, -2],
      [10, 12],
      [0, 18],
      [-10, 12],
      [-12, -2],
    ],
    8960,
    0.5,
  );
  paint(c, "#bfe6ff", INK, 3.5);
  c.restore();
}

/** 镜子里：对面的瓷砖墙、门缝透进来的暖光，还有戴着第 i 套伪装的他 */
function reflection(c, abs, i) {
  const [gx0, gy0, gx1, gy1] = BATH.glass;
  c.fillStyle = vgrad(c, gy0, gy1, [
    [0, "#566873"],
    [1, "#2f3b42"],
  ]);
  c.fillRect(gx0, gy0, gx1 - gx0, gy1 - gy0);
  c.strokeStyle = "rgba(30,44,52,0.35)";
  c.lineWidth = 1.6;
  for (let y = gy0 + 30; y < gy1; y += 34) {
    c.beginPath();
    c.moveTo(gx0, y);
    c.lineTo(gx1, y);
    c.stroke();
  }
  for (let x = gx0 + 20; x < gx1; x += 34) {
    c.beginPath();
    c.moveTo(x, gy0);
    c.lineTo(x, gy1);
    c.stroke();
  }
  c.save();
  c.globalCompositeOperation = "lighter";
  glow(c, gx0 - 10, 800, 200, "rgba(255,160,80,0.2)");
  c.restore();
  const pose = he.mood(peekPose(abs, i));
  he(
    c,
    REF,
    REF_S,
    (k) => {
      k.save();
      k.translate(REF[0], 0);
      k.scale(-1, 1);
      k.translate(-REF[0], 0);
      drawKid(k, REF[0], REF[1], REF_S, pose);
      birthmark(k, REF[0], REF[1], REF_S, pose, i === 2 ? 0 : 1);
      disguise(k, REF[0], REF[1], REF_S, pose, DISGUISES[i]);
      k.restore();
      sweatDrop(k, abs);
    },
    230,
  );
  c.save();
  c.globalCompositeOperation = "lighter";
  glow(c, 330, 760, 170, "rgba(210,232,255,0.18)");
  c.restore();
}

/** 镜子露出来的那一条，从上面露到 bottom */
function openGlass(c, abs, bottom) {
  const [gx0, gy0, gx1, gy1] = BATH.glass;
  c.save();
  c.beginPath();
  c.rect(gx0, gy0, SHEET.x1 - gx0, Math.min(bottom, gy1) - gy0);
  c.clip();
  const shown = [gx0, gy0, SHEET.x1, Math.min(bottom, gy1)];
  through(c, shown, () => reflection(c, abs, tryIndex(abs)));
  // 玻璃上斜着的一道反光
  const g = c.createLinearGradient(gx0, gy0, gx0 + 240, gy1);
  g.addColorStop(0.3, "rgba(255,255,255,0)");
  g.addColorStop(0.46, "rgba(255,255,255,0.14)");
  g.addColorStop(0.6, "rgba(255,255,255,0)");
  c.fillStyle = g;
  c.fillRect(gx0, gy0, gx1 - gx0, gy1 - gy0);
  c.restore();
}

/** 镜子右边一直贴着的两张报纸 */
function otherSheets(c) {
  newspaper(c, 462, 602, 284, 192, -0.012, 7300);
  newspaper(c, 458, 772, 288, 186, 0.01, 7310);
  tape(c, 478, 612, 62, 16, -0.62, 7320);
  tape(c, 736, 612, 60, 16, 0.55, 7321);
  tape(c, 600, 786, 130, 17, 0.02, 7322);
  tape(c, 738, 944, 62, 16, -0.5, 7323);
}

/** 揭到 yf 的报纸：上面卷成高 rh 的一卷，下面还平贴在镜子上 */
function peeledSheet(c, yf, rh) {
  const { x0, y0, x1, y1 } = SHEET;
  c.save();
  c.beginPath();
  c.rect(x0 - 20, yf + rh * 0.3, x1 - x0 + 40, 600);
  c.clip();
  newspaper(c, x0, y0, x1 - x0, y1 - y0, 0, 7330);
  c.restore();
  tape(c, x0 + 16, 946, 70, 17, 0.45, 7341);
  if (rh === 0) return;
  c.fillStyle = "rgba(10,14,20,0.3)";
  c.fillRect(x0, yf + rh * 0.45, x1 - x0, 9);
  // 卷起来露出的是纸背，明暗画成一根圆筒
  const g = c.createLinearGradient(0, yf - rh / 2, 0, yf + rh / 2);
  g.addColorStop(0, "#f4eedd");
  g.addColorStop(0.55, "#d8d0ba");
  g.addColorStop(1, "#a39a84");
  poly(
    c,
    [
      [x0 - 4, yf - rh / 2],
      [x1 + 2, yf - rh / 2],
      [x1 + 2, yf + rh / 2],
      [x0 - 4, yf + rh / 2],
    ],
    7365,
    0.5,
  );
  paint(c, g, "rgba(70,62,52,0.75)", 2.4);
  oval(c, x1 + 2, yf, rh * 0.42, rh * 0.5, 7366, 0.3);
  paint(c, "#ece5d2", "rgba(70,62,52,0.75)", 2);
  inkLine(
    c,
    [
      [x1 + 2, yf - rh * 0.25],
      [x1 + 2 + rh * 0.22, yf],
      [x1 + 2, yf + rh * 0.2],
    ],
    7367,
    1.4,
    "rgba(70,62,52,0.6)",
    0.2,
  );
  // 原来贴住上边的胶带，跟着卷了起来
  tape(c, x0 + 20, yf - 1, 46, 13, -0.25, 7340);
}

/** 贴着报纸的镜子：左边那张揭开多少，就看见多少 */
function mirror(c, abs) {
  const { x0, y0, x1, y1 } = SHEET;
  const yf = foldY(abs);
  const peeled = yf - y0;
  // 报纸挪走以后，它盖着的镜子全露出来
  if (paper.moved()) openGlass(c, abs, y1);
  else if (peeled > 2) openGlass(c, abs, yf);
  otherSheets(c);
  const rh = peeled > 2 ? 14 + Math.min(14, peeled * 0.05) : 0;
  const top = yf - rh / 2;
  const onPaper = (k, draw) =>
    paper(k, [(x0 + x1) / 2, (top + y1) / 2], [x1 - x0 + 12, y1 - top], draw);
  onPaper(c, (k) => peeledSheet(k, yf, rh));
  if (rh === 0) return;
  // 手按着纸卷，袖子从画面右下角伸进来
  const box = [
    [x1 + 60, yf + 40],
    [156, 150],
  ];
  reachIn(c, onPaper, hand, box, [x1 + 330, yf + 250], [x1 + 8, yf + 4], 26, 7350);
}

stage(EV.mirror, (ctx, abs) => {
  // 每揭开一次，镜头往前凑一点
  const i = tryIndex(abs);
  const lean =
    0.05 *
    backOut(phase(abs, EV.peeks[i], EV.peeks[i] + 0.2)) *
    (i < 2 ? 1 - smooth(phase(abs, EV.peeks[i] + 0.6, EV.peeks[i] + 0.9)) : 1);
  const z = 2.6 + 0.06 * easeInOut(phase(abs, EV.mirror, EV.act2End)) + lean;
  const [hx, hy, hr] = handheld(abs, 3, 11);
  ctx.save();
  camera(ctx, REF[0], 790, z, hr, 540 - REF[0] + hx, 880 - 790 + hy);
  bathroom(ctx, abs);
  mirror(ctx, abs);
  bathDoorLight(ctx);
  bathLight(ctx, abs);
  motes(ctx, abs, 420, 760, 160, 160, 10, 63, "220,236,255", 0.5, 1.8);
  ctx.restore();
  bloom(ctx, 0.22, 24, 2.6);
  vignette(ctx, 0.42);
});
