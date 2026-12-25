// 人名、那两个号的名字、评论和台词。几个镜头、两部手机上都会出现，所以放在一起，改一处就都改了。
import { EV } from "./timing.js";

/** 她的名字，在短视频软件和爸爸的手机上都叫这个 */
export const HER_NAME = "小满";

/** 她主页上的签名 */
export const HER_BIO = "今天也要开心呀";

/** 爸爸心里怎么叫她 */
export const DAD_CALLS_HER = "囡囡";

/** 她怎么叫爸爸 */
export const SHE_CALLS_DAD = "爸爸";

/** 三年里一直给她评论的那个号：灰色头像，从来没改过的随机名字。两个号的名字都是他岗亭桌上的东西。 */
export const FIRST_ACCOUNT = "沉默的保温杯";

/** 那个号主页上的账号 */
export const FIRST_ACCOUNT_ID = "8274615";

/** 那个号主页上的签名 */
export const FIRST_ACCOUNT_BIO = "这个人很懒，什么都没留下";

/** 她拉黑以后，他换的新号 */
export const SECOND_ACCOUNT = "孤独的收音机";

// 手机上的时间，按先后：改的时候一个比一个晚。三年前那个晚上是几点，在「三年前」片段的参数里
/** 她看评论、拉黑他 */
export const HER_TIME = "02:47";

/** 新号的评论来了，两部手机上都是：她的亮了，同一刻他正看着他的 */
export const LATER_TIME = "02:49";

/** 他写完「我想你了」，屏幕上过了一分钟 */
export const WRITTEN_TIME = "02:50";

/** 他点亮屏幕、解锁、去看她的朋友圈 */
export const LOCK_TIME = "02:51";

/** 她蒙在被子里，又收到一条「多穿点」 */
export const MESSAGE_TIME = "02:52";

/** 她把「不让他看」关掉 */
export const SWITCH_OFF_TIME = "02:53";

/** 她给爸爸发消息，他收到，两部手机上都是 */
export const REPLY_TIME = "02:54";

/** 故事是哪一天：他的锁屏、主屏幕上的日历、岗亭墙上的日历都照这个写 */
export const TODAY = { month: 1, day: 14, weekday: "二" };

/** 锁屏上的那行日期 */
export const DATE_LINE = `${TODAY.month}月${TODAY.day}日 星期${TODAY.weekday}`;

/** 下不下雪：改成 false，每个镜头里都不下了，地上和屋顶的积雪还在。她那条动态说的也是雪，要一起改 */
export const SNOWING = true;

/** 她今晚发的那条动态：窗外的雪 */
export const SNOW_POST = { caption: "下雪了", ago: "刚刚" };

/**
 * 今晚那条动态下面，那个号的三句评论：前两句在动态下面，第三句是她翻消息时弹下来的。
 * at 是哪一刻来的，镜头对着这三个时刻，所以三行都要留着：不要哪一句，就把它的字删空。
 */
export const NEW_COMMENTS = [
  { text: "这么晚还不睡？", at: EV.buzz },
  { text: "窗户关好", at: EV.second },
  { text: "还在看手机？", at: EV.third },
];

/**
 * 三年里他的每一条评论，新的在上面，她从上往下划。一条一行：
 *   text 说了什么；date 哪一天；photo 评论的是哪张照片，写 photos.js 里 PHOTOS 的名字：snow 窗外的雪、couple 和男朋友的
 *   合照、grad 毕业照、night 跨年夜、party 和室友的自拍；fresh 是还没读，前面有个红点；stop 是划到这一条停下，用黄框框住。
 * 加一条，照着写一行；删一条，删掉那一行。几条都行，哪条都没写 stop，就停在最后一条。
 */
export const HISTORY = [
  { text: NEW_COMMENTS[1].text, date: "刚刚", photo: "snow", fresh: true }, // 今晚的两句，跟着上面改
  { text: NEW_COMMENTS[0].text, date: "刚刚", photo: "snow", fresh: true },
  { text: "又熬夜", date: "2026-01-09", photo: "snow" },
  { text: "和谁出去了", date: "2025-08-02", photo: "couple" },
  { text: "瘦了", date: "2025-06-30", photo: "grad" },
  { text: "别哭", date: "2025-03-11", photo: "snow" },
  { text: "到家了吗", date: "2024-12-31", photo: "night" },
  { text: "那个男生是谁", date: "2024-12-25", photo: "couple" },
  { text: "几点了还不睡", date: "2024-10-03", photo: "night" },
  { text: "裙子太短", date: "2024-06-17", photo: "party" },
  { text: "头发剪了", date: "2024-03-02", photo: "grad" },
  { text: "一个人？", date: "2024-01-01", photo: "night" },
  { text: "换手机号了", date: "2023-11-20", photo: "party" },
  { text: "又熬夜", date: "2023-09-14", photo: "snow" },
  { text: "到学校了吗", date: "2023-09-01", photo: "party" },
  { text: "瘦了", date: "2023-06-18", photo: "grad", stop: true },
  { text: "又不吃早饭", date: "2023-06-09", photo: "grad" },
  { text: "谁送你回来的", date: "2023-06-01", photo: "party" },
  { text: "又换头像了", date: "2023-05-31", photo: "grad" },
];

/** 她前几天发的动态：和男朋友的合照。sound 是配的音乐。 */
export const WEEKEND_POST = { caption: "周末～", ago: "3小时前", sound: "今晚的雪 · 原声" };

/** 他换了新号，在合照下面说的话。「手机又亮了」和「穿过雪夜」两个场景里是同一句。 */
export const NEW_MESSAGE = "那个男生配不上你";

/** 爸爸对她说得最多的一句：三年前写在她的朋友圈底下，今晚又用新号写了一遍 */
export const WEAR_MORE = "多穿点";

/** 他在手写键盘上写给她、没有发出去的话 */
export const MISS_YOU = "我想你了";

/** 最后她给爸爸发的话 */
export const REPLY = "爸，这么晚还不睡？";
