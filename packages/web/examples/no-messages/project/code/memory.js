// 今天上午那两段回忆共用的：吓一跳的叹号、汗滴、晒在身上的太阳、同学脸上的叉怎么揭开、手怎么跟着拿着的东西走。
import { figureMask, glow, oval, paint, poly, rimLight } from "./draw.js";
import { INK } from "./look.js";

/** 头顶冒出来的叹号，下面的点在 x, y + 26。k 是大小，0 就不画；rot 是歪多少弧度 */
export function bang(c, x, y, k, rot) {
  if (k <= 0.01) return;
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.scale(k, k);
  poly(
    c,
    [
      [-13, -66],
      [13, -66],
      [6, 4],
      [-6, 4],
    ],
    931,
    1,
  );
  paint(c, "#ffe45c", INK, 5);
  oval(c, 0, 26, 10, 10, 932, 0.5);
  paint(c, "#ffe45c", INK, 5);
  c.restore();
}

/** 一滴汗，a 是不透明度 */
export function sweatDrop(c, x, y, a) {
  if (a <= 0.01) return;
  c.save();
  c.globalAlpha *= a;
  c.beginPath();
  c.moveTo(x, y - 26);
  c.quadraticCurveTo(x + 13, y - 4, x + 13, y + 6);
  c.arc(x, y + 6, 13, 0, Math.PI);
  c.quadraticCurveTo(x - 13, y - 4, x, y - 26);
  c.closePath();
  c.fillStyle = "#bfe6ff";
  c.fill();
  c.strokeStyle = INK;
  c.lineWidth = 4;
  c.stroke();
  c.restore();
}

/** 同学脸上的叉揭开了 revealed 成：0 是他记得的样子，只有叉；1 是真正的样子，都在笑。给 drawPerson 的姿势用 */
export const faceOf = (revealed) => (revealed > 0 ? { x: 1 - revealed, face: "laugh" } : {});

/** 叉揭开时脸上亮的那一下，x、y、s 和画这个人时一样 */
export function revealGlow(c, x, y, s, revealed) {
  if (revealed <= 0 || revealed >= 1) return;
  glow(c, x, y, 220 * s, "rgba(255,240,200,0.85)", Math.sin(Math.PI * revealed));
}

/** 画一个人，朝窗的那一侧描一道暖的太阳光。(ux, uy) 从人指向窗，a 是光的浓度 */
export function sunRim(c, draw, ux, uy, a) {
  draw(c);
  const mask = figureMask(c, draw, "sunlit");
  rimLight(c, mask, ux, uy, 5, "rgb(255,238,200)", a, "lighter", 6);
}

/** view 是 getTransform() 记下的坐标，里面的一点 [x, y] 在 c 现在的坐标里是哪里 */
export function pointFrom(view, c, [x, y]) {
  const at = c.getTransform().inverse().multiply(view).transformPoint({ x, y });
  return [at.x, at.y];
}

/** 同学的手垂在身边时，手腕在哪里：画面左边的和右边的，从头算起 */
export const HAND_DOWN = { left: [-112, 352], right: [112, 352] };

/** 同学的肩离中线多远、在头的中心下面多低 */
const SHOULDER = [90, 156];

/** 同学的胳膊伸直有多长 */
const ARM = 252;

/**
 * 同学拿着的地方现在在 grip：够得着，手就在那里；够不着，松开手垂到身边。side 是 "left" 或 "right"。
 * slack 是差多远还算够得着，东西越大，手越能换个地方握。返回 [手腕, 手形]。
 */
export function holdAt(grip, side, slack = 30) {
  const shoulderX = side === "left" ? -SHOULDER[0] : SHOULDER[0];
  const far = Math.hypot(grip[0] - shoulderX, grip[1] - SHOULDER[1]);
  return far > ARM + slack ? [HAND_DOWN[side], "relax"] : [grip, "hold"];
}
