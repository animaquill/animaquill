// 第二天放学后的天台。书包上挂着白猫的那个人转过身，是坐在后排窗边的女生。
import {
  backOut,
  blob,
  bloom,
  blurred,
  camera,
  easeInOut,
  easeOut,
  figureMask,
  fit,
  flash,
  glow,
  groundShadow,
  H,
  handheld,
  inkLine,
  measure,
  motes,
  onFigure,
  paint,
  rimLight,
  text,
  W,
} from "../../code/draw.js";
import { drawKid } from "../../code/kid.js";
import { vignette } from "../../code/lens.js";
import { FONT, INK } from "../../code/look.js";
import { clamp, phase, smooth } from "../../code/math.js";
import {
  backpack,
  charmSwing,
  HER_AT,
  HER_S,
  ROOF,
  roofLight,
  roofReverse,
  rooftop,
} from "../../code/roof.js";
import { actor, aside, person, stage } from "../../code/stage.js";
import { disguise, toDesign } from "../../code/story.js";
import { backlit, focusLines, sunFlare } from "../../code/sunset.js";
import { beatAt, EV } from "../../code/timing.js";

const she = person("she", "她", { who: "girl" });
const he = person("he", "他");
const bag = actor("bag", "她的书包");
const alarm = actor("alarm", "惊叹号");

/** 他的伪装：帽子、口罩、墨镜 */
const FULL = { cap: 1, mask: 1, shades: 1 };

const GIRL = { who: "girl" };

/** 墨镜滑下来的那一刻 */
const SLIP = beatAt(54.5);

/** 墨镜滑到鼻梁下面多远 */
const SHADES_DOWN = 38;

/** 跳出来的字写多大，最宽能占多少，中心在哪里，歪多少 */
const ALARM_SIZE = 170;

const ALARM_ROOM = 900;

const ALARM_AT = [880, 360];

const ALARM_TILT = 0.16;

/** 马克笔字体里没有中文，中文用圆圆的那款 */
const ALARM_FONT = `${FONT.marker}, ${FONT.cn}`;

/** 她近景里的位置和大小，太阳正好在她身后 */
const HER_NEAR = [560, 790];

const HER_NEAR_S = 2.15;

/** 手柄的框：站着的全身 */
const STANDING = 850;

/** 他近景里的位置和大小 */
const HIM_NEAR = [540, 860];

const HIM_NEAR_S = 2.55;

/** 远景：他从楼梯间出来，她背对着他站在栏杆边；镜头推向她书包上的白猫 */
function wide(ctx, abs) {
  const u = easeInOut(phase(abs, EV.pushIn[0], EV.pushIn[1]));
  const z = Math.pow(3.0, u);
  const pivot = [540 + (ROOF.charm[0] - 540) * u, 960 + (ROOF.charm[1] - 960) * u];
  const target = [540, 960 - 80 * u];
  const [hx, hy, hr] = handheld(abs, 3, 61);
  ctx.save();
  camera(ctx, pivot[0], pivot[1], z, hr, target[0] - pivot[0] + hx, target[1] - pivot[1] + hy);
  rooftop(ctx);
  const her = {
    ...GIRL,
    view: "back",
    body: "full",
    legs: "stand",
    arms: "down",
    tilt: 0.02 * Math.sin(abs * 1.3),
  };
  const drawHer = (c) => drawKid(c, HER_AT[0], HER_AT[1], HER_S, her);
  // 他走出门两步停下，也是背影
  const walk = phase(abs, EV.roof, EV.roof + 0.55);
  const him = {
    view: "back",
    body: "full",
    legs: walk < 1 ? "walk" : "stand",
    walk: abs * 9,
    arms: "down",
  };
  const hs = 0.56 - 0.02 * walk;
  const hp = [236 + 90 * walk, 1282 - 20 * walk - 780 * hs];
  const drawHim = (c) => {
    drawKid(c, hp[0], hp[1], hs, him);
    disguise(c, hp[0], hp[1], hs, him, FULL);
  };
  // 两个人的影子先铺在地上，再画人
  const herFeet = [HER_AT[0], HER_AT[1] + 780 * HER_S];
  const herShadow = [HER_AT[0] - 330, 1760];
  const hisFeet = [hp[0], hp[1] + 780 * hs];
  const hisShadow = [hp[0] - 300, 1620];
  aside(() => {
    const onHer = (c) => groundShadow(c, drawHer, herFeet, 470, herShadow, 0.28, 6);
    const onHim = (c) => groundShadow(c, drawHim, hisFeet, 520, hisShadow, 0.26, 6);
    she(ctx, HER_AT, HER_S, onHer, STANDING);
    he(ctx, hp, hs, onHim, STANDING);
  });
  she(
    ctx,
    HER_AT,
    HER_S,
    (c) => {
      drawHer(c);
      backlit(c, drawHer, "herFar");
    },
    STANDING,
  );
  const [bx, by] = ROOF.bag;
  bag(ctx, [bx - 10, by - 60], [150, 136], (c) => backpack(c, charmSwing(abs)));
  he(
    ctx,
    hp,
    hs,
    (c) => {
      drawHim(c);
      backlit(c, drawHim, "himFar", 0.45, 0.3);
    },
    STANDING,
  );
  roofLight(ctx);
  motes(ctx, abs, 820, 900, 360, 260, 18, 101, "255,226,170", 0.8, 2.4);
  ctx.restore();
}

/** 太阳照在发夹上的一颗四角星，k 是闪得多大 */
function glint(ctx, x, y, r, k) {
  if (k <= 0) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(0.3);
  ctx.scale(k, k);
  ctx.globalCompositeOperation = "lighter";
  glow(ctx, 0, 0, r * 1.6, "rgba(255,236,170,0.55)");
  ctx.fillStyle = "rgba(255,255,240,0.95)";
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2,
      rr = i % 2 ? r * 0.16 : r;
    ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** 她转过身来：头发甩开，向日葵发夹闪了一下。看见全副武装的他，眨眨眼，笑着挥手 */
function turnRound(ctx, abs) {
  const t = abs - EV.turn;
  const [hx, hy, hr] = handheld(abs, 2.5, 63);
  const push = easeInOut(phase(abs, EV.turn, EV.recog));
  // 身后虚掉的夕阳
  ctx.save();
  camera(ctx, 720, 860, 1.85 + 0.08 * push, hr * 0.5, -160 + hx * 0.5, 30 + hy * 0.5);
  blurred(
    ctx,
    5.5,
    (c) => {
      rooftop(c);
      roofLight(c);
    },
    "roofBg",
  );
  ctx.restore();
  sunFlare(ctx, 820, 900, 1.15);
  const front = t >= 0.2;
  const turnK = front ? 1 - smooth(clamp((t - 0.2) / 0.32)) : 0;
  const smile = smooth(phase(abs, EV.turn + 0.52, EV.turn + 0.64));
  const wave = smooth(phase(abs, EV.turn + 0.6, EV.turn + 0.78));
  // 画面右边的手举起来挥：ua、fa 是上臂和前臂的角度，el、wr 是手肘和手腕
  const ua = 1.45 + (1.14 - 1.45) * wave,
    fa = 1.5 + (-1.45 - 1.5) * wave + (wave >= 1 ? 0.24 * Math.sin((t - 0.78) * 17) : 0);
  const el = [92 + Math.cos(ua) * 134, 192 + Math.sin(ua) * 134];
  const wr = [el[0] + Math.cos(fa) * 128, el[1] + Math.sin(fa) * 128];
  const pose = she.mood(
    front
      ? {
          ...GIRL,
          body: "full",
          legs: "stand",
          eyes: smile > 0.5 ? "happy" : t > 0.38 && t < 0.44 ? "shut" : "open",
          brows: smile > 0.5 ? "flat" : "up",
          mouth: smile > 0.5 ? "smile" : "o",
          blush: 0.2 + 0.35 * smile,
          turn: 0.75 * turnK - 0.06,
          look: [-0.25, 0.05],
          tilt: -0.05 + 0.06 * turnK + 0.03 * smile,
          headY: -4 * smile,
          arms: "custom",
          handL: [-110, 446],
          elbowR: el,
          handR: wr,
          shapeR: wave > 0.5 ? "open" : "relax",
        }
      : {
          ...GIRL,
          view: "back",
          body: "full",
          legs: "stand",
          arms: "down",
          tilt: 0.04 * Math.sin(t * 20),
        },
  );
  const [x, y] = HER_NEAR,
    s = HER_NEAR_S;
  ctx.save();
  camera(ctx, x, y, 1 + 0.05 * push, hr, hx, hy);
  const herself = (c) => {
    const drawHer = (k) => drawKid(k, x, y, s, pose);
    drawHer(c);
    backlit(c, drawHer, "herNear", 0.9, 0.16);
    // 头发甩过去的三道线
    if (t > 0.1 && t < 0.42) {
      c.save();
      c.globalAlpha = clamp(1 - Math.abs((t - 0.26) / 0.16));
      for (let i = 0; i < 3; i++)
        inkLine(
          c,
          [
            [x + 270 + i * 22, y - 200 + i * 80],
            [x + 360 + i * 16, y - 60 + i * 80],
            [x + 300 + i * 8, y + 70 + i * 80],
          ],
          9301 + i,
          6,
          "#fff",
        );
      c.restore();
    }
    if (front) {
      const k = Math.sin(Math.PI * clamp((t - 0.3) / 0.36));
      glint(c, x + (-98 + 18) * s, y + (-66 - 14 + pose.headY) * s, 46, k);
    }
  };
  // 挥起来的手也在框里
  she(ctx, HER_NEAR, s, herself, [-185, -165, 185 + 72 * wave, 480]);
  ctx.restore();
}

/** 他墨镜里映着的东西：夕阳，和一个小小的她。x、y、s、p 和画他的 drawKid 一样，shadesY 是墨镜滑下来多少 */
function lensReflections(ctx, x, y, s, p, shadesY, abs) {
  const fx = (p.turn ?? 0) * 20;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.translate(p.headX ?? 0, p.headY ?? 0);
  ctx.rotate(p.tilt ?? 0);
  ctx.translate(fx, shadesY);
  for (const sd of [-1, 1]) {
    const cx = sd * 50;
    ctx.save();
    blob(
      ctx,
      [
        [cx - 40, 14],
        [cx + 40, 14],
        [cx + 42, 60],
        [cx - 42, 60],
      ],
      9320 + sd,
      0.2,
    );
    ctx.beginPath();
    ctx.roundRect(cx - 42, 12, 84, 54, 22);
    ctx.clip();
    const g = ctx.createLinearGradient(0, 12, 0, 66);
    g.addColorStop(0, "rgba(255,176,120,0.62)");
    g.addColorStop(0.62, "rgba(232,120,128,0.5)");
    g.addColorStop(1, "rgba(70,40,70,0.6)");
    ctx.fillStyle = g;
    ctx.fillRect(cx - 50, 0, 100, 80);
    glow(ctx, cx + 16, 36, 16, "rgba(255,240,200,0.95)");
    ctx.fillStyle = "rgba(40,26,40,0.55)";
    ctx.fillRect(cx - 50, 46, 100, 3);
    // 她的剪影：短发、脖子、肩膀
    const bx = cx - 4 + Math.sin(abs * 3) * 0.6;
    ctx.fillStyle = "rgba(30,18,30,0.92)";
    ctx.beginPath();
    ctx.arc(bx, 30, 8, Math.PI, 0);
    ctx.lineTo(bx + 9, 40);
    ctx.quadraticCurveTo(bx, 42, bx - 9, 40);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(bx - 2.5, 39, 5, 6);
    ctx.beginPath();
    ctx.moveTo(bx - 4, 44);
    ctx.quadraticCurveTo(bx - 14, 46, bx - 17, 66);
    ctx.lineTo(bx + 17, 66);
    ctx.quadraticCurveTo(bx + 14, 46, bx + 4, 44);
    ctx.closePath();
    ctx.fill();
    // 太阳照着她的头发边
    ctx.strokeStyle = "rgba(255,226,170,0.7)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(bx, 30, 8, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();
    // 镜片上的反光
    ctx.strokeStyle = "rgba(255,255,255,0.5)";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(cx - 34, 30);
    ctx.lineTo(cx - 14, 18);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

/** 太阳穴上冒出来的汗，慢慢往下滑。sx、sy 是它在头上的位置，at 是墨镜滑下来以后多久冒出来 */
const DROPS = [
  { sx: -158, sy: -20, at: 0.2, seed: 9310 },
  { sx: 150, sy: 10, at: 0.32, seed: 9311 },
];

/** 他吓出来的几滴汗，跟着头上下动 */
function sweat(ctx, abs, headY) {
  for (const { sx, sy, at, seed } of DROPS) {
    const k = smooth(phase(abs, SLIP + at, SLIP + at + 0.14));
    if (k <= 0) continue;
    ctx.save();
    ctx.translate(
      HIM_NEAR[0] + sx * HIM_NEAR_S,
      HIM_NEAR[1] + (sy + headY) * HIM_NEAR_S + 40 * phase(abs, SLIP + at + 0.14, EV.run),
    );
    ctx.scale(k * 1.7, k * 1.7);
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
      seed,
      0.5,
    );
    paint(ctx, "#bfe6ff", INK, 3.5);
    ctx.restore();
  }
}

/** 他吓一跳时跳出来的字。字多了往左长，不出右边 */
function drawAlarm(ctx, abs) {
  const words = aq.param("alarm");
  const k = backOut(phase(abs, SLIP + 0.02, SLIP + 0.18));
  if (k <= 0 || !words) return;
  const size = fit(ctx, words, ALARM_SIZE, ALARM_ROOM, ALARM_FONT);
  const width = measure(ctx, words, size, ALARM_FONT);
  const at = [Math.min(ALARM_AT[0], W - 60 - width / 2), ALARM_AT[1]];
  alarm(ctx, at, [width + 50, size * 1.2], (c) => {
    c.save();
    c.translate(at[0], at[1]);
    c.rotate(ALARM_TILT);
    c.scale(k, k);
    text(c, words, 0, 0, { size, font: ALARM_FONT, fill: "#ffd166", stroke: INK, lw: 16 });
    c.restore();
  });
}

/** 他的近景：墨镜里映着夕阳和她。墨镜一滑，露出瞪大的眼睛：是她！最后他瞟向门口，想跑 */
function recognise(ctx, abs) {
  const slip = easeOut(phase(abs, SLIP - 0.05, SLIP + 0.07));
  const shock = abs >= SLIP;
  const jump = backOut(phase(abs, SLIP, SLIP + 0.16));
  const creep = easeInOut(phase(abs, EV.recog, SLIP));
  const [hx, hy, hr] = handheld(abs, 2.5, 65);
  const [jx, jy] = shock
    ? [
        Math.sin(abs * 61) * 7 * Math.exp(-(abs - SLIP) * 6),
        Math.cos(abs * 53) * 5 * Math.exp(-(abs - SLIP) * 6),
      ]
    : [0, 0];
  ctx.save();
  camera(ctx, 540, 900, 1.8, hr * 0.5, (hx + jx) * 0.5, (hy + jy) * 0.5);
  blurred(ctx, 6, (c) => roofReverse(c), "roofReverse");
  ctx.restore();
  const [x, y] = HIM_NEAR,
    s = HIM_NEAR_S;
  const eyeY = y + 36 * s;
  // 集中线指着他的眼睛，他挪到哪里就指到哪里
  let eyes;
  he(ctx, HIM_NEAR, s, (c) => (eyes = toDesign(c, x, eyeY)));
  focusLines(
    ctx,
    eyes[0],
    eyes[1],
    470,
    smooth(phase(abs, SLIP, SLIP + 0.06)) * (1 - 0.6 * phase(abs, SLIP + 0.3, EV.run)),
    abs,
  );
  const dart = smooth(phase(abs, EV.run - 0.3, EV.run - 0.18));
  const tremble = shock ? 0.06 : 0;
  const pose = he.mood({
    body: "full",
    legs: "stand",
    eyes: "wide",
    brows: shock ? "up" : "worried",
    mouth: "flat",
    look: [0.05 - 0.9 * dart + tremble * Math.sin(abs * 47), -0.02 + tremble * Math.cos(abs * 41)],
    headY: -12 * jump + 4 * creep,
    tilt: shock ? -0.03 : 0.01,
    arms: "down",
  });
  const shadesY = SHADES_DOWN * slip;
  const drawHim = (c) => {
    drawKid(c, x, y, s, pose);
    disguise(c, x, y, s, pose, { ...FULL, shadesY });
  };
  ctx.save();
  camera(ctx, x, eyeY, 1 + 0.05 * creep + 0.07 * jump, hr, hx + jx, hy + jy);
  he(ctx, HIM_NEAR, s, (c) => {
    drawHim(c);
    lensReflections(c, x, y, s, pose, shadesY, abs);
    // 夕阳正照在他脸上
    const mask = figureMask(c, drawHim, "himNear");
    const sunlight = (k) => {
      const g = k.createLinearGradient(100, 0, 1000, 0);
      g.addColorStop(0, "rgba(255,190,120,0.3)");
      g.addColorStop(1, "rgba(255,190,120,0.08)");
      k.fillStyle = g;
      k.fillRect(-2000, -2000, W + 4000, H + 4000);
    };
    onFigure(c, mask, sunlight, "screen");
    rimLight(c, mask, -1, -0.3, 5, "rgb(255,220,170)", 0.45, "lighter", 6.5);
    sweat(c, abs, pose.headY);
  });
  ctx.restore();
  if (shock) flash(ctx, 0.3 * Math.exp(-(abs - SLIP) * 14), "#fff8e8");
  drawAlarm(ctx, abs);
}

stage(EV.roof, (ctx, abs) => {
  if (abs < EV.turn) wide(ctx, abs);
  else if (abs < EV.recog) turnRound(ctx, abs);
  else recognise(ctx, abs);
  bloom(ctx, 0.22, 26, 2.6);
  vignette(ctx, 0.3);
});
