// 她的速写本：封面、线圈、纸边，和她举着它的姿势、捏着它的手。里面一页页的画在 pages.js。
import { inkLine, oval, paint, rbox, shaded } from "./draw.js";
import { HER, INK } from "./look.js";
import { PAGE_H, PAGE_W } from "./pages.js";
import { whiteCatFace } from "./phoneui.js";
import { aside } from "./stage.js";
import { mapleLeaf } from "./story.js";

/** 牛皮纸封面，坐标和一页纸一样：圆标签上贴着她的白猫，右下角一片小红枫叶 */
export function sketchCover(c, seed = 9541) {
  const w = PAGE_W,
    h = PAGE_H;
  shaded(
    c,
    () => rbox(c, 0, 0, w, h, 10, seed, 0.6),
    "#c9a274",
    () => {
      c.fillStyle = "rgba(120,80,40,0.16)";
      for (let i = 0; i < 60; i++) c.fillRect((i * 137) % w, (i * 211) % h, 4, 4);
      c.fillStyle = "rgba(255,240,210,0.2)";
      c.fillRect(0, 0, w * 0.4, h);
      // 下边磨旧了
      c.fillStyle = "rgba(90,60,30,0.14)";
      c.fillRect(0, h - 40, w, 40);
    },
    INK,
    4.5,
  );
  shaded(
    c,
    () => oval(c, w * 0.42, h * 0.42, 150, 150, seed + 1, 0.8),
    "#fffaf0",
    () => {
      oval(c, w * 0.42 + 20, h * 0.42 + 24, 140, 136, seed + 2, 0.6);
      paint(c, "rgba(200,180,150,0.25)", null);
    },
    INK,
    4.5,
  );
  whiteCatFace(c, w * 0.42, h * 0.42, 2.6, seed + 3);
  mapleLeaf(c, w * 0.8, h * 0.83, 62, 0.4, seed + 4, 1, "#e2483f", 3);
}

/** 压在下面的几页，从右边和下边露出一点 */
export function sketchEdges(c, seed = 9550) {
  for (let k = 3; k >= 1; k--) {
    c.fillStyle = k === 3 ? "#b98f63" : "#efe8d8";
    rbox(c, k * 2, k * 5, PAGE_W, PAGE_H, 6, seed + k, 0.4);
    c.fill();
    c.strokeStyle = "rgba(70,62,52,0.4)";
    c.lineWidth = 2;
    c.stroke();
  }
}

/** 上边的一排线圈 */
export function sketchSpiral(c, seed = 9560) {
  for (let i = 0; i < 12; i++) {
    oval(c, 26 + (i * (PAGE_W - 52)) / 11, -2, 8, 16, seed + i, 0.3);
    paint(c, null, "#7c7c84", 4.5);
  }
}

/**
 * 本子在她手里有多大。从这里往下都用她的坐标：头的中心是 0, 0，单位和 drawKid 一样，本子左右居中，
 * top 是它的上边在哪里。
 */
export const BOOK_W = 240;

export const BOOK_H = 320;

/** 本子的上边：抱在胸前、举到鼻子、举过头挡住整张脸 */
const TOP_CHEST = 190;

const TOP_PEEK = 62;

export const TOP_HIDE = -150;

/** 手捏在本子的两边：离正中多远，从上边往下占本子高的多少 */
const HAND_X = 126;

const GRIP_AT = 0.73;

/** a 到 b 之间，走到 k 成的数 */
export const mixN = (a, b, k) => a + (b - a) * k;

/** 本子的上边在哪里。raise 从 0 到 1，从胸前举到鼻子；hide 从 0 到 1，再往上挡住脸。 */
export const holdTop = (raise, hide) => mixN(mixN(TOP_CHEST, TOP_PEEK, raise), TOP_HIDE, hide);

/** 本子上边在 top 时两条胳膊的位置；挡脸的时候胳膊肘跟着抬高 */
function holdingArms(top, hide) {
  const y = top + GRIP_AT * BOOK_H;
  const elbow = (side) => [side * (146 + 6 * hide), 330 - 68 * hide];
  return {
    arms: "custom",
    elbowL: elbow(-1),
    elbowR: elbow(1),
    handL: [-HAND_X, y],
    handR: [HAND_X, y],
    shapeL: "hidden",
    shapeR: "hidden",
  };
}

/** 她举着本子的姿势，raise 和 hide 同 holdTop：红着脸从本子上边偷看，挡住以后闭上眼。sway 是头歪多少。 */
export function holdPose(raise, hide, sway = 0) {
  const peek = raise > 0.55;
  return {
    who: "girl",
    body: "full",
    legs: "stand",
    ...holdingArms(holdTop(raise, hide), hide),
    eyes: hide > 0.3 ? "shut" : peek ? "open" : "happy",
    look: [-0.5, 0.1],
    brows: peek ? "worried" : "flat",
    mouth: "smile",
    blush: 0.35 + 0.45 * raise,
    tilt: -0.06 + sway,
    turn: -0.15,
    headY: 6 * raise + 8 * hide,
  };
}

/**
 * 本子被单独挪开以后，她的胳膊还够得着：把 pose 里的手挪到本子现在的地方，胳膊肘跟一半。她的头在 at、大小是 s；
 * place(ctx, draw) 是画本子用的那个函数，draw 在本子挪过以后的坐标里画。
 */
export function reachBook(ctx, [x, y], s, pose, place) {
  const back = ctx.getTransform().inverse();
  let moved;
  aside(() => place(ctx, (b) => (moved = back.multiply(b.getTransform()))));
  const follow = (hand) => {
    const to = moved.transformPoint({ x: x + hand[0] * s, y: y + hand[1] * s });
    return [(to.x - x) / s, (to.y - y) / s];
  };
  const half = (elbow, hand, to) => [
    elbow[0] + (to[0] - hand[0]) / 2,
    elbow[1] + (to[1] - hand[1]) / 2,
  ];
  const handL = follow(pose.handL),
    handR = follow(pose.handR);
  return {
    ...pose,
    handL,
    handR,
    elbowL: half(pose.elbowL, pose.handL, handL),
    elbowR: half(pose.elbowR, pose.handR, handR),
  };
}

/** 合着的本子 */
export function heldBook(c, top) {
  c.save();
  c.translate(-BOOK_W / 2, top);
  c.scale(BOOK_W / PAGE_W, BOOK_H / PAGE_H);
  sketchEdges(c);
  sketchCover(c);
  sketchSpiral(c);
  c.restore();
}

/** 一只圆圆的手，手指搭在本子正面。side 是 -1（画面左边）或 1。 */
function bookHand(c, x, y, side, seed) {
  shaded(
    c,
    () => oval(c, x, y, 30, 29, seed, 0.8),
    HER.skin,
    () => {
      oval(c, x + 12, y + 14, 24, 18, seed + 1, 0.6);
      paint(c, "rgba(196,150,96,0.35)", null);
    },
    INK,
    4.5,
  );
  for (const dy of [-9, 5])
    inkLine(
      c,
      [
        [x + side * 2, y + dy],
        [x + side * 18, y + dy + 2],
      ],
      seed + 2 + dy,
      2.2,
      "#c99f75",
    );
}

/** 捏着本子两边的手，画在本子上面 */
export function bookHands(c, top) {
  const y = top + GRIP_AT * BOOK_H;
  bookHand(c, -HAND_X, y, -1, 9380);
  bookHand(c, HAND_X, y, 1, 9386);
}
