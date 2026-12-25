// 关掉飞行模式以后，手机上涌进来的消息，和盖在画面上的那条大通知。还有几个镜头里弹出来的大字。
import { fit, measure, text, W } from "./draw.js";
import { notification, notificationHeight, SW } from "./phone.js";
import { CLASS, NAME } from "./story.js";

/** 班长说走廊里他们在藏什么：「99+」的镜头冲进这一条，再盖在重放的走廊上 */
export const FROM_MONITOR = { title: NAME.monitor, body: "横幅藏了一整天 差点被你看见哈哈" };

/** 小雨说教室里那阵笑是怎么回事：盖在重放的教室上 */
export const FROM_YU = {
  title: NAME.yu,
  body: `上课大家是在笑${NAME.jie}差点说漏嘴…不是笑你啦`,
};

/** 妈妈的消息：他看完抬头看向窗外 */
export const FROM_MOM = { title: NAME.mom, body: "同学们在楼下等你两个小时了" };

/**
 * 没收到的消息，按收到的先后排，在「99+」那个镜头里一条接一条涌进来。加一条、删一条，就加一行、删一行：
 * 来得快一点或者慢一点，时间正好用完。班长那条要留着，镜头最后冲进它。
 */
export const NOTES = [
  // 班级群。count 是图标上的红色数字，「99+」那个镜头里跟着它自己的参数变
  { title: CLASS, body: `${NAME.jie}：生日快乐！！！！！`, count: "99+" },
  // 阿杰在楼下等急了
  { title: NAME.jie, body: "寿星？？？人呢？？？" },
  // 大家轮流打来的电话
  {
    title: "未接来电 (23)",
    body: `${NAME.jie}、${NAME.monitor}、${NAME.yu}、${NAME.mom}…`,
    kind: "call",
  },
  FROM_YU,
  FROM_MONITOR,
  FROM_MOM,
  // 阿杰，最后到的一条
  { title: NAME.jie, body: "快下楼！！！蛋糕要化了！！！" },
];

/** 大通知的中心在画面多高的地方 */
export const NOTE_Y = 380;

/** 大通知有多宽 */
export const NOTE_W = 1000;

/** 没给 actor 时的 put：原样画，不能单独拖 */
const inPlace = (ctx, _at, _size, draw) => draw(ctx);

/** 画面上方的一条大通知，k 从 0 到 1 时滑下来。put 是场景里建的 actor，给了就能单独拖。 */
export function bigNote(ctx, note, k, put = inPlace) {
  if (k <= 0) return;
  const scale = NOTE_W / (SW - 44);
  const height = notificationHeight(ctx, SW - 44, note) * scale;
  put(ctx, [W / 2, NOTE_Y], [NOTE_W, height], (c) => {
    c.save();
    c.translate((W - NOTE_W) / 2, NOTE_Y - height / 2 - (1 - k) * 120);
    c.scale(scale, scale);
    c.shadowColor = "rgba(0,0,0,0.35)";
    c.shadowBlur = 24;
    notification(c, 0, 0, SW - 44, note, k);
    c.restore();
  });
}

/**
 * 弹在画面上的几个大字，像贴纸。put 是场景里建的 actor；(x, y) 是中心，字长了往左让，再长就缩小，不出画面。
 * look 里 pop 是弹出来多少，tilt 是歪多少（弧度），halo(ctx) 画字后面的光（可以不给），别的同 draw.js 的 text。
 */
export function popWords(ctx, put, words, x, y, { pop, tilt, halo, ...style }) {
  if (!words.trim()) return;
  const size = fit(ctx, words, style.size, 840, style.font);
  const width = measure(ctx, words, size, style.font);
  const cx = Math.min(x, W - 70 - width / 2);
  put(ctx, [cx, y], [width + 40, size * 1.4], (c) => {
    c.save();
    c.translate(cx, y);
    c.rotate(tilt);
    c.scale(pop, pop);
    halo?.(c);
    text(c, words, 0, 0, { ...style, size });
    c.restore();
  });
}
