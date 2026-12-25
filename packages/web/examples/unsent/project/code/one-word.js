// 画面怎么沉进那个「嗯」里，两个镜头都要用：一个沉进去，一个从里面退出来。
import { bubbleAt } from "./chat.js";
import { H, W } from "./draw.js";
import { lerp, phase, smooth } from "./math.js";
import { SH, SW } from "./phone.js";
import { HISTORY } from "./story.js";
import { BAR, beatAt } from "./timing.js";

/** 冲进他的眼睛，看见他盯着的手机 */
export const CHAT_FROM = beatAt(44);

/** 「对方正在输入...」彻底停了，他被吸进那个「嗯」里 */
const SINK_FROM = beatAt(46);

/** 吸到底了，这以后几乎不动 */
const SINK_END = 24.3;

/** 这一段到这里结束，下一个镜头从同样的位置退出来 */
export const WORD_END = BAR(12);

/**
 * 她那个「嗯」的中间在屏幕的哪里（屏幕坐标）。chat 是这一刻的聊天，她的「嗯」紧跟在 HISTORY 后面。
 * 「嗯」删空了，就对着最新的一条消息；一条都没有，就对着屏幕中间。
 */
export function wordAt(c, chat) {
  let bubble = bubbleAt(c, chat, HISTORY.length);
  for (let i = chat.items.length - 1; i >= 0 && !bubble; i--) bubble = bubbleAt(c, chat, i);
  if (!bubble) return [SW / 2, SH / 2];
  return [bubble.x + bubble.w / 2 - 1.5, bubble.y + bubble.h / 2 + 17];
}

/** 四周的黑往「嗯」收拢。x, y 是「嗯」在画面的哪里，s 是手机的大小，dark 是收了多少，0 到 1。 */
export function wordSpotlight(c, x, y, s, dark) {
  const r0 = (110 - 64 * dark) * s;
  const g = c.createRadialGradient(x, y, r0, x, y, r0 + 650 - 490 * dark);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(1, `rgba(0,0,0,${(0.4 + 0.58 * dark).toFixed(3)})`);
  c.fillStyle = g;
  // 手机挪开、缩小以后，黑的地方还得盖满画面
  c.fillRect(-3 * W, -3 * H, 7 * W, 7 * H);
}

/**
 * 这一刻「嗯」摆在画面的 x, y，手机的大小是 s、转 rot 弧度，四周收得多暗是 dark。先是盯着看，慢慢推近、画面有点歪；
 * 停止输入以后越冲越快，一直冲到只剩这个字，歪的也正了过来。
 */
export function wordPlacement(abs) {
  const stare = phase(abs, CHAT_FROM, SINK_FROM);
  const s0 = 1.0 + 0.08 * stare;
  const dive = Math.pow(phase(abs, SINK_FROM, SINK_END), 2.2);
  const s1 = 4.6 * (1 + 0.05 * smooth(phase(abs, SINK_END, WORD_END)));
  const s = s0 * Math.pow(s1 / s0, dive);
  // 「嗯」往画面中间滑，按还看得见多大一块屏幕来算
  const slide = (1 / s0 - 1 / s) / (1 / s0 - 1 / s1);
  return {
    s,
    rot: (-0.025 - 0.025 * stare) * (1 - dive),
    x: lerp(400, 540, slide),
    y: lerp(1215, 880, slide),
    dark: Math.min(0.98, 0.45 + 0.45 * smooth(stare) + 0.08 * dive),
  };
}
