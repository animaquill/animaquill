// 今天上午的教室：阿杰说漏嘴，全班笑起来。笑的那个镜头和真相重放的镜头都画它。
import {
  blinkEyes,
  blurred,
  camera,
  easeInOut,
  easeOut,
  fit,
  handheld,
  inkLine,
  lerp2,
  onScreen,
  oval,
  paint,
  poly,
  rr,
  shake,
  text,
} from "./draw.js";
import { drawHand, drawKid } from "./kid.js";
import { COLOR, FONT, INK } from "./look.js";
import { clamp, phase, smooth } from "./math.js";
import {
  bang,
  faceOf,
  HAND_DOWN,
  holdAt,
  pointFrom,
  revealGlow,
  sunRim,
  sweatDrop,
} from "./memory.js";
import { CAST, drawPerson, laughter } from "./people.js";
import { phone, SH, SW } from "./phone.js";
import { classroom, schoolDesk } from "./school.js";
import { carried } from "./stage.js";
import { PLANNERS } from "./story.js";
import { EV, idle } from "./timing.js";

/** 阿杰的手机屏幕：惊喜策划群的聊天。字长了缩小，删空的一条不画 */
function plannerScreen(c) {
  c.fillStyle = "#ededed";
  c.fillRect(0, 0, SW, SH);
  c.fillStyle = "#e2e2e2";
  c.fillRect(0, 0, SW, 190);
  const line = (words, x, y, size, room, style) =>
    text(c, words, x, y, {
      size: fit(c, words, size, room, FONT.ui, style.weight ?? 400),
      font: FONT.ui,
      ...style,
    });
  line(PLANNERS.group, SW / 2, 96, 56, SW - 60, { weight: 700, fill: "#111" });
  line(PLANNERS.note, SW / 2, 156, 40, SW - 60, { weight: 700, fill: COLOR.red });
  PLANNERS.messages.forEach((message, i) => {
    if (!message) return;
    c.fillStyle = "#fff";
    rr(c, 40, 260 + i * 150, 460, 110, 16);
    c.fill();
    line(message, 70, 315 + i * 150, 46, 400, { fill: "#111", align: "left" });
  });
}

/** 阿杰的手机，中心在 PHONE_AT，壳上沾着一抹做蛋糕时的粉色奶油。都从他的头算起 */
function plannerPhone(c) {
  phone(c, PHONE_AT[0], PHONE_AT[1], PHONE_S, 0.1, plannerScreen, 520);
  c.fillStyle = "#ff9cc3";
  c.beginPath();
  c.ellipse(252, 128, 16, 9, 0.5, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "rgba(255,255,255,0.7)";
  c.beginPath();
  c.ellipse(247, 124, 5, 3, 0.5, 0, Math.PI * 2);
  c.fill();
}

/** 手机的中心在哪里，从阿杰的头算起 */
const PHONE_AT = [172, 225];

/** 手机有多大 */
const PHONE_S = 0.32;

/** 他拿着手机时，手腕在哪里：手机的下沿 */
const PHONE_GRIP = [150, 400];

/** 手机挪到他身前，会把整条胳膊挡住，这时改握手机的右边，胳膊肘才露在外面。edge 是右边在哪里，high 和 low 是能握的一段 */
const PHONE_SIDE = { edge: 290, high: 60, low: 410 };

/** 手机的右边离他的中线不到这么远，就改握右边 */
const EDGE_NEAR = 200;

/** 握右边时，手最好在这么高：肘弯得自然 */
const ELBOW_HIGH = 270;

/** 手机比别的东西长：差这么远，手还能换个地方握住 */
const PHONE_SLACK = 78;

/** 后排的课桌，桌面在 y，中间在 x，宽 w */
function rowDesk(c, x, y, w, seed) {
  poly(
    c,
    [
      [x - w / 2, y],
      [x + w / 2, y - 2],
      [x + w / 2 + 6, y + 30],
      [x - w / 2 - 6, y + 32],
    ],
    seed,
    1,
  );
  paint(c, "#d79a55", INK, 4);
  inkLine(
    c,
    [
      [x - w / 2 + 16, y + 32],
      [x - w / 2 + 16, y + 190],
    ],
    seed + 1,
    6,
    "#6b6f7a",
  );
  inkLine(
    c,
    [
      [x + w / 2 - 16, y + 32],
      [x + w / 2 - 16, y + 190],
    ],
    seed + 2,
    6,
    "#6b6f7a",
  );
}

/**
 * 阿杰说到一半的话：气泡里是一个生日蛋糕，中心在 x, y，尖角指向他的嘴 mouth。k 是冒出来几成；crush 是他捂住嘴时
 * 气泡压扁几成，压扁就没了。
 */
function cakeBubble(c, x, y, mouth, k, crush) {
  if (k <= 0.01 || crush >= 0.99) return;
  c.save();
  c.globalAlpha *= 1 - crush;
  const dx = mouth[0] - x,
    dy = mouth[1] - y,
    far = Math.hypot(dx, dy),
    ux = dx / far,
    uy = dy / far;
  // 嘴被气泡盖住时没有尖角
  if (far > 110) {
    const tip = (far - 40) * (0.55 + 0.45 * k);
    poly(
      c,
      [
        [x + ux * 60 - uy * 24, y + uy * 60 + ux * 24],
        [x + ux * tip, y + uy * tip],
        [x + ux * 60 + uy * 24, y + uy * 60 - ux * 24],
      ],
      995,
      0.8,
    );
    paint(c, "#fff", INK, 5);
  }
  c.translate(x, y);
  c.scale(k * (1 + 0.4 * crush), k * (1 - 0.85 * crush));
  oval(c, 0, 0, 122, 94, 990, 1.2);
  paint(c, "#fff", INK, 5);
  // 蛋糕：蛋糕胚、往下滴的粉色奶油、一根蜡烛
  poly(
    c,
    [
      [-52, 6],
      [52, 6],
      [54, 52],
      [-54, 52],
    ],
    991,
    0.8,
  );
  paint(c, "#f6d2a2", INK, 4);
  poly(
    c,
    [
      [-56, -14],
      [56, -14],
      [56, 10],
      [34, 22],
      [14, 10],
      [-8, 24],
      [-30, 10],
      [-56, 18],
    ],
    992,
    0.8,
  );
  paint(c, "#ff9cc3", INK, 4);
  poly(
    c,
    [
      [-6, -54],
      [6, -54],
      [6, -14],
      [-6, -14],
    ],
    993,
    0.5,
  );
  paint(c, "#8fd3ff", INK, 3);
  oval(c, 0, -66, 9, 13, 994, 0.5);
  paint(c, "#ffc65a", INK, 3);
  c.restore();
}

/** 后排坐着的两个同学：谁、长什么样、坐在哪里 */
const BACK_ROW = [
  { who: "liu", look: CAST.a, x: 110 },
  { who: "bob", look: CAST.e, x: 285 },
];

/** 后排同学头的中心有多高 */
const BACK_Y = 730;

/** 后排同学有多大 */
const BACK_S = 0.55;

/** 阿杰站在哪里 */
const JIE_X = 830;

/** 阿杰有多大 */
const JIE_S = 0.78;

/** 他坐在哪里（头的中心） */
const HIM_AT = [540, 800];

/** 他有多大 */
const HIM_S = 0.95;

/** 最前面的同学在哪里：离镜头最近，虚着 */
const FRONT_AT = [50, 1110];

/** 最前面的同学有多大 */
const FRONT_S = 1.05;

/** 他往下挪过这么多，就是走到课桌前面来了 */
const PAST_DESK = 160;

/** 他和他的课桌，哪个画在前面：平时课桌挡着他，走到课桌前面就反过来 */
export function atDesk(he, drawHim, drawDesk) {
  const inFront = he.value("y") > PAST_DESK;
  if (inFront) drawDesk();
  drawHim();
  if (!inFront) drawDesk();
}

/** 气泡的中心 */
const BUBBLE_AT = [655, 400];

/**
 * 阿杰站起来说话，说到一半捂住自己的嘴，全班笑的是他。他坐在前面戴着帽子，吓得一缩，回头瞥一眼，越坐越低：
 * 他以为大家在笑他。
 * cast 是场景建好的对象：he、jie、liu、bob、cap 是人，jiePhone 是阿杰的手机，bubble 是气泡，
 * laughsLeft、laughsRight 是两边的笑声。
 * revealed 是同学脸上的叉揭开了几成，见 faceOf。
 */
export function classLaughs(c, abs, cast, revealed = 0) {
  const stand = easeOut(phase(abs, EV.laugh + 0.1, EV.laugh + 0.3));
  const slap = smooth(phase(abs, EV.slap - 0.08, EV.slap));
  const laughing = abs >= EV.burst;
  const since = abs - EV.burst;
  const warm = smooth(phase(abs, EV.burst, EV.burst + 0.15));
  // 笑得一颠一颠，i 让每个人不一样
  const bounce = (i, high = 10) =>
    laughing ? -Math.abs(Math.sin(idle(abs) * 11 + i * 1.7)) * high * warm : 0;
  const [sx, sy] = shake(abs, laughing ? 7 * Math.exp(-since * 7) : 0);
  const [hx, hy, hr] = handheld(abs, 5, 6);
  c.save();
  camera(c, 540, 860, 1.0 + 0.1 * easeInOut(phase(abs, EV.laugh, EV.close)), hr, hx + sx, hy + sy);
  blurred(c, onScreen(c, 1.4), (b) => classroom(b, abs), "bg");

  // 后排的两个同学坐在窗边的太阳里
  BACK_ROW.forEach(({ who, look, x }, i) => {
    const at = [x, BACK_Y + bounce(i)];
    const pose = cast[who].mood({
      ...look,
      ...faceOf(revealed),
      body: "full",
      legs: "sit",
      turn: laughing ? 0.6 : 0.2,
      tilt: laughing ? -0.14 + Math.sin(idle(abs) * 19 + i) * 0.06 : 0,
      arms: laughing ? "laugh" : "down",
    });
    cast[who](
      c,
      at,
      BACK_S,
      (k) => sunRim(k, (b) => drawPerson(b, at[0], at[1], BACK_S, pose), -1, -0.35, 0.55),
      590,
    );
    rowDesk(c, x, 880, 170, 970 + i * 3);
  });

  // 阿杰站起来，左手比划着说话，说到一半捂住嘴
  const jieAt = [JIE_X, 770 - 150 * stand + bounce(5, 8)];
  const jieTilt = laughing ? 0.1 + Math.sin(idle(abs) * 17) * 0.05 : 0;
  const asJie = (draw) => cast.jie(c, jieAt, JIE_S, draw, 720);
  asJie((k) => {
    const now = (point) => carried(k, cast.jiePhone, PHONE_AT, point, JIE_S);
    const side = (y) => now([PHONE_SIDE.edge, clamp(y, PHONE_SIDE.high, PHONE_SIDE.low)]);
    const lower = PHONE_AT[1] + ELBOW_HIGH - now(PHONE_AT)[1];
    const grip = side(PHONE_AT[1])[0] < EDGE_NEAR ? side(lower) : now(PHONE_GRIP);
    const [handR, shapeR] = holdAt(grip, "right", PHONE_SLACK);
    drawPerson(
      k,
      jieAt[0],
      jieAt[1],
      JIE_S,
      cast.jie.mood({
        ...CAST.jie,
        ...faceOf(revealed),
        body: "full",
        turn: -0.3,
        tilt: jieTilt,
        handL:
          slap > 0
            ? lerp2([-150, -120], [-46, 112], slap)
            : lerp2(HAND_DOWN.left, [-150, -120], stand),
        shapeL: slap > 0.5 ? "hidden" : "open",
        bendL: -1,
        handR,
        shapeR,
        // drawPerson 的手都在头后面，捂着嘴的这只要画在脸上面
        overFace:
          slap > 0.5 &&
          ((h) => {
            h.save();
            h.rotate(jieTilt * 0.5);
            drawHand(h, -46, 100, 0.86, -1.05, "flat", true, 331);
            h.restore();
          }),
        inFront: cast.jiePhone.moved(),
        holding: (h) =>
          cast.jiePhone(h, PHONE_AT, [(SW + 100) * PHONE_S, (SH + 90) * PHONE_S], plannerPhone),
      }),
    );
  });
  rowDesk(c, JIE_X, 960, 280, 980);
  // 气泡跟着阿杰；单独挪开它，尖角还指着他的嘴
  const grown = easeOut(phase(abs, EV.laugh + 0.25, EV.laugh + 0.4));
  const crush = smooth(phase(abs, EV.slap, EV.slap + 0.12));
  if (grown > 0.01 && crush < 0.99)
    asJie((k) => {
      const view = k.getTransform();
      cast.bubble(k, BUBBLE_AT, [250, 194], (b) => {
        const mouth = [JIE_X - 20, jieAt[1] + 40];
        const at = cast.bubble.moved() ? pointFrom(view, b, mouth) : mouth;
        cakeBubble(b, ...BUBBLE_AT, at, grown, crush);
      });
    });
  const startled =
    abs < EV.slap
      ? 0
      : easeOut(phase(abs, EV.slap, EV.slap + 0.1)) * (1 - smooth(phase(abs, 13.9, 14.05)));
  const sweat =
    smooth(phase(abs, EV.slap + 0.05, EV.slap + 0.15)) * (1 - smooth(phase(abs, 14.2, 14.4)));
  asJie((k) => {
    bang(k, JIE_X + 40, jieAt[1] - 175, startled, 0.12);
    sweatDrop(k, JIE_X + 92, jieAt[1] - 40 + 20 * phase(abs, EV.slap, 14.3), sweat);
  });

  // 他：听见笑声一缩，回头瞥一眼，再往下沉。平时课桌挡着，只画上半身；被挪开了，连腿一起画
  const flinch = laughing ? Math.exp(-since * 8) * Math.sin(since * 26) * 10 : 0;
  const glance =
    smooth(phase(abs, EV.burst + 0.1, EV.burst + 0.25)) * (1 - smooth(phase(abs, 14.25, 14.45)));
  const sink = smooth(phase(abs, 14.3, 14.8));
  const himAt = [HIM_AT[0], HIM_AT[1] + 14 * sink];
  const himPose = cast.he.mood({
    body: cast.he.moved() ? "full" : "bust",
    hood: true,
    arms: "down",
    eyes: glance > 0.5 ? "open" : sink > 0.3 ? "sad" : blinkEyes(abs, 4, "sleepy"),
    brows: glance > 0.5 ? "worried" : sink > 0.3 ? "sad" : undefined,
    look: [0.7 * glance, 0.8 - 1.0 * glance],
    turn: 0.25 * glance,
    mouth: glance > 0.5 ? "flat" : "frown",
    headY: 6 + flinch,
  });
  atDesk(
    cast.he,
    () => cast.he(c, himAt, HIM_S, (k) => drawKid(k, himAt[0], himAt[1], HIM_S, himPose), 370, 850),
    () => schoolDesk(c, 540, 1150, 620),
  );

  // 最前面的同学也在笑
  const frontAt = [FRONT_AT[0], FRONT_AT[1] + bounce(9, 12)];
  const frontPose = cast.cap.mood({
    ...CAST.c,
    ...faceOf(revealed),
    body: cast.cap.moved() ? "full" : "bust",
    turn: 0.7,
    tilt: laughing ? -0.12 + Math.sin(idle(abs) * 21) * 0.06 : 0,
    arms: laughing ? "laugh" : "down",
  });
  blurred(
    c,
    4,
    (b) =>
      cast.cap(
        b,
        frontAt,
        FRONT_S,
        (k) => drawPerson(k, frontAt[0], frontAt[1], FRONT_S, frontPose),
        415,
        720,
      ),
    "fg",
  );

  BACK_ROW.forEach(({ who, x }, i) =>
    cast[who](c, [x, BACK_Y + bounce(i)], BACK_S, (k) =>
      revealGlow(k, x, BACK_Y, BACK_S, revealed),
    ),
  );
  asJie((k) => revealGlow(k, JIE_X, jieAt[1], JIE_S, revealed));
  if (laughing) {
    const t = phase(abs, EV.burst, EV.burst + 1.0) * 1.2;
    laughter(c, cast.laughsLeft, [260, 600], 230, t, 77, 5);
    laughter(c, cast.laughsRight, [880, 470], 200, t - 0.1, 91, 4);
  }
  c.restore();
}
