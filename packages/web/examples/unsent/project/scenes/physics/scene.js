// 画面像老放映机一样闪进今天的物理课：她回头看了他一眼，马上用课本挡住脸。下课他递过去一盒草莓牛奶，她没来得及拿，就被朋友拉走了。
import {
  classFromSeat,
  classroom,
  deskFront,
  HER_SEAT,
  HER_SEAT_S,
  herBag,
  herInFront,
  hisDesk,
  milkCarton,
  onCarton,
  roundHand,
  standingLegs,
  track,
} from "../../code/class.js";
import { classmate } from "../../code/classmate.js";
import {
  backOut,
  blob,
  bloom,
  blurred,
  camera,
  easeOut,
  fitLines,
  glow,
  inkLine,
  lightShaft,
  measure,
  motes,
  oldFilm,
  oldScreenCut,
  onScreen,
  oval,
  paint,
  poly,
  rimFigure,
  ROW,
  rr,
  shaded,
  shake,
  text,
  tubePts,
} from "../../code/draw.js";
import { shotHistory } from "../../code/history.js";
import { drawHand, drawKid } from "../../code/kid.js";
import { kick } from "../../code/lens.js";
import { FONT, HIM, INK } from "../../code/look.js";
import { clamp, lerp, phase, smooth } from "../../code/math.js";
import { CAST, drawPerson } from "../../code/people.js";
import { paneLight, strawberryMilk } from "../../code/props.js";
import { actor, person, stage } from "../../code/stage.js";
import { BAR, EV } from "../../code/timing.js";

const she = person("she", "她", { who: "girl" });
const he = person("he", "他");

/** 她的朋友，下课来叫她 */
const mei = classmate("mei", "小美");
const book = actor("book", "课本");
const milk = actor("milk", "草莓牛奶");
const hand = actor("hand", "他的手");
const bag = actor("bag", "她的书包");
const ring = actor("ring", "铃声");

/** 开头转场里还看得见，上面是她发的照片 */
const phone = actor("phone", "他的手机");

/** 下课后她站在课桌后面，跑开以前头的中心在哪里 */
const HER_DESK = [450, 900];

/** 这时她有多大 */
const HER_DESK_S = 1.2;

/** 坐在课桌后面的他，头的中心在哪里 */
const HIS_FACE = [540, 880];

/** 这时他有多大 */
const HIS_FACE_S = 1.32;

/** 铃声从什么时候开始淡，到什么时候没有 */
const BELL_FADE = [10.85, 11.05];

/** 铃声写在画面的这里，最多占多宽、多高：黑板上小字的下面、斜坡的上面 */
const BELL_AT = [250, 360];

const BELL_ROOM = [450, 130];

/** 递牛奶时袖子从画面的右下角伸进来 */
const SLEEVE_FROM = [1170, 2130];

/** 放牛奶时袖子从画面的右上角伸进来 */
const SLEEVE_ABOVE = [1240, -120];

/** 从左边的窗照进来的太阳：一束光、光里飘的灰，整个画面暖一点。a 是多亮 */
function classSun(c, abs, a = 1) {
  lightShaft(
    c,
    [
      [-60, 120],
      [260, 120],
      [900, 1500],
      [380, 1700],
    ],
    100,
    200,
    700,
    1600,
    "255,228,170",
    0.2 * a,
    30,
    "classShaft",
  );
  motes(c, abs, 380, 820, 300, 520, 22, 4100, "255,236,200", 0.45 * a, 2.4);
  glow(c, 40, 300, 900, "rgba(255,236,190,0.22)", a);
}

/** 上课，从他的座位看过去：她先是背影，回过头和他对上眼，马上举起课本挡住脸。镜头慢慢推向她 */
function fromHisSeat(c, abs) {
  const turned = abs >= EV.turn1;
  const hidden = abs >= EV.hide1;
  const [x, y] = HER_SEAT;
  const s = HER_SEAT_S;
  const drift = smooth(phase(abs, EV.memIn, EV.classFace));
  const j = kick(abs, EV.turn1, 0.1);
  const push = backOut(phase(abs, EV.hide1, EV.hide1 + 0.2));
  const z = 1 + 0.05 * drift + 0.05 * push;
  // 教室虚着，动得比她少
  blurred(
    c,
    3.2,
    (b) => {
      camera(b, 540, 900, 1.08 + 0.02 * drift + 0.025 * push, 0, 0, -30);
      classFromSeat(b, abs);
    },
    "classSeat",
  );
  c.save();
  const [sx, sy] = shake(abs, 7 * j, 9);
  camera(c, x, y + 120, z, 0, sx, sy);
  if (!turned) herInFront(c, { she, book }, backPose(abs));
  else if (!hidden) {
    const chairY = y + 300 * s;
    const rest = [x - 136 * s, chairY + 4];
    herInFront(c, { she, book }, turnedPose(rest), {
      more: (k) =>
        drawHand(k, rest[0], rest[1] + 6, s, Math.PI / 2 + 0.25, "flat", false, 3790, true),
      left: -255,
    });
  } else {
    const up = backOut(phase(abs, EV.hide1, EV.hide1 + 0.16));
    const settle = 1 - phase(abs, EV.hide1, EV.hide1 + 0.5);
    const cover = {
      x: x + 6,
      y: y + lerp(420, 110, up) * s,
      rot: -0.05 + 0.03 * Math.sin((abs - EV.hide1) * 18) * settle,
    };
    herInFront(c, { she, book }, hiddenPose(), { cover });
  }
  c.restore();
  // 她和他之间的阳光里飘着灰
  motes(c, abs, 360, 900, 320, 420, 14, 3795, "255,240,205", 0.5, 3);
  // 他的课桌离镜头最近，动得最多
  c.save();
  camera(c, 540, 1500, 1 + 0.09 * drift, 0, 0, 30 * drift);
  hisDesk(c, abs, { milk, hand });
  c.restore();
}

/** 她的背影 */
const backPose = (abs) => ({
  who: "girl",
  outfit: "cardigan",
  body: "bust",
  view: "back",
  headY: 4 * Math.sin(abs * 1.6),
});

/** 她回过头，一只手搭在椅背的 rest 上；手另外画，盖住椅背 */
const turnedPose = (rest) =>
  she.mood({
    who: "girl",
    outfit: "cardigan",
    body: "bust",
    eyes: "wide",
    mouth: "o",
    look: [0.05, 0.1],
    handL: [(rest[0] - HER_SEAT[0]) / HER_SEAT_S, (rest[1] - HER_SEAT[1]) / HER_SEAT_S],
    shapeL: "hidden",
    handR: [118, 430],
    tilt: -0.04,
    turn: 0.15,
    blush: 0.55,
  });

/** 她躲在课本后面：闭着眼，脸通红 */
const hiddenPose = () =>
  she.mood({
    who: "girl",
    outfit: "cardigan",
    body: "bust",
    eyes: "shut",
    mouth: "bite",
    blush: 1,
    handL: [-150, 170],
    handR: [150, 170],
    shapeL: "hidden",
    shapeR: "hidden",
  });

/** 他低头看着桌上那盒给她买的草莓牛奶，太阳在他身后 */
function hisFace(c, abs) {
  const push = smooth(phase(abs, EV.classFace, EV.classFace + 0.6));
  c.save();
  camera(c, 600, 640, 1.7 + 0.05 * push);
  blurred(c, onScreen(c, 4), (b) => classroom(b, abs), "classBack2");
  c.restore();
  classSun(c, abs, 0.8);
  c.save();
  camera(c, 540, 860, 1.14 + 0.05 * push, 0, 0, -40);
  const [x, y] = HIS_FACE;
  const s = HIS_FACE_S;
  const pose = he.mood({
    body: "bust",
    eyes: "sad",
    mouth: "flat",
    brows: "sad",
    blush: 0,
    look: [-0.2, 0.9],
    tilt: 0.04,
  });
  const figure = (k) => {
    if (he.moved()) standingLegs(k, x, y, s, false);
    drawKid(k, x, y, s, pose);
  };
  he(c, HIS_FACE, s, (k) => rimFigure(k, figure, -1, -0.5, "rgb(255,236,200)", 0.6, 7), 330, 850);
  deskFront(c, 540, 1360, s, 3572, (k) => milkCarton(k, milk, -150, -110, 0.7, -0.05, 3592));
  c.restore();
}

/** 她的课桌，从他站着的地方斜着往下看：桌面上是她的书包，窗户的太阳照在上面。左边一直伸到画面外 */
function herDesk(c) {
  inkLine(
    c,
    [
      [800, 1700],
      [808, 1990],
    ],
    3800,
    14,
    "#5a5a62",
  );
  inkLine(
    c,
    [
      [110, 1720],
      [104, 1990],
    ],
    3801,
    14,
    "#5a5a62",
  );
  shaded(
    c,
    () =>
      poly(
        c,
        [
          [-170, 1470],
          [870, 1450],
          [860, 1720],
          [-160, 1744],
        ],
        3802,
        1.2,
      ),
    "#b78a52",
    () => {
      inkLine(
        c,
        [
          [-170, 1494],
          [870, 1474],
        ],
        3803,
        22,
        "rgba(0,0,0,0.12)",
      );
    },
    INK,
    5.5,
  );
  paneLight(
    c,
    [
      [-160, 1520],
      [380, 1500],
      [470, 1740],
      [-160, 1760],
    ],
    "255,232,180",
    0.16,
    6,
    "herDeskFront",
  );
  shaded(
    c,
    () =>
      poly(
        c,
        [
          [-130, 1246],
          [800, 1234],
          [872, 1452],
          [-176, 1474],
        ],
        3804,
        1.2,
      ),
    "#ddb074",
    () => {
      for (let k = 0; k < 4; k++)
        inkLine(
          c,
          [
            [-160, 1292 + k * 46],
            [380, 1286 + k * 46],
            [860, 1278 + k * 46],
          ],
          3805 + k,
          2,
          "rgba(130,85,40,0.2)",
          1,
        );
      inkLine(
        c,
        [
          [-176, 1468],
          [872, 1446],
        ],
        3809,
        6,
        "rgba(255,236,200,0.6)",
      );
    },
    INK,
    5.5,
  );
  herBag(c, bag, 104, 1330, 1);
  paneLight(
    c,
    [
      [-180, 1250],
      [420, 1240],
      [560, 1460],
      [-180, 1480],
    ],
    "255,232,180",
    0.18,
    8,
    "herDeskPanes",
  );
}

/** 从他眼睛里看，他伸出去的右边袖子：从右下角又粗又近地伸进来，到手腕 wrist 收细。size 是手放大了几倍 */
function hisSleeve(c, wrist, size) {
  const base = SLEEVE_FROM;
  const d = Math.atan2(wrist[1] - base[1], wrist[0] - base[0]);
  const nx = -Math.sin(d),
    ny = Math.cos(d);
  const at = (t, bulge = 0) => [
    lerp(base[0], wrist[0], t) - nx * bulge,
    lerp(base[1], wrist[1], t) - ny * bulge,
  ];
  const spine = [base, at(0.45, 30), at(0.8, 8), wrist];
  shaded(
    c,
    () => blob(c, tubePts(spine, [600, 380, 214, 126 * size], false, true), 3770, 1.2),
    HIM.hoodie,
    () => {
      // 背着窗的一边暗一点
      blob(
        c,
        tubePts(
          spine.map(([x, y]) => [x - nx * 110, y - ny * 110]),
          [420, 220, 110, 60],
          false,
          true,
        ),
        3771,
        1,
      );
      paint(c, "rgba(20,40,90,0.25)", null);
      // 袖子上的褶
      for (const [t, w] of [
        [0.3, 150],
        [0.45, 110],
        [0.6, 80],
      ]) {
        const [x, y] = at(t, 24);
        inkLine(
          c,
          [
            [x + nx * w, y + ny * w],
            [x + Math.cos(d) * 18, y + Math.sin(d) * 18],
            [x - nx * w * 0.6, y - ny * w * 0.6],
          ],
          3772 + t * 100,
          4,
          HIM.hoodieDark,
        );
      }
      // 袖口的螺纹
      const [cx, cy] = at(0.93);
      inkLine(
        c,
        [
          [cx + nx * 70, cy + ny * 70],
          [cx - nx * 70, cy - ny * 70],
        ],
        3778,
        34,
        HIM.hoodieDark,
      );
      for (let k = -2; k <= 2; k++)
        inkLine(
          c,
          [
            [cx + nx * k * 22 - Math.cos(d) * 14, cy + ny * k * 22 - Math.sin(d) * 14],
            [cx + nx * k * 22 + Math.cos(d) * 14, cy + ny * k * 22 + Math.sin(d) * 14],
          ],
          3779 + k,
          2.5,
          "rgba(20,40,90,0.4)",
        );
    },
    INK,
    7,
  );
}

/** 举着牛奶盒的右手：手背在盒子右边，四根手指绕到前面。(x, y) 是盒子的位置 */
function holdingFingers(c, x, y, rot) {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.scale(0.92, 0.92);
  shaded(
    c,
    () =>
      blob(
        c,
        [
          [16, 26],
          [60, 8],
          [94, 34],
          [98, 116],
          [64, 150],
          [18, 132],
        ],
        3791,
        0.8,
      ),
    HIM.skin,
    () => {
      oval(c, 80, 120, 50, 50, 3792, 1);
      paint(c, "rgba(196,140,90,0.3)", null);
    },
    INK,
    6,
  );
  for (let j = 0; j < 4; j++) {
    rr(c, -48 + j * 6, 34 + j * 28, 84 - j * 8, 26, 13);
    paint(c, HIM.skin, INK, 4.5);
  }
  c.restore();
}

/** 他把牛奶举到 wrist 这里，rot 是牛奶歪了多少。拖手或者拖牛奶，两样一起走，袖子跟着伸过去 */
function hisOffer(c, wrist, rot) {
  const [x, y] = [wrist[0] - 64, wrist[1] - 129];
  const held = (draw) =>
    hand(c, [wrist[0] - 41, wrist[1] - 55], [200, 200], (h) => onCarton(h, milk, x, y, 0.92, draw));
  const now = track(c, held);
  held((k) => strawberryMilk(k, x, y, 0.92, rot, 3790));
  hisSleeve(c, now.at(wrist), now.size);
  held((k) => holdingFingers(k, x, y, rot));
}

/** 朋友从左边伸进来的胳膊，攥住她的手腕 wrist。平时从画面外伸进来；给了 shoulder 就从朋友的肩膀连过来 */
function pullingArm(c, wrist, shoulder) {
  const from = shoulder ?? [wrist[0] - 300, wrist[1] - 70];
  const bend = shoulder
    ? [(from[0] + wrist[0]) / 2, (from[1] + wrist[1]) / 2 + 16]
    : [wrist[0] - 120, wrist[1] - 20];
  blob(c, tubePts([from, bend, wrist], [70, 62, 56], false, false), 3764, 1);
  paint(c, CAST.mei.top, INK, 5);
  roundHand(c, wrist[0], wrist[1], 36, 3765, CAST.mei.skin ?? HIM.skin);
}

/** 朋友自己的右胳膊朝她的手腕 wrist 伸直，正好被 pullingArm 盖住。返回肩膀在哪里 */
function reachForHer(pose, friend, at, s, wrist) {
  const [x, y] = friend.back(wrist);
  const [sx, sy] = [90, 156];
  const [dx, dy] = [(x - at[0]) / s - sx, (y - at[1]) / s - sy];
  const k = Math.min(1, 245 / Math.hypot(dx, dy));
  Object.assign(pose, { handR: [sx + dx * k, sy + dy * k], shapeR: "hidden" });
  return friend.at([at[0] + sx * s, at[1] + sy * s]);
}

/**
 * 下课，从他眼睛里看：她在收拾书包，朋友在后面招手叫她。他递出草莓牛奶，她抬头吓了一跳，脸红了；
 * 朋友跑过来一把把她拉走。手还举着，对着空桌子慢慢放下来。
 */
function offeringMilk(c, abs) {
  const offer = smooth(phase(abs, EV.milkOffer - 0.24, EV.milkOffer + 0.08));
  const flee = easeOut(phase(abs, EV.flee, EV.flee + 0.34));
  const sink = smooth(phase(abs, EV.flee + 0.4, EV.milkLeft));
  const push = smooth(phase(abs, BAR(5), EV.milkLeft));
  const startled = abs > EV.milkOffer;
  const pulled = abs >= EV.flee - 0.06;
  // 还是那间教室，同学快走光了
  blurred(
    c,
    4.5,
    (b) => {
      camera(b, 560, 860 + 30 * sink, 1.32 + 0.03 * push, 0, 0, 40);
      classFromSeat(b, abs, false);
    },
    "classMilk",
  );
  c.save();
  // 她走了以后他低下头，整个画面往下沉一点
  camera(c, 480, 1000 + 50 * sink, 1 + 0.05 * push);
  const dx = -900 * flee;
  const dash = smooth(phase(abs, EV.flee - 0.22, EV.flee - 0.06));
  const yank = backOut(phase(abs, EV.flee - 0.1, EV.flee + 0.02));
  const at = [HER_DESK[0] + dx, HER_DESK[1]];
  const s = HER_DESK_S;

  // 她：收拾书包，抬头看见牛奶，被拉着手腕往左跑
  const handL = [lerp(-140, -300, yank), lerp(400, 150, yank)];
  const pose = she.mood({
    who: "girl",
    outfit: "cardigan",
    body: "bust",
    eyes: pulled ? "shut" : startled ? "wide" : "open",
    mouth: pulled ? "bite" : startled ? "o" : "flat",
    look: startled ? [0.12, -0.32] : [-0.5, 0.8],
    blush: startled ? 1 : 0.35,
    headY: startled ? -8 : 6,
    headX: -14 * yank,
    tilt: pulled ? -0.16 : startled ? 0.05 : -0.04,
    turn: startled && !pulled ? 0.08 : 0,
    ...(yank > 0.01 && { handL, shapeL: "hidden", handR: [140, 420] }),
  });
  // 胳膊被拉直时，框跟到手那里
  const putHer = (draw) =>
    she(c, at, s, draw, [Math.min(-185, handL[0] - 28), -165, 200, 285], 850);
  const wrist = track(c, putHer).at([at[0] + handL[0] * s, at[1] + handL[1] * s]);

  // 朋友站得远一点，是虚的：先招手，再往左跑出画面
  const friendAt = [lerp(150, -300, dash) + dx, lerp(740, 790, dash)];
  const friendS = lerp(0.74, 0.9, dash);
  const wave =
    abs < EV.milkOffer ? clamp((abs - BAR(5)) / 0.12) * (0.6 + 0.4 * Math.sin(abs * 22)) : 0;
  const friendPose = mei.mood({
    ...CAST.mei,
    face: dash > 0.05 ? "laugh" : abs >= EV.milkOffer ? "o" : "smile",
    body: "full",
    arms: wave > 0 ? "waveL" : "down",
    wave,
    tilt: -0.2 * dash,
    seed: 3760,
  });
  const putFriend = (k, draw) => mei(k, friendAt, friendS, draw, 660);
  // 她们哪个被挪开了，拉着她的胳膊要从朋友身上连过来
  let shoulder;
  if (yank > 0.01 && (she.moved() || mei.moved())) {
    const friend = track(c, (draw) => putFriend(c, draw));
    shoulder = reachForHer(friendPose, friend, friendAt, friendS, wrist);
  }
  blurred(
    c,
    2,
    (k) => putFriend(k, (m) => drawPerson(m, friendAt[0], friendAt[1], friendS, friendPose)),
    "mei",
  );
  const girl = (k) => {
    if (she.moved()) standingLegs(k, at[0], at[1], s, true);
    drawKid(k, at[0], at[1], s, pose);
  };
  putHer((k) => rimFigure(k, girl, -1, -0.4, "rgb(255,236,200)", 0.5, 6));
  if (yank > 0.01) pullingArm(c, wrist, shoulder);
  // 她跑过以后留下的几道线
  if (flee > 0)
    putHer((k) => {
      k.save();
      k.globalAlpha = 1 - phase(abs, EV.flee + 0.2, EV.flee + 0.45);
      for (let i = 0; i < 4; i++)
        inkLine(
          k,
          [
            [at[0] + 220 + i * 24, 800 + i * 110],
            [at[0] + 400 + i * 30, 806 + i * 110],
          ],
          3766 + i,
          5,
        );
      k.restore();
    });
  herDesk(c);
  c.restore();

  // 他的胳膊离镜头最近，虚着，动得最多
  c.save();
  camera(c, 480, 1000 + 70 * sink, 1 + 0.08 * push);
  const reached = [lerp(980, 730, offer) + 40 * sink, lerp(2200, 1130, offer) + 220 * sink];
  const rot = -0.06 + 0.16 * sink;
  if (offer > 0.01)
    blurred(
      c,
      2.6,
      (k) => rimFigure(k, (f) => hisOffer(f, reached, rot), -1, -0.3, "rgb(255,232,190)", 0.55, 9),
      "himFg",
    );
  c.restore();
  bellRing(c, abs);
}

/** 下课铃：写在黑板前面的几个字，长了折成几行，响完就淡掉 */
function bellRing(c, abs) {
  const words = aq.param("bell");
  const left = 1 - phase(abs, ...BELL_FADE);
  if (!words || abs < BAR(5) || left <= 0) return;
  const { size, rows } = fitLines(c, words, 60, BELL_ROOM);
  const [x, y] = BELL_AT;
  const wide = Math.max(...rows.map((row) => measure(c, row, size)));
  const high = (rows.length - 1) * ROW * size;
  ring(c, BELL_AT, [wide + 30, high + size * 1.4], (k) =>
    rows.forEach((row, i) =>
      text(k, row, x, y - high / 2 + i * ROW * size, {
        size,
        font: FONT.cn,
        fill: "#fff",
        stroke: INK,
        lw: size / 6,
        alpha: left * clamp((abs - BAR(5)) / 0.08),
      }),
    ),
  );
}

/** 他把牛奶放在她的空桌子上，手收回去。她的书包还在 */
function leavingMilk(c, abs) {
  const down = smooth(phase(abs, EV.milkLeft, EV.milkLeft + 0.15));
  const away = smooth(phase(abs, EV.milkLeft + 0.17, EV.milkLeft + 0.38));
  c.save();
  camera(c, 380, 900, 1.6);
  blurred(c, onScreen(c, 5), (b) => classroom(b, abs), "classBack2");
  c.restore();
  classSun(c, abs, 1);
  deskFront(c, 540, 1180, 2.0, 3913);
  herBag(c, bag, 110, 940, 1.5, -0.04);
  const milkAt = [500, lerp(820, 900, down)];
  const letGo = [760, lerp(640, 720, down)];
  // 手被挪到哪里，牛奶就放在哪里；手收回去，牛奶留下
  const placed = (draw) => asPlaced(c, letGo, draw);
  placed((k) => milkCarton(k, milk, milkAt[0], milkAt[1], 2.0, 0.03, 3914));
  // 松手以前，手在牛奶旁边：牛奶单独挪开了，手也去那里
  const beside = track(c, (draw) => onCarton(c, milk, milkAt[0], milkAt[1], 2.0, draw));
  const [hx, hy] = beside.at(letGo);
  const wrist = [lerp(hx, 960, away), lerp(hy, 260, away)];
  const putHand = (draw) => hand(c, [wrist[0] - 10, wrist[1] + 10], [200, 200], draw);
  const now = track(c, putHand);
  const cuff = now.at(wrist);
  const elbow = [
    1080 + (cuff[0] - lerp(letGo[0], 960, away)) / 2,
    260 + (cuff[1] - lerp(letGo[1], 260, away)) / 2,
  ];
  const sleeve = tubePts([SLEEVE_ABOVE, elbow, cuff], [190, 176, 160 * now.size], false, true);
  blob(c, sleeve, 3915, 1.2);
  paint(c, HIM.hoodie, INK, 7);
  inkLine(
    c,
    [
      [cuff[0] + 60, cuff[1] - 120],
      [cuff[0] + 20, cuff[1] - 40],
    ],
    3917,
    26,
    HIM.hoodieDark,
  );
  putHand((k) => roundHand(k, wrist[0] - 10, wrist[1] + 10, 92, 3916));
}

/** 手松开以前在 grip：手挪开、缩放、转过以后，它放下的东西也照样挪，但手收回去时不跟着走 */
function asPlaced(c, grip, draw) {
  c.save();
  if (hand.moved()) {
    const [x, y] = [grip[0] - 10, grip[1] + 10];
    c.translate(x + hand.value("x"), y + hand.value("y"));
    c.rotate((hand.value("rotation") * Math.PI) / 180);
    c.scale(hand.value("scale"), hand.value("scale"));
    c.translate(-x, -y);
  }
  draw(c);
  c.restore();
}

/** 这堂课：她躲起来、他低头看牛奶、递牛奶、把牛奶留在她桌上 */
function physicsClass(c, abs) {
  if (abs < EV.classFace) fromHisSeat(c, abs);
  else if (abs < BAR(5)) hisFace(c, abs);
  else if (abs < EV.milkLeft) offeringMilk(c, abs);
  else leavingMilk(c, abs);
}

/** 从手机上她的照片切进回忆：画面抖成一条条竖线，照片里她的脸变成教室里的她 */
function intoMemory(c, abs) {
  const p = phase(abs, EV.memIn, BAR(4));
  oldScreenCut(
    c,
    abs,
    p,
    (k) => shotHistory(k, abs, { phone }),
    (k) => physicsClass(k, abs),
    0.5,
  );
}

stage(EV.memIn, (ctx, abs) => {
  if (abs < BAR(4)) intoMemory(ctx, abs);
  else oldFilm(ctx, abs, (k) => physicsClass(k, abs));
  bloom(ctx, 0.22, 24);
});
