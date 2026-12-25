// 坐在床上捧着手机的他和她：手机单独挪开，手、胳膊和屏幕的光跟过去；人挪开，被子留在床上，盘着的腿露出来。
import { blob, ik2, inkLine, lerp2, oval, paint, shaded, tubePts } from "./draw.js";
import { girlSleeve, hand, sleeveArm, sub } from "./kid.js";
import { HER, HIM, INK } from "./look.js";
import { carried } from "./stage.js";

/** 捧着的手机在这里，0, 0 是头的中心，单位和 drawKid 一样 */
const PHONE_AT = [0, 236];

/** 捧着的手机的宽和高 */
const PHONE_SIZE = [92, 176];

/** 两只手在这里，左右对称 */
const HAND_AT = [50, 300];

/** 屏幕的光从这里照到脸上 */
const LIGHT_AT = [0, 330];

/** 两个人裤子的颜色、暗处的颜色和脚的颜色 */
const LEGS = {
  he: { cloth: "#3a3940", shade: "#28272d", foot: HIM.skin, width: 84 },
  she: { cloth: HER.pajamas, shade: HER.pajamasDark, foot: HER.skin, width: 74 },
};

/** 两个人的胳膊：肩膀离中间多远、上臂和小臂多长，和 drawKid 画的一样 */
const ARMS = {
  he: { shoulder: 100, upper: 142, fore: 134 },
  she: { shoulder: 92, upper: 134, fore: 128 },
};

/** 肩膀在头的中心下面这么远 */
const SHOULDER_Y = 192;

/** 松开手机的手垂在这里，被子盖着；x 朝外是正 */
const HANGING = [126, 454];

/** 胳膊肘自然垂着的时候在肩膀的哪边，按上臂的长短算，x 朝外是正 */
const ELBOW_HANGS = [0.32, 0.945];

/** 举到脸上的手，胳膊肘架在这里；x 朝外是正 */
const ELBOW_RAISED = [168, 176];

/** 上臂看着最短、最长是原来的几倍：朝着我们伸出来会短一点，伸远了画长一点 */
const UPPER_SEEN = [0.78, 1.1];

/** 小臂看着最短、最长是原来的几倍 */
const FORE_SEEN = [0.5, 1.28];

/** 手腕到手心多远 */
const PALM = 32;

/** 一只手拿的时候，手心可以在手机的这些地方，从手机的中心量，x 朝胳膊那一侧是正：先是下沿，再是侧边 */
const GRIPS = [
  [12, 72],
  [-14, 72],
  [32, 56],
  [32, 24],
  [-32, 56],
  [32, -10],
  [-32, 24],
];

/** a 离 b 多远 */
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** point 离 from 太近就推远，太远就拉近 */
function within(point, from, [least, most]) {
  const far = apart(point, from) || 1;
  return lerp2(from, point, Math.min(most, Math.max(least, far)) / far);
}

/** 肩膀在哪里，side 是 -1（画面左边）或 1 */
const shoulderOf = (who, side) => [side * ARMS[who].shoulder, SHOULDER_Y];

/** 胳膊肘自然垂着的地方 */
function hangingElbow(who, side) {
  const [x, y] = shoulderOf(who, side);
  const { upper } = ARMS[who];
  return [x + side * ELBOW_HANGS[0] * upper, y + ELBOW_HANGS[1] * upper];
}

/** 两只手捧着，手到了 wrist，胳膊肘在哪里。肘抬成了翅膀，或者小臂要往外翻，返回 undefined */
function elbowOfTwo(who, side, wrist) {
  const { upper, fore } = ARMS[who];
  const shoulder = shoulderOf(who, side);
  if (apart(wrist, shoulder) > upper + fore) return undefined;
  const [[x, y]] = ik2(shoulder, wrist, upper, fore, side);
  // 手举高了，肘垂在身子两边，不收到胸前
  const elbow = [side * Math.max(x * side, hangingElbow(who, side)[0] * side), y];
  if (y < SHOULDER_Y + 92 || wrist[0] * side > elbow[0] * side - 40) return undefined;
  return elbow;
}

/** 一只手拿着，手心在 palm：胳膊肘从垂着的地方挪一点点，够得着就行。cost 是看着有多别扭，从 awkward 算起。够不着返回 undefined */
function armOfOne(who, side, palm, awkward) {
  const { upper, fore } = ARMS[who];
  const shoulder = shoulderOf(who, side),
    rest = hangingElbow(who, side);
  const uppers = UPPER_SEEN.map((k) => k * upper),
    fores = FORE_SEEN.map((k) => k * fore + PALM);
  let elbow = rest;
  for (let i = 0; i < 40; i++) elbow = within(within(elbow, palm, fores), shoulder, uppers);
  const long = apart(elbow, palm);
  if (long < fores[0] - 4 || long > fores[1] + 4) return undefined;
  if (elbow[0] * side < 50 || elbow[1] < SHOULDER_Y + 66) return undefined;
  const cost =
    awkward +
    Math.abs(long - PALM - fore) / fore +
    Math.abs(apart(elbow, shoulder) - upper) / upper +
    apart(elbow, rest) / upper;
  return { elbow, wrist: lerp2(palm, elbow, PALM / long), cost };
}

/** 手伸到 wrist，胳膊肘朝下弯在哪里。够不着返回 undefined */
export const elbowDown = (who, side, wrist) => armOfOne(who, side, wrist, 0)?.elbow;

/**
 * 手机挪开以后，两只手各自怎么拿。hands 是没挪开时的两只手，[画面左, 画面右]，在做别的的那只是 null。
 * 先试两只手都跟过去；不顺，就由顺手的那一只拿，另一只垂下来。返回 [左, 右]，每只是 { wrist, elbow }，
 * 垂下来的是 undefined。
 */
function armsHolding(ctx, phone, s, who, at, hands) {
  const on = (x, y) => carried(ctx, phone, at, [at[0] + x, at[1] + y], s);
  const middle = on(0, 0);
  const scale = phone.value("scale"),
    turn = (phone.value("rotation") * Math.PI) / 180;
  /** 这一点在不在手机上，离边框至少 inset；inset 是负的，就往外多算一点 */
  const onPhone = (point, inset) => {
    const dx = point[0] - middle[0],
      dy = point[1] - middle[1];
    const u = dx * Math.cos(turn) + dy * Math.sin(turn),
      v = dy * Math.cos(turn) - dx * Math.sin(turn);
    const [w, h] = PHONE_SIZE;
    return Math.abs(u) < (w / 2) * scale - inset && Math.abs(v) < (h / 2) * scale - inset;
  };
  const both = hands.map((wrist, i) => {
    if (!wrist) return undefined;
    const now = on(wrist[0] - at[0], wrist[1] - at[1]);
    const elbow = elbowOfTwo(who, i ? 1 : -1, now);
    if (!elbow) return undefined;
    const palm = lerp2(now, elbow, -PALM / apart(now, elbow));
    return onPhone(palm, -4) ? { wrist: now, elbow } : undefined;
  });
  if (hands.every((each, i) => !each || both[i])) return both;
  /** 第 i 只手拿着，最顺的样子。手腕在手机后面，手就像浮着的，不算 */
  const best = (i) => {
    const side = i ? 1 : -1;
    return GRIPS.map(([x, y], nth) => armOfOne(who, side, on(side * x, y), 0.06 * nth))
      .filter((arm) => arm && !onPhone(arm.wrist, 8))
      .toSorted((a, b) => a.cost - b.cost)[0];
  };
  // 空着的手都不行，在做别的的那只手才来帮忙
  for (const free of [true, false]) {
    const [one] = [0, 1]
      .filter((i) => !!hands[i] === free)
      .map((i) => ({ i, arm: best(i) }))
      .filter(({ arm }) => arm)
      .toSorted((a, b) => a.arm.cost - b.arm.cost);
    if (one) return one.i ? [undefined, one.arm] : [one.arm, undefined];
  }
  return [undefined, undefined];
}

/** 画一条弯着的胳膊，不画手：上臂一截、小臂一截，小臂叠在上臂前面，肘是圆的。返回值和 sleeveArm 一样 */
function bentArm(ctx, who, side, { elbow, wrist }, seed) {
  const girl = who === "she";
  const p = girl ? { who: "girl" } : {};
  const [cloth, shade] = girl ? girlSleeve(p) : [HIM.hoodie, HIM.hoodieDark];
  const widths = girl ? [54, 51, 48] : [60, 57, 54];
  const spine = sub([shoulderOf(who, side), elbow]);
  /** 外侧的阴影，和 sleeveArm 画的一样 */
  const shadow = () => {
    const off = spine.map(([x, y]) => [x + 16 * side, y + 4]);
    const narrow = widths.map((w) => w * 0.7);
    blob(ctx, tubePts(off, narrow), seed + 1, 1);
    paint(ctx, shade, null);
  };
  shaded(ctx, () => blob(ctx, tubePts(spine, widths), seed, 1.1), cloth, shadow, INK, 5.5);
  const end = sleeveArm(ctx, elbow, { elbow: lerp2(elbow, wrist, 0.5), wrist }, side, p, seed + 5);
  // 两截接着的地方没有线
  const joint = tubePts([lerp2(elbow, spine[0], 0.27), elbow], [36, 36]);
  shaded(ctx, () => blob(ctx, joint, seed + 2, 0.5), cloth, shadow, null);
  return end;
}

/**
 * 胳膊照 arms 画的姿势，[画面左, 画面右]，每只是 { wrist, elbow, shape }，不给的照 pose 里原来的。胳膊、drawPhone
 * 画的手机、手一起放在 grip 里：drawKid 自己的那条胳膊缩在上臂后面，看不见。arms 留在姿势里，以后还能读。
 */
export function posedArms(pose, who, arms, drawPhone) {
  const now = { ...pose, inFront: arms };
  arms.forEach((arm, i) => {
    if (!arm) return;
    const key = i ? "R" : "L";
    const shoulder = shoulderOf(who, i ? 1 : -1);
    now[`shape${key}`] = "hidden";
    now[`elbow${key}`] = lerp2(shoulder, arm.elbow, 0.3);
    now[`hand${key}`] = lerp2(shoulder, arm.elbow, 0.6);
  });
  const skin = who === "she" ? HER.skin : HIM.skin;
  now.grip = (ctx) => {
    /** 画第 i 只胳膊，返回画它的手的函数 */
    const sleeve = (arm, i) => {
      const { wrist, ang } = bentArm(ctx, who, i ? 1 : -1, arm, 271 + 10 * i);
      const mirror = i ? !!pose.thumbFlip : !pose.thumbFlip;
      return () => hand(ctx, wrist, ang, arm.shape, mirror, 291 + 10 * i, skin);
    };
    // 在做别的的手在手机后面，拿着手机的手在手机前面
    arms.forEach((arm, i) => arm && arm.shape !== "hold" && sleeve(arm, i)());
    const hands = arms.map((arm, i) => (arm?.shape === "hold" ? sleeve(arm, i) : undefined));
    drawPhone?.(ctx);
    for (const each of hands) each?.();
  };
  return now;
}

/**
 * 两只手捧着手机的姿势，放进 drawKid 的姿势里。phone 是手机的 actor，挪到哪里手就跟到哪里：两只手不顺就一只手
 * 拿，另一只垂下来；手机不单独拖就给 null。s 是人的大小，drawBack 画手机的背面。o 里都可以不写：
 *   who           "he" 或 "she"，默认 "he"
 *   down          手机和手一起往下多少
 *   at            手机的中心在别处时，写在这里
 *   handL、handR  两只手各在哪里，不写就左右对称地捧着；打字的时候一上一下
 *   shapeL、shapeR 手形，写成 "hold" 以外的那只手在做别的，不跟着手机
 *   thumbFlip     拇指换不换到另一边，默认换
 *   drawPhone     (ctx) => {}，手机不是 drawBack 那样竖着的时候，自己把它画出来
 * 手机挪开以后，画完被子还要用 armsInFront 把手机和手再画一遍，它们才在脸和被子的前面。
 */
export function holdPhone(ctx, phone, s, drawBack, o = {}) {
  const { who = "he", down = 0, shapeL = "hold", shapeR = "hold", thumbFlip = true } = o;
  const at = o.at ?? [PHONE_AT[0], PHONE_AT[1] + down];
  const back = (c) => drawBack(c, ...at, ...PHONE_SIZE, 0);
  const grip = o.drawPhone ?? ((c) => (phone ? phone(c, at, PHONE_SIZE, back) : back(c)));
  const pose = {
    handL: o.handL ?? [-HAND_AT[0], HAND_AT[1] + down],
    handR: o.handR ?? [HAND_AT[0], HAND_AT[1] + down],
    shapeL,
    shapeR,
    thumbFlip,
    grip,
  };
  if (!phone?.moved()) return pose;
  const spots = [pose.handL, pose.handR],
    shapes = [shapeL, shapeR];
  const hands = spots.map((spot, i) => (shapes[i] === "hold" ? spot : null));
  const arms = armsHolding(ctx, phone, s, who, at, hands).map((arm, i) => {
    if (arm) return { ...arm, shape: "hold" };
    const side = i ? 1 : -1,
      key = i ? "R" : "L";
    if (hands[i]) {
      pose[`hand${key}`] = [side * HANGING[0], HANGING[1]];
      pose[`shape${key}`] = "relax";
    } else if (spots[i][1] < SHOULDER_Y) {
      const elbow = [side * ELBOW_RAISED[0], ELBOW_RAISED[1]];
      return { wrist: spots[i], elbow, shape: shapes[i] };
    }
    return undefined;
  });
  return posedArms(pose, who, arms, grip);
}

/** 手机挪开以后，伸向它的胳膊、手机和手再画一遍，盖在脸和被子的前面。x、y、s、pose 和 drawKid 的一样 */
export function armsInFront(ctx, x, y, s, pose) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  pose.grip(ctx);
  ctx.restore();
}

/** 屏幕的光从画面的哪里照上来，给 hisInBed 的 phoneAt 用。手机挪开，光跟着它。head 是头的中心 */
export const phoneLight = (ctx, phone, [x, y], s) =>
  carried(ctx, phone, [x, y + PHONE_AT[1] * s], [x, y + LIGHT_AT[1] * s]);

/**
 * 盘着的两条腿，who 是 "he" 或 "she"。坐在床上时被子盖着，平时不画；人挪开以后放进姿势里：
 *   he.moved() ? { holding: crossedLegs("he") } : {}
 */
export const crossedLegs = (who) => (ctx) => {
  const { cloth, shade, foot, width } = LEGS[who];
  const lap = [
    [-84, 424],
    [84, 424],
    [96, 520],
    [-96, 520],
  ];
  blob(ctx, lap, 6400, 1);
  paint(ctx, shade, INK, 5);
  for (const side of [1, -1]) {
    const seed = 6400 + side * 10;
    oval(ctx, -side * 88, 552, 44, 21, seed, 0.8, side * 0.12);
    paint(ctx, foot, INK, 5);
    const spine = [
      [side * 50, 440],
      [side * 118, 452],
      [side * 172, 486],
      [side * 104, 520],
      [-side * 48, 544],
    ];
    const widths = [1, 0.95, 0.86, 0.76, 0.62].map((k) => k * width);
    shaded(
      ctx,
      () => blob(ctx, tubePts(spine, widths), seed + 1, 1.2),
      cloth,
      () => {
        inkLine(
          ctx,
          spine.map(([x, y]) => [x, y + width * 0.34]),
          seed + 2,
          width * 0.3,
          shade,
        );
      },
      INK,
      5.5,
    );
  }
};
