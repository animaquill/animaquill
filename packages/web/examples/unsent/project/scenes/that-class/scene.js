// 还是那堂物理课，从她这边看：她躲在课本后面是因为脸红了，还偷偷看他。放学后她跑回来，把那盒草莓牛奶贴在脸上。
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
  standingLegs,
  stretchArm,
  track,
} from "../../code/class.js";
import {
  backOut,
  bloom,
  blurred,
  camera,
  glow,
  oldFilm,
  oval,
  paint,
  rimFigure,
  rr,
} from "../../code/draw.js";
import { littleHearts } from "../../code/her-room.js";
import { drawKid } from "../../code/kid.js";
import { vignette } from "../../code/lens.js";
import { HER, INK } from "../../code/look.js";
import { lerp, phase, smooth } from "../../code/math.js";
import { actor, person, stage } from "../../code/stage.js";
import { EV, pulse } from "../../code/timing.js";

const she = person("she", "她", { who: "girl" });
const book = actor("book", "课本");
const milk = actor("milk", "草莓牛奶");
const hand = actor("hand", "他的手");
const bag = actor("bag", "她的书包");
const hearts = actor("hearts", "冒出来的心", {}, { sparse: true });

/** 放学后她站在课桌后面，头的中心在哪里 */
const AT_DESK = [420, 400];

/** 这时她有多大 */
const AT_DESK_S = 1.6;

/** 牛奶放在她桌上的时候在哪里 */
const LEFT_THERE = [500, 900];

/** 上课那一刻，和他看到的是同一个画面：课本啪地举起来挡住脸，然后慢慢放低，露出一双眼睛偷看他。镜头冲着她的眼睛越推越快 */
function behindTheBook(c, abs) {
  const [x, y] = HER_SEAT;
  const s = HER_SEAT_S;
  const snap = backOut(phase(abs, EV.hide2, EV.hide2 + 0.16));
  const peek = smooth(phase(abs, EV.peek, EV.peek + 0.22));
  const pull = Math.pow(phase(abs, EV.peek, EV.afterClass), 2.2);
  const beat = pulse(abs, 6);
  const z = (1.1 + 0.05 * snap) * (1 + 0.16 * pull) * (1 + 0.012 * beat * peek);
  const eyeY = y + 36 * s;
  blurred(
    c,
    3.2,
    (b) => {
      camera(b, 540, 900, 1.13 + 0.06 * pull, 0, 0, -30);
      classFromSeat(b, abs);
    },
    "bookClass",
  );
  c.save();
  camera(c, x, lerp(y + 120, eyeY, pull), z);
  // 课本举着时手在它两边，放低以后垂到它后面：弯着的胳膊会从课本两边支出来
  const handY = peek < 0.4 ? 170 : 430;
  const pose = she.mood({
    who: "girl",
    outfit: "cardigan",
    body: "bust",
    eyes: peek > 0.3 ? "open" : "shut",
    brows: "worried",
    mouth: "bite",
    blush: 1,
    look: [0, 0.05],
    handL: [-140, handY],
    handR: [140, handY],
    shapeL: "hidden",
    shapeR: "hidden",
  });
  const settle = 1 - phase(abs, EV.hide2, EV.hide2 + 0.5);
  const cover = {
    x: x + 6,
    y: y + lerp(lerp(420, 110, snap), 262, peek) * s,
    rot: -0.05 + 0.03 * Math.sin((abs - EV.hide2) * 18) * settle,
  };
  herInFront(c, { she, book }, pose, {
    cover,
    more: (k) => littleHearts(k, abs, EV.peek + 0.1, x + 30, y - 140 * s, hearts),
  });
  c.restore();
  // 他的课桌离镜头最近，动得最多
  c.save();
  camera(c, 540, 1500, 1.05 + 0.1 * pull);
  hisDesk(c, abs, { milk, hand });
  c.restore();
  vignette(c, 0.25 * pull, 540, 900, 380, 1200);
}

/** 放学后，教室空了，太阳快下山。她跑回来拿书包，看见桌上那盒牛奶，拿起来贴在脸上，笑了 */
function takingMilk(c, abs) {
  const t0 = EV.afterClass;
  const grab = smooth(phase(abs, t0 + 0.08, t0 + 0.3));
  const lift = smooth(phase(abs, t0 + 0.3, t0 + 0.7));
  const hug = smooth(phase(abs, t0 + 0.6, t0 + 0.8));
  // 镜头跟着牛奶往上走，靠近她一点
  const rise = smooth(phase(abs, t0 + 0.3, t0 + 0.85));
  const z = (1 + 0.14 * rise) * (1 + 0.03 * smooth(phase(abs, t0 + 0.85, EV.now)));
  const middle = lerp(960, 770, rise);
  blurred(
    c,
    5,
    (b) => {
      camera(b, 380, lerp(900, 820, rise), 1.6 * (1 + 0.06 * rise));
      classroom(b, abs);
    },
    "milkClass",
  );
  glow(c, 140, 420, 1000, "rgba(255,180,110,0.4)");
  c.save();
  camera(c, 540, middle, z, 0, 0, 960 - middle);
  const [x, y] = AT_DESK;
  const s = AT_DESK_S;
  const putHer = (draw) => she(c, AT_DESK, s, draw, 440, 850);
  const her = track(c, putHer);

  // 牛奶从桌上到她脸边；离我们越来越远，所以越来越小。桌上的位置不跟着她，脸边的跟着她
  const cheek = her.at([x + 125 * s, y + 115 * s]);
  const [mx, my] = [lerp(LEFT_THERE[0], cheek[0], lift), lerp(LEFT_THERE[1], cheek[1], lift)];
  const ms = lerp(2.0, 1.05 * her.size, lift);
  const rot = lerp(0.03, 0.16 + her.turn, lift);

  // 她的右手从身边伸过去，跟着牛奶
  const hold = track(c, (draw) => onCarton(c, milk, mx, my, ms, draw)).at([
    mx + 30 * ms,
    my + 90 * ms,
  ]);
  const rest = her.at([x + 118 * s, y + 430 * s]);
  const wrist = her.back([lerp(rest[0], hold[0], grab), lerp(rest[1], hold[1], grab)]);
  const pose = she.mood({
    who: "girl",
    outfit: "cardigan",
    body: "bust",
    eyes: hug > 0.4 ? "happy" : "open",
    mouth: hug > 0.4 ? "smile" : "o",
    blush: 0.5 + 0.45 * hug,
    look: [0.3 - 0.3 * lift, 0.9 - 0.9 * lift],
    tilt: 0.12 * hug,
    handR: [(wrist[0] - x) / s, (wrist[1] - y) / s],
    bendR: -1,
    handL: [-112, 430],
    shapeR: "hidden",
    shapeL: "hidden",
  });
  // 平时课桌、牛奶和书包挡着她的手，哪样被挪开了就画出来；拿着牛奶的胳膊要够得着
  if (she.moved() || milk.moved() || bag.moved()) {
    pose.shapeL = "relax";
    if (grab <= 0.5) pose.shapeR = "relax";
  }
  if (grab > 0.5 && (she.moved() || milk.moved())) stretchArm(pose, 1, pose.handR);
  const girl = (k) => {
    if (she.moved()) standingLegs(k, x, y, s, true);
    drawKid(k, x, y, s, pose);
  };
  putHer((k) => rimFigure(k, girl, -1, -0.4, "rgb(255,214,160)", 0.65, 7));
  deskFront(c, 540, 1180, 2.0, 3913);
  herBag(c, bag, 110, 940, 1.5, -0.04);
  milkCarton(c, milk, mx, my, ms, rot, 3914);
  if (grab > 0.5) onCarton(c, milk, mx, my, ms, (k) => herFingers(k, mx, my, ms, rot));
  putHer((k) => littleHearts(k, abs, t0 + 0.72, x + 330, y - 20, hearts));
  c.restore();
}

/** 她握着牛奶盒的手指：大拇指在近的一边，四根手指绕到前面。x、y、s、rot 和牛奶一样 */
function herFingers(c, x, y, s, rot) {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.scale(s, s);
  oval(c, -60, 70, 16, 22, 3915, 0.4);
  paint(c, HER.skin, INK, 4 / s);
  for (let j = 0; j < 4; j++) {
    rr(c, -6 + j * 3, 30 + j * 26, 72 - j * 6, 24, 12);
    paint(c, HER.skin, INK, 4 / s);
  }
  c.restore();
}

stage(EV.umHold, (ctx, abs) => {
  oldFilm(ctx, abs, (k) => (abs < EV.afterClass ? behindTheBook(k, abs) : takingMilk(k, abs)));
  bloom(ctx, 0.2, 24);
});
