// 同学：能挪、能缩放、能转，能换表情。用法和 stage.js 的 person 一样，姿势是 drawPerson 的。
import { actor } from "./stage.js";

/** 能选的表情，和 drawPerson 的 face 对应。“按剧情”是镜头里演的那样。换了表情，脸上的叉就不画了 */
const FACES = {
  按剧情: {},
  平静: { face: "flat", x: 0 },
  开心: { face: "smile", x: 0 },
  大笑: { face: "laugh", x: 0 },
  惊讶: { face: "o", x: 0 },
  难过: { face: "sad", x: 0 },
};

/** 头顶在哪里，从头的中心量 */
const TOP = -124;

/** 站着、举起手的同学，整个人的框，见 classmate 的 box */
export const HANDS_UP = [-205, -225, 205, 720];

/**
 * 一个同学。at 是头的中心，s 是 drawPerson 的大小：
 *   const jie = classmate("jie", "阿杰");
 *   jie(ctx, [300, 800], 0.8, (c) => drawPerson(c, 300, 800, 0.8, jie.mood(pose)));
 * box 是框，要把人整个框住，从头的中心量，单位和 drawPerson 一样。写一个数，就是框到头下面多远：只看见头 120，
 * 半身 360，站着的全身 720。举着手、戴着帽子的，四边都写：[左, 上, 右, 下]。
 * 平时腿被挡住、挪开以后才画出来的，feet 写挪开以后框到头下面多远。
 */
export function classmate(id, name) {
  const mood = { type: "choice", name: "表情", options: Object.keys(FACES), default: "按剧情" };
  const put = actor(id, name, { mood }, { round: true });
  const here = (ctx, [x, y], s, draw, box = 360, feet = undefined) => {
    const [left, top, right, bottom] = Array.isArray(box) ? box : [-200, TOP, 200, box];
    const half = (Math.max(TOP, top) + bottom) / 2; // 缩放和转动绕着身子的正中，举起手来也不变
    const foot = put.moved() ? (feet ?? bottom) : bottom;
    const size = [left, top - half, right, foot - half].map((each) => each * s);
    put(ctx, [x, y + half * s], size, draw);
  };
  here.value = put.value;
  here.moved = put.moved;
  here.mood = (pose) => ({ ...pose, ...FACES[put.value("mood")] });
  return here;
}
