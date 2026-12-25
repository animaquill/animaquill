// 岗亭的几个镜头共用的：推近他的脸时镜头在哪里、他手里的手机，还有他、手机、桌上的照片被挪开以后要补画的部分。
import { D, drawDad, furLapel, roundHand, sleeve } from "./dad.js";
import { oldPhoto } from "./desk-detail.js";
import {
  backOut,
  blob,
  easeInOut,
  figureMask,
  H,
  ik2,
  inkLine,
  lerp2,
  onFigure,
  paint,
  poly,
  shaded,
  W,
} from "./draw.js";
import { INK } from "./look.js";
import { phase } from "./math.js";
import { phoneBack } from "./phone.js";
import { carried } from "./stage.js";

/** 镜头对着他的脸推近，对准的是画面上的这一点 */
export const FACE_AT = [540, 590];

/**
 * 他看到她的话以后 u 秒，镜头推到多近：先猛地一顶，捂住嘴时慢慢推向眼睛，笑出来时退回一点。
 * 下一个场景从这里最后的样子退出窗外，两个场景的脸才接得上。
 */
export function faceZoom(u) {
  return (
    1 +
    0.07 * backOut(phase(u, 0, 0.18)) +
    0.2 * easeInOut(phase(u, 0.6, 1.5)) -
    0.08 * easeInOut(phase(u, 1.5, 2.17))
  );
}

/** 他的手机的背面：x、y 是中心，width、height 是宽高，rot 是转了多少弧度 */
function hisPhoneBack(c, { x, y, width, height, rot = 0 }) {
  phoneBack(c, x, y, width, height, rot, 0, {
    detailed: true,
    caseColor: "#252d35",
    cameraColor: "#343e47",
  });
}

/** 他的两条腿和鞋，要在上身之前画，让衣摆盖住腿根。原点是他的头，单位和 drawDad 一样 */
export function dadLegs(c, color = D.uni, shade = D.uniDk) {
  for (const side of [-1, 1]) {
    blob(
      c,
      [
        [side * 16, 846],
        [side * 126, 846],
        [side * 156, 880],
        [side * 146, 900],
        [side * 14, 900],
      ],
      4710 + side,
      0.8,
    );
    paint(c, "#1a1b20", INK, 5.5);
    shaded(
      c,
      () =>
        poly(
          c,
          [
            [side * 2, 570],
            [side * 162, 570],
            [side * 138, 862],
            [side * 18, 862],
          ],
          4720 + side,
          1,
        ),
      color,
      () => {
        c.fillStyle = shade;
        c.fillRect(side > 0 ? 84 : -52, 560, 100, 320);
      },
      INK,
      5.5,
    );
  }
}

/** 画他。平时只画上半身（下面在桌子后面、画面外面），被挪开以后连腿一起画。dad 是场景里建的对象 */
export function wholeDad(c, dad, [x, y], s, pose) {
  if (dad.moved()) {
    c.save();
    c.translate(x, y);
    c.scale(s, s);
    dadLegs(c);
    c.restore();
  }
  drawDad(c, x, y, s, pose);
}

/** 他的上臂最多画多长，单位和 drawDad 一样 */
const UPPER_ARM = 185;

/** 他的小臂最多画多长；朝着我们伸过来的时候看着短，所以没有最短 */
const FOREARM = 230;

/** 手机在身前时，胳膊肘垂在身子两侧的这里：离中间多远、多高 */
const ELBOW = [156, 470];

/** 右手捂着嘴时，胳膊肘在这里 */
const RAISED_ELBOW = [190, 470];

/** 胳膊够到 hand 时胳膊肘在哪里：能垂在身边就垂在身边，手远了才被带过去；再远，胳膊就伸直、拉长 */
function elbowFor(shoulder, hand, side) {
  const hanging = [side * ELBOW[0], ELBOW[1]];
  const far = Math.hypot(hand[0] - shoulder[0], hand[1] - shoulder[1]);
  const longer = Math.max(1, far / (UPPER_ARM + FOREARM));
  const apart = Math.hypot(hanging[0] - hand[0], hanging[1] - hand[1]);
  const pulled = lerp2(hand, hanging, Math.min(1, FOREARM / apart));
  if (Math.hypot(pulled[0] - shoulder[0], pulled[1] - shoulder[1]) <= UPPER_ARM) return pulled;
  const [one, other] = [1, -1].map(
    (bend) => ik2(shoulder, hand, UPPER_ARM * longer, FOREARM * longer, bend)[0],
  );
  const off = (elbow) => Math.hypot(elbow[0] - hanging[0], elbow[1] - hanging[1]);
  return off(one) < off(other) ? one : other;
}

/**
 * 一只穿着制服袖子的胳膊，从大衣底下伸到 hand。cuff 是手机没挪开时袖口离手的中心多远；side 是 -1 画左边，1 画右边；
 * raised 是抬起来捂嘴的动作做了多少，0 到 1。collar() 画盖住肩头的那一片毛领，不给就不盖。
 */
function reach(c, side, hand, cuff, { raised = 0, collar } = {}) {
  const shoulder = [side * 150, 286 + 34 * raised];
  const elbow = lerp2(elbowFor(shoulder, hand, side), RAISED_ELBOW, raised);
  // 手伸出去以后，袖口在手和胳膊肘之间，不从手的另一头露出来
  const usual = [side * 62, 430];
  const out = Math.min(1, Math.hypot(hand[0] - usual[0], hand[1] - usual[1]) / 140) * (1 - raised);
  const apart = Math.max(1, Math.hypot(elbow[0] - hand[0], elbow[1] - hand[1]));
  const behind = [(26 * (elbow[0] - hand[0])) / apart, (26 * (elbow[1] - hand[1])) / apart];
  const [dx, dy] = lerp2(cuff, behind, out);
  const wrist = [hand[0] + dx, hand[1] + dy];
  sleeve(c, shoulder, elbow, wrist, D.uni, D.uniDk, side < 0 ? 4400 : 4405, true, !!collar);
  if (!collar) return;
  collar();
  // 毛领只盖住肩头；手抬到自己这边的毛领旁边时，小臂再画在它上面
  if (out < 0.3 || side * hand[0] < 40 || hand[1] > 385) return;
  sleeve(c, elbow, lerp2(elbow, wrist, 0.5), wrist, D.uni, D.uniDk, 4418 + side, false, true);
}

/** 捂住嘴以后手背上的指缝，在手离开手机的动作做到八成以后显出来 */
function fingerGaps(c, toMouth) {
  if (toMouth <= 0.8) return;
  c.save();
  c.globalAlpha *= (toMouth - 0.8) / 0.2;
  for (const x of [-6, 10, 26])
    inkLine(
      c,
      [
        [x, 84],
        [x + 2, 104],
      ],
      4414 + x,
      2,
      D.skinDeep,
    );
  c.restore();
}

/**
 * 手机被挪开以后的两只手：左手握着它的边，右手在它后面点屏幕、扶着它，或者捂着嘴；手机到哪里，手就伸到哪里。
 * 原点是他的头，pose 和 held 同 dadWithPhone。
 */
function followPhone(c, phone, pose, held) {
  const on = (point) => carried(c, phone, [held.x, held.y], point);
  const toMouth = pose.arms === "mouth" ? pose.mouthK : 0;
  const typing = pose.arms === "type";
  const left = on([-83 + 21 * toMouth, 430 + 48 * toMouth]);
  const grip = on(typing ? [pose.handAt[0], pose.handAt[1] + 6 * pose.tap] : [62, 430]);
  const right = lerp2(grip, [20, 118], toMouth);
  const lifted = toMouth >= 0.12;
  const collar = (side) => () => furLapel(c, pose, 4300, side);
  const leftSleeve = () => reach(c, -1, left, [23, -10], { collar: collar(-1) });
  const cuff = lerp2(typing ? [18, 14] : [-2, -10], [24, 32], toMouth);
  const rightSleeve = () =>
    reach(c, 1, right, cuff, { raised: toMouth, collar: lifted ? undefined : collar(1) });
  const rightHand = () =>
    roundHand(c, right[0], right[1], typing ? 31 : 34 + 10 * toMouth, D.skin, 4412, typing);
  // 横过胸口的那只胳膊在前面；右手离开手机以后，右胳膊在手机前面
  const behind = lifted ? [leftSleeve] : [leftSleeve, rightSleeve];
  if (left[0] > 0) behind.reverse();
  for (const arm of behind) arm();
  if (typing) rightHand();
  phone(c, [held.x, held.y], [held.width, held.height], (k) => hisPhoneBack(k, held));
  if (lifted) rightSleeve();
  roundHand(c, left[0], left[1], 34, D.skin, 4410, true);
  if (typing) return;
  rightHand();
  fingerGaps(c, toMouth);
}

/**
 * 他拿着手机，头在 at，大小是 s。pose 是 drawDad 的姿势；held 是手机在他身前的位置和大小
 * { x, y, width, height, rot }，以他的头为原点。dad、phone 是场景里建的对象，挪开手机，两只手跟着伸过去。
 */
export function dadWithPhone(c, dad, phone, at, s, pose, held) {
  if (!phone.moved()) {
    const holding = (k) =>
      phone(k, [held.x, held.y], [held.width, held.height], (q) => hisPhoneBack(q, held));
    wholeDad(c, dad, at, s, { ...pose, holding });
    return;
  }
  wholeDad(c, dad, at, s, { ...pose, arms: "none" });
  c.save();
  c.translate(at[0], at[1]);
  c.scale(s, s);
  followPhone(c, phone, pose, held);
  c.restore();
}

/** 手机挪开了多远，[左右, 上下]：屏幕照在他身上的光跟着挪这么多。参数同 dadWithPhone */
export function phoneShift(c, phone, at, s, held) {
  const middle = [at[0] + held.x * s, at[1] + held.y * s];
  const now = carried(c, phone, middle, middle);
  return [now[0] - middle[0], now[1] - middle[1]];
}

/** 桌面四周的暗角，深浅和 desk-detail.js 里整张桌子的一样。night 是没开灯、只有月光的桌子 */
function deskShade(c, night) {
  const [rgb, middle, edge] = night ? ["4,8,18", 0.08, 0.42] : ["8,22,28", 0.035, 0.31];
  const g = c.createRadialGradient(584, 825, 290, 540, 925, 1210);
  g.addColorStop(0, `rgba(${rgb},0)`);
  g.addColorStop(0.66, `rgba(${rgb},${middle})`);
  g.addColorStop(1, `rgba(${rgb},${edge})`);
  c.fillStyle = g;
  c.fillRect(-60, -60, W + 120, H + 120);
}

/**
 * 桌上她的一张照片。spot 是 oldPhoto 的 [x, y, 转多少, 大小, 哪一张]，photo 是场景里建的对象。
 * 平时照片压在玻璃下面，由 deskTop 画，这里只放手柄；loose 时 deskTop 不画照片，在这里单独画。
 */
export function photoOnDesk(c, photo, spot, loose, night = false) {
  const [x, y, , s] = spot;
  const desk = c.getTransform();
  photo(c, [x, y], [170 * s, 215 * s], (k) => {
    if (!loose) return;
    const print = (q) => oldPhoto(q, ...spot);
    print(k);
    const shade = (q) => {
      q.setTransform(desk);
      deskShade(q, night);
    };
    onFigure(k, figureMask(k, print, "photo"), shade);
  });
}
