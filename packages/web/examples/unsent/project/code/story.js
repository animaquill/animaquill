// 三个人的名字、好几个镜头都看得见的话和时间，还有打字、删字、消息弹出来、拇指敲键盘这些动作。
// 同一段聊天在两部手机上都看得见：在这里改一句，两边一起变。长了自动换行，删空了就没有那条消息。
// 聊天记录是一整段，从七月到今晚都在这里；别的字只在一个镜头出现的，在那个片段的参数里。
import { hash } from "./draw.js";
import { homeScreen } from "./home-screen.js";
import { clamp, smooth } from "./math.js";
import { strawberryMilk } from "./props.js";
import { EV } from "./timing.js";

// ---------------------------------------------------------------- 名字
/** 他的名字：她手机上，和他聊天时的标题 */
export const HIS_NAME = "周屿";

/**
 * 她的名字：他手机上，和她聊天时的标题、锁屏上三条通知的标题、她的朋友圈和主页，还有「打了又删」里
 * 他打的那一大段的开头
 */
export const HER_NAME = "林夏";

/** 她的好朋友：「回个嗯就行」里弹下来的提醒、和她聊天时的标题 */
export const MEI = "小美";

// ---------------------------------------------------------------- 那天晚上几点几分，按先后
// 只有一个镜头看得见的，在那个片段的参数里：她的主页 23:31，她和小美聊天 23:13，第二天他回她 07:11
/**
 * 他发出那一大段的时间：聊天里的一行小字（她和小美的聊天里也有），那时他手机左上角的时间，也是夜里他床头闹钟上的时间。
 * 时间轴「小字」轨上还有一张卡写着「10月6日 23:12」，要另外改
 */
export const TONIGHT = "23:12";

/** 他去看她的朋友圈，手机左上角的时间 */
export const LOOKING_BACK = "23:20";

/** 「盯着那个「嗯」」和「蒙上被子」里，他手机左上角的时间 */
export const STILL_WAITING = "00:47";

/**
 * 两个人都没睡着的那一刻：「对面还亮着灯」里他床头的闹钟，「没发出去的一大段」和「其实她高兴坏了」开头
 * 她手机左上角的时间。时间轴「小字」轨上还有两张 00:52 的卡，要另外改
 */
export const LATE_NIGHT = "00:52";

/** 她把一大段发出去的时间：「全部发出去」里她手机左上角，「三条消息」的通知上，后来的聊天里那行小字 */
export const CONFESSED_AT = "00:58";

/**
 * 她等不到回音，又发了两条，各是几点发的：「三条消息」和「嗯！！」里，他的手机上。
 * 时间轴「小字」轨上还有 01:30、03:00 两张卡，要另外改
 */
export const LATE1_AT = "01:30",
  LATE2_AT = "03:00";

/**
 * 第二天早上，他打开手机的时间：「三条消息」里他手机上的时间，「天亮了」「他读完了」「早上的街」里他床头的闹钟。
 * 时间轴「小字」轨上还有一张 07:10 的卡，要另外改
 */
export const MORNING = "07:10";

/**
 * 他发给她的一大段。「发出去了」「打了又删」「回个嗯就行」里最显眼；
 * 「没发出去的一大段」和「全部发出去」里，她的手机上只露着最后一行
 */
export const HIS_LONG =
  "今天那道物理大题我想了一晚上，终于做出来了！明天讲给你听？对了，明天降温，记得多穿点，别又感冒了";

/**
 * 她最后发给他的一个字，十月那次也回了它。「发出去了」里落在他的手机上，「盯着那个「嗯」」整个镜头沉进去的
 * 就是它，「回个嗯就行」里看见她怎么发的
 */
export const JUST_UM = "嗯";

/**
 * 他最后发给她的一句：在「打了又删」里打出来，「以后不打扰你了」里发出去（那时只看得见他的脸），
 * 之后在「盯着那个「嗯」」「蒙上被子」「没发出去的一大段」「全部发出去」的聊天里
 */
export const GIVE_UP = "以后不打扰你了";

// ---------------------------------------------------------------- 她写了一夜的那一大段，由下面几句拼成
/** 开头，从一开始就写好了 */
const EVERY_DAY =
  "才不是这样的！！我每天都在等你的消息，每次都写了好多好多，又怕你嫌我烦，就全删了。";

/** 重新打开聊天以后，她加上的一句 */
const READ_ALL = "你发的每一条我都看了好多遍。";

/** 最后一句的开头 */
export const ACTUALLY = "其实，";

/** 她最不敢说的几个字：打出来，删掉，又打回来 */
export const LOVE = "我喜欢你";

/** 最后一整句，第二天早上他的手机上也会划出来 */
export const LOVE_LINE = `${ACTUALLY}${LOVE}，很久很久了。`;

/**
 * 她写到一半、没敢发的样子：在「没发出去的一大段」的输入框里；「全部发出去」里她重新打开聊天，从这里接着改
 */
export const HER_NIGHT_DRAFT = `${EVERY_DAY}其实我……`;

/** 她终于发给他的一大段：「全部发出去」里她改好发出去，「三条消息」里他在锁屏和聊天里看到，「嗯！！」开头还露着最后一行 */
export const HER_CONFESSION = `${EVERY_DAY}${READ_ALL}${LOVE_LINE}`;

/**
 * 她在「全部发出去」里怎么把草稿改成那一大段，给 editing 用。u0、u1 是从 EV.type4 的开头到结尾走了多少，to 是改成什么：
 * 先删掉「其实我……」，加上一句；写出最不敢说的几个字，删掉；停一下，再打回来，连着打完。
 */
export const CONFESSION_EDITS = [
  { u0: 0.0, u1: 0.1, to: EVERY_DAY },
  { u0: 0.1, u1: 0.53, to: EVERY_DAY + READ_ALL },
  { u0: 0.54, u1: 0.675, to: EVERY_DAY + READ_ALL + ACTUALLY + LOVE },
  {
    u0: 0.68,
    u1: 0.75,
    to: EVERY_DAY + READ_ALL + ACTUALLY + Array.from(LOVE).slice(0, 1).join(""),
  },
  { u0: 0.79, u1: 0.9, to: HER_CONFESSION },
];

/** 他的手机关着，她又发一条。在「三条消息」和「嗯！！」里，他的手机上；几点发的是 LATE1_AT */
export const LATE1 = "你睡了吗？";

/** 她睡着之前发的最后一条，也在那两个镜头里；几点发的是 LATE2_AT */
export const LATE2 = "晚安。";

// ---------------------------------------------------------------- 三个月的聊天记录
/** 她在七月说的，他一直记着。「翻到七月」里，他点的就是这一条旁边她的头像 */
export const MILK_LINE = "对了我最喜欢草莓牛奶了，记住！！";

/**
 * 三个月的聊天，从早到晚，在他的手机上看：七月她话很多，十月只剩一个字。「翻到七月」里他一路往上翻，看得见全部；
 * 别的镜头只看得见最后几条。t 是哪一种：
 *   time     中间一行小字，时间
 *   msg      一条消息，text 是说的话
 *   voice    一条语音，secs 是几秒
 *   sticker  一张表情，kind 是 "cat"（猫）或 "heart"（爱心）
 * me 是他发的，没有就是她发的。
 */
export const HISTORY = [
  { t: "time", text: "7月12日 23:41" },
  { t: "msg", text: "哈哈哈哈哈哈哈你也太好笑了吧！！" },
  { t: "msg", me: true, text: "真的！我当时差点笑出声，老师还看了我一眼" },
  { t: "msg", text: "明天我也要去！！带我一个！" },
  { t: "voice", secs: 52 },
  { t: "msg", text: MILK_LINE },
  { t: "sticker", me: true, kind: "cat" },
  { t: "time", text: "8月20日 00:13" },
  { t: "msg", text: "你睡了吗？我睡不着" },
  { t: "msg", me: true, text: "没睡，在想你说的那部电影" },
  { t: "msg", text: "那我们周末一起看吧～" },
  { t: "time", text: "9月18日 22:30" },
  { t: "msg", me: true, text: "你今天是不是不开心？" },
  { t: "msg", text: "没有啦" },
  { t: "time", text: "10月6日 23:05" },
  { t: "msg", me: true, text: "周末要不要一起去图书馆？" },
  { t: "msg", text: JUST_UM },
  { t: "msg", me: true, text: "那家草莓牛奶出新口味了！" },
  { t: "msg", text: "哦" },
  { t: "time", text: TONIGHT },
  { t: "msg", me: true, text: HIS_LONG },
];

/** 同一段聊天换到她的手机上看：他发的到左边，她发的到右边 */
export const fromHer = (items) => items.map((it) => (it.t === "time" ? it : { ...it, me: !it.me }));

// ---------------------------------------------------------------- 这一刻手机上有哪些消息
/**
 * 她手机上和他的聊天。upto 是 "replay"：那天晚上，他的一大段刚来，她回了一个字；
 * "present"：两个小时以后，他已经说了不打扰，她把一大段发出去。
 */
export function herItems(abs, upto) {
  const items = fromHer(HISTORY);
  if (upto === "replay") {
    const last = items.pop();
    if (abs >= EV.ding2) items.push({ ...last, pop: pop(abs, EV.ding2) });
    if (abs >= EV.send2) items.push({ t: "msg", me: true, text: JUST_UM, pop: pop(abs, EV.send2) });
    return items;
  }
  items.push({ t: "msg", me: true, text: JUST_UM });
  items.push({ t: "msg", text: GIVE_UP });
  if (abs >= EV.send3)
    items.push({ t: "msg", me: true, text: HER_CONFESSION, pop: pop(abs, EV.send3, 0.25) });
  return items;
}

/** 那天夜里从她的「嗯」往后的全部消息。side 是 "his" 或 "hers"，在谁的手机上看。 */
export function afterNight(side) {
  const mine = side === "hers";
  const items = [
    { t: "msg", me: mine, text: JUST_UM },
    { t: "msg", me: !mine, text: GIVE_UP },
    { t: "time", text: CONFESSED_AT },
    { t: "msg", me: mine, text: HER_CONFESSION },
  ];
  for (const [time, words] of [
    [LATE1_AT, LATE1],
    [LATE2_AT, LATE2],
  ])
    if (words !== "") items.push({ t: "time", text: time }, { t: "msg", me: mine, text: words });
  return items;
}

/** 那天夜里他手机上和她的聊天，交给 chatScreen 画。extra 是这一刻别的东西：输入框里的字、键盘、往上翻了多少 */
export function hisNightChat(abs, extra = {}) {
  const items = [...HISTORY];
  if (abs >= EV.um1) items.push({ t: "msg", text: JUST_UM, pop: pop(abs, EV.um1) });
  if (abs >= EV.send1) items.push({ t: "msg", me: true, text: GIVE_UP, pop: pop(abs, EV.send1) });
  return {
    title: HER_NAME,
    time: abs < EV.mirrorEnd ? TONIGHT : STILL_WAITING,
    me: "boy",
    them: "girl",
    items,
    dark: true,
    ...extra,
  };
}

/** 她手机的主屏幕，壁纸是他想送给她的那盒草莓牛奶 */
export function herHome(c, abs, time, o = {}) {
  homeScreen(c, abs, { time, ...o, art: (k) => strawberryMilk(k, 300, 900, 1.25, -0.08, 3390) });
}

// ---------------------------------------------------------------- 打字、删字、弹出来
/** abs 在不在这一段里，w 是 [开始, 结束] */
export const inWin = (abs, w) => abs >= w[0] && abs < w[1];

/** 一样东西在 t 时弹出来，弹到了几成，d 秒弹完 */
export const pop = (abs, t, d = 0.18) => clamp((abs - t) / d);

/** 从 t0 到 t1 一个字一个字打出 s，这一刻打到了哪里 */
export const typed = (s, abs, t0, t1) => {
  const ch = Array.from(s);
  return ch.slice(0, Math.round(clamp((abs - t0) / (t1 - t0)) * ch.length)).join("");
};

/** 从 t0 到 t1 一个字一个字删掉 s，这一刻还剩下什么 */
export const deleted = (s, abs, t0, t1) => {
  const ch = Array.from(s);
  return ch.slice(0, Math.round((1 - clamp((abs - t0) / (t1 - t0))) * ch.length)).join("");
};

/**
 * 从 t0 到 t1 改一段草稿，这一刻改成了什么样。steps 一步一步来，写法见 CONFESSION_EDITS：
 * 每一步先删到和目标一样的地方（比打字快一倍），再打出剩下的。
 */
export function editing(abs, t0, t1, start, steps) {
  let cur = start;
  for (const st of steps) {
    const a0 = t0 + (t1 - t0) * st.u0,
      a1 = t0 + (t1 - t0) * st.u1;
    if (abs < a0) return cur;
    if (abs >= a1) {
      cur = st.to;
      continue;
    }
    const a = Array.from(cur),
      b = Array.from(st.to);
    let p = 0;
    while (p < a.length && p < b.length && a[p] === b[p]) p++;
    const del = (a.length - p) * 0.5,
      add = b.length - p;
    const u = ((abs - a0) / (a1 - a0)) * (del + add || 1);
    if (u < del) return a.slice(0, a.length - Math.floor(u / 0.5)).join("");
    return b.slice(0, p + Math.floor(u - del)).join("");
  }
  return cur;
}

// ---------------------------------------------------------------- 拇指，坐标是屏幕上的
/** 右手拇指歇着的地方。touch 是按下去多少，0.6 以上才看得见圆点 */
export const REST_R = { x: 395, y: 1000, touch: 0.15 };

/** 左手拇指歇着的地方 */
export const REST_L = { x: 205, y: 1060, touch: 0.15 };

/**
 * 从 t0 到 t1 两个拇指轮着敲键盘，返回 { right, left }，给 drawPhone 的 thumbs 用。
 * 每个拇指 0.24 秒敲一下，抬起来滑向自己这半边的下一个键。seed 不一样，敲的键就不一样。
 */
export function typingThumbs(abs, t0, t1, seed = 1) {
  if (abs < t0 || abs > t1) return { right: REST_R, left: REST_L };
  const period = 0.24;
  const keyR = (n) => [305 + hash(seed + n * 3.1) * 185, 940 + hash(seed + n * 5.7) * 200];
  const keyL = (n) => [
    110 + hash(seed + 40 + n * 2.3) * 185,
    940 + hash(seed + 40 + n * 4.9) * 200,
  ];
  const thumb = (key, rest, offset) => {
    const u = (abs - t0) / period - offset;
    if (u < 0) {
      // 从歇着的地方移向第一个键
      const k = smooth(clamp(1 + u / offset));
      const p = key(0);
      return {
        x: rest.x + (p[0] - rest.x) * k,
        y: rest.y + (p[1] - rest.y) * k,
        touch: 0.15 + 0.5 * k,
      };
    }
    const n = Math.floor(u),
      g = u - n;
    const a = key(n);
    if (g < 0.28) return { x: a[0], y: a[1], touch: 1 };
    const b = key(n + 1);
    const m = smooth((g - 0.28) / 0.6);
    return {
      x: a[0] + (b[0] - a[0]) * m,
      y: a[1] + (b[1] - a[1]) * m,
      touch: 0.1 + 0.9 * clamp((g - 0.86) / 0.14),
    };
  };
  return { right: thumb(keyR, REST_R, 0.35), left: thumb(keyL, REST_L, 0.85) };
}
