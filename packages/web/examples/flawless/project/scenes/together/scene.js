// 他笑了。她用指尖描了一圈那块胎记，两张脸凑到一起。
import {
  backOut,
  blob,
  bloom,
  blurred,
  bokehDisc,
  camera,
  devScale,
  easeIn,
  easeInOut,
  easeOut,
  flash,
  glow,
  H,
  handheld,
  hash,
  ik2,
  inkLine,
  motes,
  oval,
  paint,
  shaded,
  tubePts,
} from "../../code/draw.js";
import { drawKid } from "../../code/kid.js";
import { vignette } from "../../code/lens.js";
import { HER, INK } from "../../code/look.js";
import { HER_MARK, markPoint } from "../../code/marks.js";
import { phase, smooth } from "../../code/math.js";
import { actor, aside, carried, person, stage } from "../../code/stage.js";
import { birthmark, layNote, mapleLeaf, MARK_AT, penHeart, px, redNote } from "../../code/story.js";
import { backlit, herBackground, hisBackground, sunlit } from "../../code/sunset.js";
import { beatAt, EV } from "../../code/timing.js";

const he = person("he", "他");
const her = person("her", "她", { who: "girl" });
const herHand = actor("herHand", "她伸过来的手", {}, { round: true });
const note = actor("note", "红笔字");
const hearts = actor("hearts", "爱心", {}, { sparse: true });

/** 他笑的时候：头在哪里、多大 */
const LAUGH = [540, 780];

const LAUGH_S = 2.15;

/** 从这一刻起他慢慢收住笑，眼睛还湿着，看着她 */
const SETTLE = 47.07;

/** 两个人并排站：他和她的头在哪里、多大 */
const HE = [350, 820];

const HE_S = 1.6;

const SHE = [728, 930];

const SHE_S = 1.45;

/** 凑近看时胎记停在画面的这里，镜头放大这么多。和片子开头圈出胎记的特写是同一个位置、同样大。 */
const MARK = [560, 900];

const CLOSE = 4 / HE_S;

/** 她的指尖碰到胎记旁边、描完一圈、按到胎记上的时刻 */
const TRACE = EV.touch + 0.14;

const TRACED = beatAt(95);

const REST = 48.55;

/** 从这一刻起写红笔字，写这么久；写完开始飘爱心 */
const WRITE = beatAt(102);

const WRITE_FOR = 0.6;

/** 红笔字的左边和最后一行的下边在画面的哪里：下面是他的头发和爱心，折成几行就往上长 */
const NOTE_AT = [250, 475];

/** 红笔字多大，最多多宽、多高 */
const NOTE_SIZE = 110;

const NOTE_ROOM = [770, 250];

/** 她左边的肩，和手垂下来时在哪里（她头的坐标：头的中心是 0, 0，单位和 drawKid 一样） */
const SHOULDER = [-92, 192];

const HANGING = [-120, 432];

/** 从手腕到指尖多长，手指指的方向 */
const POINT_LEN = 98;

const POINTING = -2.25;

/** 指尖最后按在胎记正中（他头的坐标） */
const TOUCH_AT = [MARK_AT[0] - 12, MARK_AT[1] - 10];

/** a 到 b 之间，走到 k 成的那一点 */
const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];

/** 太阳低低的，在镜头里散开一团光和几个光斑 */
function lowSun(ctx, x, y, a = 1) {
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  glow(ctx, x, y, 340, `rgba(255,210,150,${(0.35 * a).toFixed(3)})`);
  for (const [k, r, alpha] of [
    [0.35, 42, 0.1],
    [0.6, 26, 0.09],
    [0.9, 64, 0.07],
  ]) {
    bokehDisc(ctx, x + (540 - x) * k * 2, y + (900 - y) * k * 2, r, "255,220,170", alpha * a);
  }
  ctx.restore();
}

/** 他大笑，身后的光散开来；笑停了，镜头朝他的脸颊推过去，接着就是下一个特写 */
function laugh(ctx, abs) {
  hisBackground(ctx, "behind him");
  const t = abs - EV.laugh;
  const settle = smooth(phase(abs, SETTLE, SETTLE + 0.22));
  const calm = settle > 0.5;
  const [hx, hy, hr] = handheld(abs, 3, 81);
  const pose = he.mood({
    body: "full",
    legs: "stand",
    eyes: calm ? "open" : "happy",
    look: [0, 0.06],
    brows: calm ? "flat" : "up",
    mouth: calm ? "smile" : "laugh",
    tears: 0.3,
    blush: 0.3 * settle,
    headY: Math.abs(Math.sin(t * 13)) * -8 * (1 - settle),
    tilt: 0.05 * Math.sin(t * 9) * (1 - settle) + 0.03 * settle,
    arms: "pockets",
  });
  const burst = backOut(phase(abs, EV.laugh, EV.laugh + 0.25));
  sunburst(ctx, t, burst, settle);
  // 绕着胎记推，把它带到特写里停的地方
  const mark = markPoint(LAUGH[0], LAUGH[1], LAUGH_S, { tilt: 0.03 });
  const push = easeIn(phase(abs, SETTLE + 0.1, EV.touch));
  ctx.save();
  camera(
    ctx,
    mark[0],
    mark[1],
    (1.04 + 0.06 * (1 - burst)) * (1 + 0.32 * push),
    hr,
    hx + (MARK[0] - mark[0]) * 0.4 * push,
    hy + (MARK[1] - mark[1]) * 0.4 * push,
  );
  const figure = (c) => {
    drawKid(c, LAUGH[0], LAUGH[1], LAUGH_S, pose);
    birthmark(c, LAUGH[0], LAUGH[1], LAUGH_S, pose);
  };
  he(ctx, LAUGH, LAUGH_S, (c) => {
    figure(c);
    sunlit(c, figure, "him", 1.3);
  });
  ctx.restore();
  flash(ctx, 0.35 * Math.exp(-t * 10), "#fff6e0");
}

/** 他身后散开的暖光：burst 是散开多少；笑停了（settle 到 1），一道道的光就收了 */
function sunburst(ctx, t, burst, settle) {
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  glow(ctx, 540, 760, 900, `rgba(255,214,150,${(0.3 * burst).toFixed(3)})`);
  ctx.globalAlpha = 0.16 * burst * (1 - 0.85 * settle);
  ctx.fillStyle = "#fff1cf";
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + t * 0.4;
    ctx.beginPath();
    ctx.moveTo(540, 760);
    ctx.lineTo(540 + Math.cos(a) * 1500, 760 + Math.sin(a) * 1500);
    ctx.lineTo(540 + Math.cos(a + 0.16) * 1500, 760 + Math.sin(a + 0.16) * 1500);
    ctx.fill();
  }
  ctx.restore();
}

/** 他：一圈描完就笑着闭上眼，指尖按上来时把脸靠过去 */
function hisPose(abs) {
  const close = smooth(phase(abs, TRACED - 0.06, TRACED + 0.12));
  const lean = smooth(phase(abs, REST - 0.12, REST + 0.3));
  return {
    body: "full",
    legs: "stand",
    eyes: close > 0.5 ? "happy" : "open",
    look: [0.55, 0.08],
    brows: "flat",
    mouth: "smile",
    blush: 0.3 + 0.2 * close,
    tears: 0.28 * (1 - smooth(phase(abs, EV.level - 0.5, EV.level))),
    tilt: 0.02 + 0.08 * lean,
    arms: "pockets",
  };
}

/** 他头的坐标里的一点，在画面的哪里 */
function onHim(pose, [x, y]) {
  const t = pose.tilt ?? 0;
  return [
    HE[0] + HE_S * ((pose.headX ?? 0) + x * Math.cos(t) - y * Math.sin(t)),
    HE[1] + HE_S * ((pose.headY ?? 0) + x * Math.sin(t) + y * Math.cos(t)),
  ];
}

/** 指尖绕着胎记走的一圈（他头的坐标），u 从 0 到 1。从右下角手伸进来的地方起，先走外侧，躲开眼睛。 */
function ringPoint(u) {
  const a = 0.9 - u * Math.PI * 2 * 1.08;
  const x = Math.cos(a) * 62,
    y = Math.sin(a) * 47;
  const cx = MARK_AT[0] - 6,
    cy = MARK_AT[1] - 3;
  return [cx + x * Math.cos(0.3) - y * Math.sin(0.3), cy + x * Math.sin(0.3) + y * Math.cos(0.3)];
}

/**
 * 她的左胳膊这一刻的手腕和胳膊肘（她头的坐标，她的头在 at）：指尖从画面外伸进来，绕胎记一圈，按在上面，最后把手
 * 放下。inFront 是手还在他脸上，要画在他前面。follow 把他身上的一点换到他被拖开以后的地方：指尖跟着他的脸走。
 */
function reaching(abs, him, at, follow) {
  const wristFor = (tip) => [
    (tip[0] - at[0]) / SHE_S - Math.cos(POINTING) * POINT_LEN,
    (tip[1] - at[1]) / SHE_S - Math.sin(POINTING) * POINT_LEN,
  ];
  let spot; // 指尖点在他头上的哪里
  if (abs < TRACED) spot = ringPoint(easeInOut(phase(abs, TRACE, TRACED)));
  else {
    const k = easeInOut(phase(abs, TRACED + 0.04, REST));
    const [x, y] = mix(ringPoint(1), TOUCH_AT, k);
    const lift = Math.sin(Math.PI * k) * 14;
    spot = [x + lift, y - lift];
  }
  const tip = onHim(him, spot);
  const near = wristFor(tip);
  let wrist = wristFor(follow(tip));
  // 胳膊肘低低地留在身边，像伸手去碰旁边人的脸；他被拖远了，胳膊肘跟过去一半
  let elbow = [(near[0] + wrist[0]) / 2 + 62, (near[1] + wrist[1]) / 2 + 122];
  if (abs < TRACE) {
    const outside = 1 - easeOut(phase(abs, EV.touch, TRACE));
    for (const each of [wrist, elbow]) {
      each[0] += 150 * outside;
      each[1] += 260 * outside;
    }
  }
  const back = smooth(phase(abs, EV.level, EV.level + 0.16));
  if (back > 0) {
    wrist = mix(wrist, HANGING, back);
    elbow = mix(elbow, ik2(SHOULDER, HANGING, 134, 128, -1)[0], back);
  }
  return { wrist, elbow, inFront: back < 0.5 };
}

/** 手掌的中心离手腕多远 */
const PALM = 24;

/**
 * 她的左胳膊和伸出食指的手，画在他前面，坐标是她头的坐标。手能单独拖，拖到哪里，袖子伸到哪里；框连着它后面的
 * 一截小臂。
 */
function armInFront(c, arm, seed) {
  const [x, y] = arm.wrist;
  const palm = [x + Math.cos(POINTING) * PALM, y + Math.sin(POINTING) * PALM];
  const wrist = carried(c, herHand, palm, arm.wrist);
  const elbow = arm.elbow.map((v, i) => v + 0.5 * (wrist[i] - arm.wrist[i]));
  sleeve(c, elbow, wrist, seed);
  herHand(c, palm, [-78, -89, 85, 130], (h) => pointingHand(h, arm.wrist, seed + 3));
}

/** 从肩到手腕的袖子 */
function sleeve(c, elbow, wrist, seed) {
  const cuffStart = [
    elbow[0] + (wrist[0] - elbow[0]) * 0.86,
    elbow[1] + (wrist[1] - elbow[1]) * 0.86,
  ];
  const m1 = [(SHOULDER[0] + elbow[0]) / 2, (SHOULDER[1] + elbow[1]) / 2],
    m2 = [(elbow[0] + cuffStart[0]) / 2, (elbow[1] + cuffStart[1]) / 2];
  shaded(
    c,
    () =>
      blob(
        c,
        tubePts([SHOULDER, m1, elbow, m2, cuffStart], [54, 50, 46, 43, 40], true, false),
        seed,
        1,
      ),
    HER.cardigan,
    () => {
      blob(
        c,
        tubePts(
          [m1, elbow, m2, cuffStart].map(([x, y]) => [x + 12, y + 4]),
          [34, 32, 30, 28],
          true,
          false,
        ),
        seed + 1,
        1,
      );
      paint(c, HER.cardiganDark, null);
    },
    INK,
    5,
  );
  blob(c, tubePts([cuffStart, wrist], [42, 38], false, false), seed + 2, 0.8);
  paint(c, HER.cardiganDark, INK, 4.5);
}

/** 松松握着，只伸出食指的手。at 是手腕在哪里 */
function pointingHand(c, at, seed) {
  c.save();
  c.translate(...at);
  c.rotate(POINTING);
  shaded(
    c,
    () =>
      blob(
        c,
        [
          [-8, -24],
          [26, -30],
          [46, -22],
          [54, -4],
          [48, 20],
          [26, 28],
          [-8, 24],
        ],
        seed,
        0.8,
      ),
    HER.skin,
    () => {
      oval(c, 20, 14, 22, 12, seed + 1, 0.6);
      paint(c, "rgba(196,150,96,0.3)", null);
    },
    INK,
    4.5,
  );
  shaded(
    c,
    () =>
      blob(
        c,
        tubePts(
          [
            [40, -12],
            [68, -13],
            [92, -11],
          ],
          [21, 19, 17],
        ),
        seed + 2,
        0.5,
      ),
    HER.skin,
    null,
    INK,
    4.5,
  );
  inkLine(
    c,
    [
      [82, -16],
      [90, -15],
    ],
    seed + 3,
    2.2,
    "#e7b9a3",
  );
  for (const y of [2, 14])
    inkLine(
      c,
      [
        [30, y],
        [48, y + 2],
      ],
      seed + 4 + y,
      2,
      "#c99f75",
    );
  c.restore();
}

/** 指尖画出来的一圈光：跟着手指走，合上时亮一下，碎成光点往上飘；指尖按下去，胎记暖起来，漾开一圈 */
function lightRing(ctx, abs, him) {
  const u = easeInOut(phase(abs, TRACE, TRACED));
  if (u <= 0) return;
  const fade = 1 - smooth(phase(abs, TRACED + 0.2, TRACED + 0.85));
  const flare = abs > TRACED ? Math.exp(-(abs - TRACED) * 6) : 0;
  const still = devScale(ctx);
  he(ctx, HE, HE_S, (c) => {
    // 光的粗细按画面算，镜头再近也一样粗；他自己放大缩小时才跟着变
    const grown = devScale(c) / still;
    const wide = (pixels) => px(c, pixels) * grown;
    c.save();
    c.translate(HE[0], HE[1]);
    c.scale(HE_S, HE_S);
    c.translate(him.headX ?? 0, him.headY ?? 0);
    c.rotate(him.tilt ?? 0);
    c.globalCompositeOperation = "lighter";
    if (fade > 0) {
      const n = Math.max(2, Math.ceil(60 * u));
      c.lineCap = "round";
      c.lineJoin = "round";
      for (const [width, rgb, a] of [
        [56, "255,190,110", 0.16],
        [24, "255,212,150", 0.36],
        [9, "255,248,226", 1],
      ]) {
        c.strokeStyle = `rgba(${rgb},${Math.min(1, a * fade * (1 + 1.2 * flare)).toFixed(3)})`;
        c.lineWidth = wide(width);
        c.beginPath();
        for (let i = 0; i <= n; i++) {
          const [x, y] = ringPoint((i / n) * u);
          if (i) c.lineTo(x, y);
          else c.moveTo(x, y);
        }
        c.stroke();
      }
    }
    const warm =
      smooth(phase(abs, REST - 0.05, REST + 0.3)) *
      (1 - smooth(phase(abs, EV.level, EV.level + 0.3)));
    if (warm > 0) {
      glow(c, TOUCH_AT[0], TOUCH_AT[1], 90, `rgba(255,200,140,${(0.32 * warm).toFixed(3)})`);
      const ripple = phase(abs, REST, REST + 0.7);
      if (ripple > 0 && ripple < 1) {
        c.strokeStyle = `rgba(255,230,180,${(0.7 * (1 - ripple)).toFixed(3)})`;
        c.lineWidth = wide(10 * (1 - ripple) + 2);
        const out = easeOut(ripple);
        c.beginPath();
        c.ellipse(TOUCH_AT[0], TOUCH_AT[1], 20 + 110 * out, 16 + 90 * out, 0.3, 0, Math.PI * 2);
        c.stroke();
      }
    }
    const t = phase(abs, TRACED, TRACED + 1.1);
    if (t > 0 && t < 1) {
      for (let i = 0; i < 14; i++) {
        const [x, y] = ringPoint(i / 14);
        const go = easeOut(t) * (0.5 + 0.5 * hash(i * 3.1));
        const sx = x + (x - MARK_AT[0]) * 0.6 * go,
          sy = y + (y - MARK_AT[1]) * 0.6 * go - 70 * go;
        const a = (1 - t) * (0.6 + 0.4 * Math.sin(abs * 20 + i));
        spark(c, sx, sy, wide(9 + 7 * hash(i * 1.7)), a);
      }
    }
    c.restore();
  });
}

/** 一颗四个尖的小光点，r 是大小，a 是亮度 */
function spark(c, x, y, r, a) {
  if (a <= 0.01) return;
  glow(c, x, y, r * 2.4, `rgba(255,226,170,${(0.5 * a).toFixed(3)})`);
  c.fillStyle = `rgba(255,252,236,${a.toFixed(3)})`;
  c.beginPath();
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4;
    const far = i % 2 ? r * 0.2 : r;
    c[i ? "lineTo" : "moveTo"](x + Math.cos(angle) * far, y + Math.sin(angle) * far);
  }
  c.closePath();
  c.fill();
}

/** 一个镜头到底：先凑近看她的指尖描那块胎记，再拉开，看见两个人并排站在天台上；她踮起脚，脸凑到他旁边 */
function sideBySide(ctx, abs) {
  const tiptoe = smooth(phase(abs, EV.level + 0.15, EV.level + 0.5));
  const mark = markPoint(HE[0], HE[1], HE_S, { tilt: 0.1 });
  const [hx, hy, hr] = handheld(abs, 2, 85);
  const near =
    CLOSE *
    (0.93 + 0.07 * easeOut(phase(abs, EV.touch, EV.touch + 0.6))) *
    (1 + 0.035 * easeInOut(phase(abs, EV.touch + 0.6, EV.pull)));
  const away = easeInOut(phase(abs, EV.pull, EV.level));
  const zoom =
    (abs < EV.pull ? near : Math.pow(CLOSE * 1.035, 1 - away)) *
    (1 + 0.05 * smooth(phase(abs, EV.level, EV.act4End)));
  // 胎记在画面的哪里
  const at = [MARK[0] + (mark[0] - MARK[0]) * away + hx, MARK[1] + (mark[1] - MARK[1]) * away + hy];
  // 身后的天台和夕阳虚着，动得比人少
  ctx.save();
  camera(
    ctx,
    mark[0],
    mark[1],
    1 + (zoom - 1) * 0.35,
    0,
    (at[0] - mark[0]) * 0.35,
    (at[1] - mark[1]) * 0.35,
  );
  herBackground(ctx, abs, 1.6, "sunset");
  ctx.restore();

  const him = he.mood(hisPose(abs));
  const herHead = [SHE[0], SHE[1] - 100 * tiptoe];
  // 框套住露出来的身子，到画面下边为止：凑近时到胸口，拉开以后到小腿。他右边窄一点，头发和胳膊肘中间露出来的是她
  const down = (head, s) => (H - 20 - at[1] - (head[1] - mark[1]) * zoom) / (s * zoom);
  const hisBox = [-210, -200, 180, down(HE, HE_S)];
  ctx.save();
  camera(ctx, mark[0], mark[1], zoom, hr, at[0] - mark[0], at[1] - mark[1]);
  let his, hers; // 两个人各自被拖到哪里以后的坐标
  aside(() => {
    he(ctx, HE, HE_S, (c) => (his = c.getTransform()), hisBox);
    her(ctx, herHead, SHE_S, (c) => (hers = c.getTransform()), down(herHead, SHE_S));
  });
  const across = hers.inverse().multiply(his);
  const arm = reaching(abs, him, herHead, ([x, y]) => {
    const there = across.transformPoint({ x, y });
    return [there.x, there.y];
  });
  const pose = her.mood({
    who: "girl",
    body: "full",
    legs: "stand",
    eyes: abs < EV.level - 0.1 ? "open" : "happy",
    look: [-0.75, 0.06],
    brows: "flat",
    mouth: abs < EV.level ? "smile" : "grin",
    blush: 0.6,
    tilt: abs < EV.level ? -0.06 : -0.12 * tiptoe,
    arms: "custom",
    handL: arm.wrist,
    elbowL: arm.elbow,
    shapeL: arm.inFront ? "hidden" : "relax",
  });
  const herFigure = (c) => drawKid(c, herHead[0], herHead[1], SHE_S, pose);
  const drawHer = (ground) =>
    her(
      ground,
      herHead,
      SHE_S,
      (c) => {
        herFigure(c);
        const [lx, ly] = markPoint(herHead[0], herHead[1], SHE_S, pose, HER_MARK);
        const turned = -0.3 + (pose.tilt ?? 0);
        mapleLeaf(c, lx, ly, 34 * SHE_S, turned, 9590, 1, "#e2483f", 3 * SHE_S);
        backlit(c, herFigure, "her", 0.75, 0.12);
      },
      down(herHead, SHE_S),
    );
  // 镜头贴着他的时候，她在旁边是虚的
  const soft = 6 * Math.min(1, Math.max(0, (zoom - 1.06) / (CLOSE - 1.06)));
  if (soft > 0.3) blurred(ctx, soft, drawHer, "her soft");
  else drawHer(ctx);
  const hisFigure = (c) => {
    drawKid(c, HE[0], HE[1], HE_S, him);
    birthmark(c, HE[0], HE[1], HE_S, him);
  };
  he(
    ctx,
    HE,
    HE_S,
    (c) => {
      hisFigure(c);
      backlit(c, hisFigure, "him", 0.7, 0.1);
    },
    hisBox,
  );
  if (arm.inFront)
    her(
      ctx,
      herHead,
      SHE_S,
      (c) => {
        c.save();
        c.translate(herHead[0], herHead[1]);
        c.scale(SHE_S, SHE_S);
        armInFront(c, arm, 9620);
        c.restore();
      },
      down(herHead, SHE_S),
    );
  lightRing(ctx, abs, him);
  ctx.restore();
  // 夕阳里的浮尘
  motes(ctx, abs, 600, 860, 480, 640, 26, 93, "255,228,176", 0.9 * (0.5 + 0.5 * (1 - away)), 3);
  lowSun(ctx, 880 + 60 * (1 - away), 1000 - 180 * (1 - away), 0.9);
  writeNote(ctx, phase(abs, WRITE, WRITE + WRITE_FOR));
  if (abs > WRITE + WRITE_FOR) floatHearts(ctx, abs - WRITE - WRITE_FOR);
}

/** 两个人头顶上的红笔字，从左往右写，写到 written（0 到 1） */
function writeNote(ctx, written) {
  const words = aq.param("note");
  if (!words.trim() || written <= 0) return;
  const [x, bottom] = NOTE_AT;
  const made = layNote(ctx, words, NOTE_SIZE, NOTE_ROOM);
  const { size, wide, high } = made;
  note(ctx, [x + wide / 2, bottom - high / 2], [wide + 40, high + size * 0.3], (c) =>
    redNote(c, made, x, bottom, written, -0.04),
  );
}

/** 字下面一直往上飘的四颗爱心，t 是飘了几秒 */
function floatHearts(ctx, t) {
  const still = devScale(ctx);
  hearts(ctx, [540, 560], [560, 220], (c) => {
    // penHeart 的大小按画面算，这一组放大缩小时要自己乘上
    const grown = devScale(c) / still;
    for (let i = 0; i < 4; i++) {
      const k = (t * 0.8 + i * 0.25) % 1;
      c.save();
      c.globalAlpha = 1 - k;
      penHeart(c, 300 + i * 160, 640 - k * 160, (30 + (i % 2) * 10) * grown, 1, 9610 + i);
      c.restore();
    }
  });
}

stage(EV.laugh, (ctx, abs) => {
  if (abs < EV.touch) laugh(ctx, abs);
  else sideBySide(ctx, abs);
  bloom(ctx, 0.22, 26, 2.6);
  vignette(ctx, 0.3);
});
