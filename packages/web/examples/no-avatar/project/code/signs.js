// 岗亭里外写着的字。好几个镜头都拍得到，改这里，每个镜头一起变。
import { DAD_CALLS_HER, SHE_CALLS_DAD, TODAY } from "./story.js";

/** 墙上的日历用汉字写月份 */
const MONTHS = ["一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "十一", "十二"];

export const SIGNS = {
  factory: "红星机械厂", // 大门上的厂名
  luck: "出入平安", // 门柱上的灯箱
  booth: "门卫室", // 岗亭的牌子
  month: `${MONTHS[TODAY.month - 1]}月`, // 墙上的日历。哪一天写在 story.js 的 TODAY
  day: String(TODAY.day),
  dad: SHE_CALLS_DAD, // 女儿小时候画的那张画上写的
  birthday: `${DAD_CALLS_HER}生日 6月18日`, // 桌上的便签，两行
  call: "别忘了打电话",
  log: "值班记录", // 值班本的标题
  patrol: "巡 查 记 录", // 值班本里的两栏
  shift: "夜 班",
};

/** 值班本上写的，一行一条。最后一条今晚才写了一半。 */
export const LOG = ["22:00 巡逻一次", "23:30 正常", "00:40 正常", "01:50 下雪", "02:40"];
