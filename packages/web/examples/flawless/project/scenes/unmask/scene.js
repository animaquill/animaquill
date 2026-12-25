// 他哭了，把墨镜、口罩、帽子一样一样摘下来。
import {
  backOut,
  bloom,
  camera,
  easeIn,
  easeInOut,
  easeOut,
  handheld,
  ik2,
  inkLine,
  oval,
  paint,
  shaded,
} from "../../code/draw.js";
import { drawKid } from "../../code/kid.js";
import { vignette } from "../../code/lens.js";
import { HIM, INK } from "../../code/look.js";
import { phase, smooth } from "../../code/math.js";
import { actor, aside, person, stage } from "../../code/stage.js";
import { birthmark, disguise } from "../../code/story.js";
import { hisBackground, sunlit } from "../../code/sunset.js";
import { EV } from "../../code/timing.js";

const he = person("he", "他");

/** 他戴着的三样，从里到外画。middle 是中心，size 是宽高，都是他头的坐标：头的中心是 0, 0，单位和 drawKid 一样。 */
const WORN = {
  mask: { put: actor("mask", "口罩"), middle: [0, 100], size: [250, 110] },
  shades: { put: actor("shades", "墨镜"), middle: [0, 39], size: [240, 80] },
  cap: { put: actor("cap", "帽子"), middle: [0, -108], size: [280, 170] },
};

/** 墨镜滑下来这么多，露出眼睛 */
const SLIPPED = 34;

/** 特写：他的头在哪里、多大 */
const TEARS = [540, 700];

const TEARS_S = 3.1;

/** 摘东西的时候退远一点，看得见两只手 */
const UNMASK = [540, 780];

const UNMASK_S = 2.55;

/** 手垂在身边时在哪里，画面左边和右边；从肩到胳膊肘、从胳膊肘到手的长度 */
const REST_L = [-120, 432];

const REST_R = [120, 432];

const SHOULDER = 100;

const UPPER = 142;

const LOWER = 134;

/** a 到 b 之间，走到 k 成的那一点 */
const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];

/** 把戴着的一样东西放到它该在的地方。worn 是每样现在的样子（见 disguise），draw 在它挪过以后的坐标里画。 */
function place(c, name, [x, y], s, pose, worn, draw) {
  const { put, middle, size } = WORN[name];
  const mx = middle[0] + (worn[`${name}X`] ?? 0),
    my = middle[1] + (worn[`${name}Y`] ?? 0);
  const t = pose.tilt ?? 0;
  const center = [
    x + s * (mx * Math.cos(t) - my * Math.sin(t)),
    y + s * ((pose.headY ?? 0) + mx * Math.sin(t) + my * Math.cos(t)),
  ];
  put(c, center, [size[0] * s, size[1] * s], draw);
}

/** 画他还戴着的东西 */
function wear(c, at, s, pose, worn) {
  for (const name of Object.keys(WORN)) {
    if (!worn[name]) continue;
    const alone = { ...worn, mask: 0, shades: 0, cap: 0, [name]: 1 };
    place(c, name, at, s, pose, worn, (k) => disguise(k, at[0], at[1], s, pose, alone));
  }
}

/** 特写：墨镜滑下来，眼泪在眼睛里打转 */
function tearsWell(ctx, abs) {
  hisBackground(ctx, "behind");
  const u = easeInOut(phase(abs, EV.tears, EV.unmask[0]));
  const [hx, hy, hr] = handheld(abs, 2.5, 73);
  const pose = he.mood({
    body: "full",
    legs: "stand",
    eyes: "teary",
    brows: "sad",
    mouth: "flat",
    look: [0, 0.25],
    tears: 0.5 * smooth(phase(abs, EV.tears + 0.4, EV.unmask[0])),
    headY: 4 * u,
    arms: "down",
  });
  const worn = { cap: 1, mask: 1, shades: 1, shadesY: SLIPPED };
  // 口罩和墨镜一起把胎记挡住了，哪一样被拖开就露出来
  const uncovered = WORN.mask.put.moved() || WORN.shades.put.moved();
  const figure = (c) => {
    drawKid(c, TEARS[0], TEARS[1], TEARS_S, pose);
    if (uncovered) birthmark(c, TEARS[0], TEARS[1], TEARS_S, pose);
    wear(c, TEARS, TEARS_S, pose, worn);
  };
  ctx.save();
  camera(ctx, TEARS[0], TEARS[1] + 40, 1 + 0.1 * u, hr, hx, hy);
  he(
    ctx,
    TEARS,
    TEARS_S,
    (c) => {
      figure(c);
      sunlit(c, figure, "tears");
    },
    370,
  );
  ctx.restore();
}

/** 踩着节拍，一只手一样一样摘下来：墨镜往下拿开，口罩拉到下巴底下，帽子掀掉。太阳照在他身上越来越暖，最后他笑了一下。 */
function takeOff(ctx, abs) {
  hisBackground(ctx, "behind");
  const [t0, t1, t2] = EV.unmask;
  // 三样各离开了多少，0 到 1；墨镜和帽子接着飞出画面
  const shadesOff = (t) => easeIn(phase(t, t0, t0 + 0.2));
  const maskOff = (t) => easeInOut(phase(t, t1, t1 + 0.22));
  const capOff = (t) => easeIn(phase(t, t2, t2 + 0.24));
  const sh = shadesOff(abs),
    mk = maskOff(abs),
    cp = capOff(abs);
  const shadesOut = easeIn(phase(abs, t0 + 0.2, t0 + 0.36)),
    capOut = easeIn(phase(abs, t2 + 0.24, t2 + 0.4));
  const bounce = (t) => backOut(phase(abs, t, t + 0.18)) * (1 - phase(abs, t + 0.18, t + 0.4));
  const brave = smooth(phase(abs, t2 + 0.45, t2 + 0.7));
  const [hx, hy, hr] = handheld(abs, 2.2, 75);
  const worn = {
    cap: abs < t2 + 0.5 ? 1 : 0,
    mask: 1,
    shades: abs < t0 + 0.4 ? 1 : 0,
    shadesY: SLIPPED + 230 * sh + 520 * shadesOut,
    shadesX: 130 * sh + 140 * shadesOut,
    shadesRot: 0.55 * sh,
    maskY: 52 * mk,
    maskRot: 0.05 * mk,
    capY: -250 * cp - 520 * capOut,
    capX: 160 * cp + 160 * capOut,
    capRot: 0.45 * cp,
  };

  // 从身边伸到 grip，正好在 t 抓住，跟着东西走 hold 秒，松手，用 back 秒回到身边
  const handFor = (name, rest, grip, t, moved, hold, back) => {
    if (abs < t - 0.16 || abs > t + hold + back) return null;
    if (abs < t) {
      const k = easeOut(phase(abs, t - 0.16, t));
      return { name, k, at: mix(rest, grip, k), grip };
    }
    const m = moved(Math.min(abs, t + hold));
    const held = [grip[0] + m[0], grip[1] + m[1]];
    const k = easeInOut(phase(abs, t + hold, t + hold + back));
    return { name, k: 1 - k, at: mix(held, rest, k), grip: held };
  };
  const byShades = (t) => [130 * shadesOff(t), 230 * shadesOff(t)];
  const byMask = (t) => [0, 52 * maskOff(t)];
  const byCap = (t) => [160 * capOff(t), -250 * capOff(t)];
  const right =
    handFor("shades", REST_R, [104, 74], t0, byShades, 0.14, 0.26) ??
    handFor("cap", REST_R, [112, -62], t2, byCap, 0.2, 0.3);
  const left = handFor("mask", REST_L, [-44, 140], t1, byMask, 0.22, 0.26);
  const pose = he.mood({
    body: "bust",
    legs: "stand",
    eyes: "teary",
    brows: brave > 0.5 ? "worried" : "sad",
    mouth: abs < t1 + 0.12 ? "flat" : brave > 0.5 ? "smile" : "wobble",
    look: [0.05, 0.05],
    tears: 0.55,
    blush: 0.3 * brave,
    headY: -8 * bounce(t2) + 2.5 * Math.sin(abs * 9) * (1 - brave),
    tilt: -0.02 + 0.05 * brave,
    arms: "custom",
    handL: left?.at ?? REST_L,
    handR: right?.at ?? REST_R,
    shapeL: "hidden",
    shapeR: "hidden",
  });
  // 够墨镜的时候胳膊肘留在身边，小臂从脸下面露出来；照普通的弯法，胳膊会拐出画面，手就悬空了
  const near =
    abs < t0 - 0.16 || abs > t0 + 0.4
      ? 0
      : abs < t0
        ? easeOut(phase(abs, t0 - 0.16, t0))
        : 1 - easeInOut(phase(abs, t0 + 0.14, t0 + 0.4));
  if (near > 0) pose.elbowR = mix([150, 322], [212, 300], near);

  const figure = (c) => {
    drawKid(c, UNMASK[0], UNMASK[1], UNMASK_S, pose);
    birthmark(c, UNMASK[0], UNMASK[1], UNMASK_S, pose);
    wear(c, UNMASK, UNMASK_S, pose, worn);
  };
  const push = 0.05 * easeInOut(phase(abs, t0, EV.lock));
  const jolt = 0.015 * (bounce(t0) + bounce(t1) + bounce(t2));
  ctx.save();
  camera(ctx, UNMASK[0], UNMASK[1] + 30 * UNMASK_S, 1 + push + jolt, hr, hx, hy);
  const still = ctx.getTransform().toString();
  he(
    ctx,
    UNMASK,
    UNMASK_S,
    (c) => {
      // 画面只到衣服下摆；他被挪开，下面空出来了，才接着画腿
      if (c.getTransform().toString() !== still) pose.body = "full";
      const handR = right && follow(c, right, pose, worn, 1);
      const handL = left && follow(c, left, pose, worn, -1);
      figure(c);
      sunlit(c, figure, "unmask", 0.7 + 0.15 * (sh + mk + cp) + 0.3 * brave);
      c.save();
      c.translate(UNMASK[0], UNMASK[1]);
      c.scale(UNMASK_S, UNMASK_S);
      // 手画在拿着的东西上面；快垂到身边时就不画了
      if (right && right.at[1] <= 400) roundHand(c, handR, 1, 9601);
      if (left && left.at[1] <= 400) roundHand(c, handL, -1, 9605);
      c.translate(0, pose.headY);
      hairSprings(c, phase(abs, t2 + 0.12, t2 + 0.42));
      c.restore();
    },
    440,
  );
  ctx.restore();
}

/** 他拿着的东西被单独挪开以后，手跟过去，胳膊也伸过去（改 pose）。返回手现在在哪里。side 是 -1（画面左边）或 1。 */
function follow(c, { name, k, at, grip }, pose, worn, side) {
  const back = c.getTransform().inverse();
  let to;
  aside(() =>
    place(c, name, UNMASK, UNMASK_S, pose, worn, (m) => {
      const moved = back.multiply(m.getTransform());
      const [x, y] = [UNMASK[0] + grip[0] * UNMASK_S, UNMASK[1] + grip[1] * UNMASK_S];
      const there = moved.transformPoint({ x, y });
      to = [(there.x - x) / UNMASK_S, (there.y - y) / UNMASK_S];
    }),
  );
  const [dx, dy] = [to[0] * k, to[1] * k];
  if (Math.hypot(dx, dy) < 1e-6) return at;
  const [elbow, wrist] = ik2([side * SHOULDER, 192], at, UPPER, LOWER, side);
  const [hand, arm] = side < 0 ? ["handL", "elbowL"] : ["handR", "elbowR"];
  const bent = pose[arm] ?? elbow;
  pose[hand] = pose[arm] ? [at[0] + dx, at[1] + dy] : [wrist[0] + dx, wrist[1] + dy];
  pose[arm] = [bent[0] + dx / 2, bent[1] + dy / 2];
  return [at[0] + dx, at[1] + dy];
}

/** 他的一只圆圆的手，手指朝里弯。side 是 -1（画面左边）或 1。 */
function roundHand(c, [x, y], side, seed) {
  shaded(
    c,
    () => oval(c, x, y, 30, 29, seed, 0.8),
    HIM.skin,
    () => {
      oval(c, x + 12 * side, y + 14, 24, 18, seed + 1, 0.6);
      paint(c, "rgba(196,150,96,0.35)", null);
    },
    INK,
    4.5,
  );
  for (const dy of [-9, 5])
    inkLine(
      c,
      [
        [x - side * 2, y + dy],
        [x - side * 18, y + dy + 2],
      ],
      seed + 2 + dy,
      2.2,
      "#c99f75",
    );
}

/** 帽子一掀，头发弹起来：头顶三道往外冲的线，k 从 0 到 1，边冲边淡掉 */
function hairSprings(c, k) {
  if (k <= 0 || k >= 1) return;
  c.globalAlpha *= 1 - k;
  for (let i = 0; i < 3; i++) {
    const a = -2.3 + i * 0.6;
    const from = 190 + 30 * k,
      to = 230 + 40 * k;
    inkLine(
      c,
      [
        [Math.cos(a) * from, -40 + Math.sin(a) * from],
        [Math.cos(a) * to, -40 + Math.sin(a) * to],
      ],
      9612 + i,
      6,
      INK,
    );
  }
}

stage(EV.tears, (ctx, abs) => {
  if (abs < EV.unmask[0]) tearsWell(ctx, abs);
  else takeOff(ctx, abs);
  bloom(ctx, 0.22, 26, 2.6);
  vignette(ctx, 0.3);
});
