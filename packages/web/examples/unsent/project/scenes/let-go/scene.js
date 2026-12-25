// 他按下发送，把手机扣在被子上，伸手关了灯；黑暗里又把手机拿了起来。
import {
  blob,
  bloom,
  blurred,
  camera,
  glow,
  H,
  inkLine,
  paint,
  rr,
  shake,
  vgrad,
  W,
} from "../../code/draw.js";
import {
  hisArmsInFront,
  hisDuvet,
  hisInBed,
  hisPhoneBack,
  hisRoom,
  ROOM,
} from "../../code/his-room.js";
import { crossedLegs, elbowDown, holdPhone, posedArms } from "../../code/in-bed.js";
import { kick, softStart, vignette } from "../../code/lens.js";
import { INK } from "../../code/look.js";
import { lerp, phase, smooth } from "../../code/math.js";
import { actor, aside, carried, person, stage } from "../../code/stage.js";
import { BAR, EV } from "../../code/timing.js";

const he = person("he", "他");
const phone = actor("phone", "他的手机");

/** 他的头在房间的这里，比别的镜头靠左一点，够得着台灯 */
const HIM_AT = [420, 640];

/** 他在房间里画多大 */
const HIS_S = 0.95;

/** 捧在手里的手机，中心在这里；0, 0 是头的中心，单位和 drawKid 一样，下面几个也是 */
const HELD = [0, 236];

/** 放下手机以后，左手搭在腿上 */
const REST_LEFT = [-40, 460];

/** 放下手机以后，右手搭在腿上 */
const REST_RIGHT = [40, 460];

/** 又把手机拿起来，右手停在这里 */
const LIFTED = [52, 300];

/** 手机的宽和高，单位和 drawKid 一样 */
const PHONE_SIZE = [92, 176];

/** 手机扣在被子上的地方，在房间里的坐标 */
const LYING = [HIM_AT[0] + 120, 1040];

/** 扣着的手机从侧面看，宽和厚 */
const SLAB = [160, 44];

/** 手机的颜色，从侧面看 */
const PHONE_EDGE = "#1d2333";

/** 胳膊够得着这么远，再远就把袖子拉长 */
const REACH = 255;

/** 盖着他的被子从床边垂下来的一角 */
const DRAPE = [
  [520, 980],
  [400, 972],
  [320, 986],
  [252, 1008],
  [230, 1060],
  [226, 1150],
  [250, 1226],
  [330, 1258],
  [420, 1250],
  [500, 1200],
  [520, 1100],
];

/** 垂下来的一角上的星星 */
const DRAPE_STARS = [
  [300, 1080],
  [410, 1150],
  [330, 1200],
];

/** 垂下来的一角上的褶子：线、种子、粗细、颜色 */
const DRAPE_FOLDS = [
  [
    [
      [270, 1040],
      [290, 1130],
      [280, 1220],
    ],
    3851,
    4,
    "rgba(30,40,80,0.45)",
  ],
  [
    [
      [350, 1010],
      [370, 1110],
      [350, 1230],
    ],
    3852,
    4,
    "rgba(30,40,80,0.45)",
  ],
  [
    [
      [256, 1018],
      [320, 998],
      [400, 984],
      [500, 990],
    ],
    3853,
    8,
    "rgba(200,215,255,0.35)",
  ],
];

/** 被子从他腿上滑到床边、垂下来的一角。dark 是关了灯，0 到 1 */
function duvetCorner(c, dark) {
  const shape = () => blob(c, DRAPE, 3850, 2);
  shape();
  const cloth = vgrad(c, 990, 1256, [
    [0, "#5b74a6"],
    [1, "#3b4f7c"],
  ]);
  paint(c, cloth, INK, 6);
  c.save();
  shape();
  c.clip();
  c.fillStyle = "rgba(230,236,255,0.55)";
  for (const [x, y] of DRAPE_STARS) {
    c.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2 - Math.PI / 2,
        r = k % 2 ? 4 : 10;
      c.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    }
    c.fill();
  }
  for (const fold of DRAPE_FOLDS) inkLine(c, ...fold);
  if (dark > 0) {
    c.fillStyle = `rgba(6,10,30,${(0.5 * dark).toFixed(3)})`;
    c.fillRect(200, 960, 320, 320);
  }
  c.restore();
}

/** 盖着他的整床被子 */
function duvet(c, dark) {
  duvetCorner(c, dark);
  hisDuvet(c, dark);
}

/** 这一刻演到哪里，都是 0 到 1，除了 sent（发出去了没有）、holding（手机还捧在手里） */
function beats(abs) {
  const sent = abs >= EV.send1;
  return {
    sent,
    holding: abs < EV.room + 0.02,
    creep: smooth(phase(abs, EV.type2[1], EV.send1)), // 发送之前镜头慢慢凑近
    jolt: kick(abs, EV.send1, 0.12), // 按下发送震的一下
    flare: sent ? Math.exp(-(abs - EV.send1) / 0.22) : 0, // 屏幕的光在脸上一跳
    after: smooth(phase(abs, EV.send1, EV.room)), // 发送以后画面冷下来
    pull: smooth(phase(abs, EV.send1 + 0.12, EV.room + 0.32)), // 镜头从脸上退到整个房间
    settle: softStart(phase(abs, EV.room + 0.32, BAR(8))), // 退完以后还慢慢往后
    down: smooth(phase(abs, EV.room + 0.02, EV.room + 0.32)), // 手机放到被子上
    reach: smooth(phase(abs, EV.lampOff - 0.34, EV.lampOff - 0.03)), // 左手伸向台灯
    back: smooth(phase(abs, EV.lampOff + 0.05, EV.lampOff + 0.3)), // 左手收回来
    grab: smooth(phase(abs, EV.lampOff + 0.02, EV.lampOff + 0.14)), // 右手去够手机
    lift: smooth(phase(abs, EV.lampOff + 0.13, BAR(8))), // 又把手机拿起来
  };
}

/** a 到 b 的路上走了 k 的一点 */
const between = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k)];

/** 头的坐标换成房间的坐标：他没被挪开时，他身上的一点在哪里 */
const inRoom = ([x, y]) => [HIM_AT[0] + x * HIS_S, HIM_AT[1] + y * HIS_S];

/** 跟着他画：draw 用的还是房间的坐标。handX 是他左手的手腕在哪里（头的坐标）：伸向台灯时，框跟过去 */
const onHim = (c, draw, handX = 0) =>
  he(c, HIM_AT, HIS_S, draw, [Math.min(-218, handX - 115), -200, 214, 360]);

/** 房间里不动的一点，换成头的坐标。他被挪开以后，手还是伸得到台灯和手机那里 */
function fromHead(c, point) {
  let at = point;
  if (he.moved()) {
    const view = c.getTransform();
    aside(() =>
      onHim(c, (k) => {
        const there = k.getTransform().inverse().multiply(view).transformPoint({
          x: point[0],
          y: point[1],
        });
        at = [there.x, there.y];
      }),
    );
  }
  return [(at[0] - HIM_AT[0]) / HIS_S, (at[1] - HIM_AT[1]) / HIS_S];
}

/** 反过来：头的坐标里的一点，他被挪开以后在房间的哪里 */
function fromHim(c, point) {
  const at = inRoom(point);
  if (!he.moved()) return at;
  const view = c.getTransform().inverse();
  let there;
  aside(() =>
    onHim(c, (k) => {
      there = view.multiply(k.getTransform()).transformPoint({ x: at[0], y: at[1] });
    }),
  );
  return [there.x, there.y];
}

/** 手机的背面，中心在房间的 at，高压扁到 tall 倍，歪 rot */
const backOfPhone = (c, at, tall = 1, rot = 0) =>
  hisPhoneBack(c, ...at, PHONE_SIZE[0] * HIS_S, PHONE_SIZE[1] * HIS_S * tall, rot);

/** 竖着的手机有多大，给手柄用 */
const UPRIGHT = PHONE_SIZE.map((v) => v * HIS_S);

/** 从侧面看的手机，中心在 at，歪 rot。lift 是拿起来了多少，越高越看得见背面 */
function slab(c, at, rot, lift = 0) {
  c.save();
  c.translate(...at);
  c.rotate(rot);
  rr(c, -SLAB[0] / 2, -SLAB[1] / 2 - 30 * lift, SLAB[0], SLAB[1] + 90 * lift, 14);
  paint(c, PHONE_EDGE, INK, 5);
  c.restore();
}

/** 正在放下、扣在被子上的手机：先是竖着的，越放越扁，最后是一道黑边 */
function phoneOnDuvet(c, { down }) {
  const at = between(fromHim(c, HELD), LYING, down);
  if (down < 0.6) {
    phone(c, at, UPRIGHT, (k) => backOfPhone(k, at, 1 - down, 0.2 * down));
    return;
  }
  phone(c, at, SLAB, (k) => {
    slab(k, at, 0.12);
    k.save();
    k.translate(...at);
    k.rotate(0.12);
    const shine = [
      [-66, -12],
      [60, -14],
    ];
    inkLine(k, shine, 3796, 2, "rgba(170,190,230,0.35)", 0.3);
    k.restore();
  });
}

/** 正在拿起来的手机，中心在房间的 at：先是一道黑边，越拿越竖。lift 是拿起来了多少，draw 不给就画它的背面 */
function risingPhone(c, at, lift, draw) {
  const flat = lift < 0.35;
  const body = (k) => {
    if (flat) slab(k, at, 0.12 * (1 - lift / 0.35), lift);
    else backOfPhone(k, at, Math.min(1, (lift - 0.2) / 0.5));
  };
  phone(c, at, flat ? SLAB : UPRIGHT, draw ?? body);
}

/** 又被拿起来的手机，中心在头的 hand.held。离开被子以后屏幕的光照出来。手机挪开了，拿着它的胳膊画在被子前面 */
function phoneLifted(c, b, hand, lamp) {
  const { lift } = b;
  const here = inRoom(hand.held);
  const [x, y] = here;
  onHim(c, (h) => {
    if (phone.moved()) hisArmsInFront(h, hand.pose, lightOnHim(h, b, hand, lamp));
    else risingPhone(h, here, lift);
    if (lift < 0.35) return;
    risingPhone(h, here, lift, (k) => {
      const color = `rgba(160,190,255,${((0.45 * (lift - 0.35)) / 0.65).toFixed(3)})`;
      k.save();
      k.globalCompositeOperation = "screen";
      glow(k, x, y - 90 * HIS_S, 260, color);
      k.restore();
    });
  });
}

/** 胳膊够不着 at 时，把袖子拉长：胳膊肘放在中间。side 是 -1（画面左边）或 1 */
function stretched(side, at) {
  const [x, y] = [side * 100, 192];
  if (Math.hypot(at[0] - x, at[1] - y) <= REACH) return undefined;
  return [(at[0] + x) / 2, (at[1] + y) / 2 + 20];
}

/**
 * 两只手这一刻在哪里：pose 是胳膊的姿势，held 是又被拿起来的手机的中心，都是头的坐标。手机挪到哪里，手就跟到
 * 哪里，怎么拿见 holdPhone
 */
function hands(c, b) {
  let grip;
  aside(() => onHim(c, (k) => (grip = holdPhone(k, phone, HIS_S, hisPhoneBack))));
  if (b.holding) return { pose: grip };
  // 手机挪开了，拿着它的手先跟着它往下放，快放好了才松开
  const [heldL, heldR] = grip.inFront ?? [];
  const phoneAt = (k) => {
    const at = between(fromHim(c, HELD), LYING, k);
    return fromHead(c, carried(c, phone, at, at));
  };
  const lowered = (held, rest) => {
    const [x0, y0] = phoneAt(0),
      [x, y] = phoneAt(b.down);
    const along = [held.wrist[0] + x - x0, held.wrist[1] + y - y0];
    return between(along, rest, smooth(phase(b.down, 0.6, 1)));
  };
  let left = heldL ? lowered(heldL, REST_LEFT) : between(grip.handL, REST_LEFT, b.down);
  if (b.reach > 0 && b.back < 1) {
    const [x, y] = fromHead(c, [ROOM.lamp[0], ROOM.lamp[1] + 40]);
    left = between(left, [x + 10, y], b.reach * (1 - b.back));
  }
  let right = heldR ? lowered(heldR, REST_RIGHT) : between(grip.handR, REST_RIGHT, b.down);
  const pose = {
    handL: left,
    handR: right,
    shapeL: b.reach > 0.5 && b.back < 0.5 ? "open" : "hold",
    shapeR: "hold",
    thumbFlip: false,
  };
  if (b.lift > 0) {
    right = between(fromHead(c, LYING), LIFTED, b.lift);
    const held = [right[0], right[1] - 60];
    if (!phone.moved()) return { pose: { ...pose, handR: right }, held };
    // 右手拿着，不顺就换左手
    const drawPhone = (k) => {
      k.save();
      k.scale(1 / HIS_S, 1 / HIS_S);
      k.translate(-HIM_AT[0], -HIM_AT[1]);
      risingPhone(k, inRoom(held), b.lift);
      k.restore();
    };
    const rest = {
      at: held,
      handL: left,
      handR: right,
      shapeL: "relax",
      thumbFlip: false,
      drawPhone,
    };
    aside(() => onHim(c, (k) => (grip = holdPhone(k, phone, HIS_S, hisPhoneBack, rest))));
    return { pose: grip, held };
  }
  if (b.grab > 0) {
    const target = fromHead(c, carried(c, phone, LYING, LYING));
    pose.handR = right = between(right, target, b.grab);
  }
  // 被挪开了，够不着就把袖子拉长
  if (he.moved() || phone.moved())
    for (const [side, key, at] of [
      [-1, "L", left],
      [1, "R", right],
    ]) {
      const elbow = stretched(side, at);
      if (elbow) pose[`elbow${key}`] = elbow;
    }
  // 手机挪开了，放下它、再去够它的时候，胳膊肘都朝下
  const bent = (busy, side, wrist) => {
    const elbow = busy && elbowDown("he", side, wrist);
    return elbow ? { wrist, elbow, shape: "hold" } : undefined;
  };
  const lowering = b.down < 1;
  const arms = [
    bent(lowering && heldL, -1, left),
    bent(phone.moved() && (b.grab > 0 || (lowering && heldR)), 1, right),
  ];
  if (!arms.some(Boolean)) return { pose };
  return { pose: posedArms(pose, "he", arms) };
}

/** 他这一刻的神情：看着那一行字，眼睛湿了；按下去闭上眼；然后看看台灯，又看回手机 */
function face(abs, b) {
  const shut = b.sent && abs < EV.room + 0.1;
  const look = b.holding
    ? [0, 0.65]
    : b.lift > 0.2
      ? [0, 0.7]
      : b.reach > 0.3 && b.back < 0.6
        ? [-0.8, 0.2]
        : [-0.2, 0.8];
  return {
    eyes: !b.sent ? "teary" : shut ? "shut" : b.lift > 0.5 ? "open" : "sad",
    brows: "sad",
    mouth: !b.sent ? "wobble" : shut ? "frown" : "flat",
    look,
    tears: b.sent ? lerp(0.35, 0.8, b.after) : 0.15 * b.creep,
    tilt: b.holding ? 0.04 * b.creep : 0.05,
  };
}

/** 照在他身上的光，和他坐在哪里：给 hisInBed 用 */
function lightOnHim(c, b, hand, lamp) {
  const screen = b.holding ? 0.65 + 0.6 * b.flare : b.lift > 0.5 ? (b.lift - 0.5) * 2 : 0;
  const middle = inRoom(b.holding ? HELD : (hand.held ?? hand.pose.handR));
  const lit = b.holding ? middle : [middle[0], middle[1] + (hand.held ? 10 : -50) * HIS_S];
  return {
    lamp,
    phone: screen,
    x: HIM_AT[0],
    y: HIM_AT[1],
    s: HIS_S,
    phoneAt: b.holding || hand.held ? carried(c, phone, middle, lit) : lit,
  };
}

/** 他，坐在床上。hand 是 hands 算出来的。挪开以后，被子下面盘着的腿也画出来 */
function him(c, abs, b, hand, lamp) {
  const pose = { ...he.mood(face(abs, b)), ...hand.pose };
  if (he.moved()) pose.holding = crossedLegs("he");
  onHim(c, (k) => hisInBed(k, pose, lightOnHim(k, b, hand, lamp)), hand.pose.handL[0]);
}

/** 手机捧在手里时，从它上沿漏到脸上的光；发出去的时候猛地亮一下 */
function screenSpill(c, b) {
  onHim(c, (h) =>
    phone(h, inRoom(HELD), UPRIGHT, (k) => {
      const [x, y] = HIM_AT;
      const spill = `rgba(160,190,255,${(0.32 * (1 - b.pull)).toFixed(3)})`;
      const bright = `rgba(200,220,255,${(0.55 * b.flare).toFixed(3)})`;
      k.save();
      k.globalCompositeOperation = "screen";
      glow(k, x, y + 140 * HIS_S, 170, spill);
      if (b.flare > 0.01) glow(k, x, y + 136 * HIS_S, 220, bright);
      k.restore();
    }),
  );
}

/** 他、被子和手机。被子留在床上；他被挪开了，就整个人在被子前面 */
function inBed(c, abs, b, lamp) {
  const hand = hands(c, b);
  if (he.moved()) duvet(c, 1 - lamp);
  him(c, abs, b, hand, lamp);
  if (!he.moved()) duvet(c, 1 - lamp);
  if (b.holding) {
    if (phone.moved()) onHim(c, (k) => hisArmsInFront(k, hand.pose, lightOnHim(k, b, hand, lamp)));
    screenSpill(c, b);
  } else if (b.lift > 0) phoneLifted(c, b, hand, lamp);
  else phoneOnDuvet(c, b);
}

/** 整张画面盖一层冷的蓝，乘上去 */
function coldWash(c, color) {
  c.save();
  c.globalCompositeOperation = "multiply";
  c.fillStyle = color;
  c.fillRect(-60, -60, W + 120, H + 120);
  c.restore();
}

/** 近的时候屏幕的冷光从下面漫上来，退开就没了；关灯以后只剩窗外的月亮 */
function light(c, b, lamp) {
  const { pull } = b;
  const cold = (0.25 + 0.3 * b.after) * (1 - pull);
  if (cold > 0.01) {
    glow(c, 540, H + 80, 1000, `rgba(140,170,255,${(0.18 + 0.15 * cold).toFixed(3)})`);
    coldWash(c, `rgba(150,170,230,${(0.35 * cold).toFixed(3)})`);
  }
  if (!lamp) {
    coldWash(c, "rgba(120,140,200,0.55)");
    vignette(c, 0.75, 540, 900, 260, 1150);
    return;
  }
  const dark = lerp(0.42 + 0.2 * cold, 0.35, pull);
  vignette(c, dark, 540, lerp(910, 900, pull), lerp(360, 380, pull), 1250);
}

/** 一个镜头到底：从他的脸上直直退到整个房间，看着他放下手机、关灯、又拿起来 */
function letsGo(c, abs) {
  const b = beats(abs);
  const lamp = abs < EV.lampOff ? 1 : 0;
  // 开始对着他的脸，退完以后看得见床头柜、台灯和床
  const near = (1.72 + 0.16 * b.creep) * (1 + 0.03 * b.jolt),
    far = 1.32 - 0.04 * b.settle;
  const z = near * Math.pow(far / near, b.pull);
  const [x] = HIM_AT;
  const y = lerp(HIM_AT[1], 760, b.pull),
    dy = lerp(790, 820, b.pull) - y;
  const rot = 0.03 * b.creep * (1 - b.pull);
  const [jx, jy] = shake(abs, 7 * b.jolt, 4);
  // 近的时候身后的房间虚着、动得少，退开以后清楚起来，和他一起动
  const room = (k) => {
    const zoom = 1 + (z - 1) * lerp(0.62, 1, b.pull);
    camera(k, x, y, zoom, rot * 0.6, 540 - x + jx * 0.5, dy + jy * 0.5);
    hisRoom(k, abs, { lamp, lights: lamp ? 0.7 : 0.25 });
  };
  const blur = 2.4 * (1 - b.pull);
  if (blur > 0.1) blurred(c, blur, room, "roomBehindHim");
  else {
    c.save();
    room(c);
    c.restore();
  }
  c.save();
  camera(c, x, y, z, rot, 540 - x + jx, dy + jy);
  inBed(c, abs, b, lamp);
  c.restore();
  light(c, b, lamp);
}

stage(EV.type2[1], (ctx, abs) => {
  letsGo(ctx, abs);
  bloom(ctx, 0.22, 24);
});
