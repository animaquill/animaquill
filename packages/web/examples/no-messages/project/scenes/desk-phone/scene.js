// 镜头往下甩成俯拍的书桌，手机亮了：23:58，0 条新消息。下拉刷新，还是 0。跳到 23:59，屏幕黑下去，映出他的脸。
import { deskPhone } from "../../code/desk-phone.js";
import { bloom } from "../../code/draw.js";
import { actor, person, stage } from "../../code/stage.js";
import { EV } from "../../code/timing.js";

/** 桌上能挪的东西；he 是黑屏里映出来的他。挪了蛋糕，桌上的光和影子跟着它走 */
const things = {
  he: person("he", "他", { wears: "hat" }),
  phone: actor("phone", "他的手机"),
  cake: actor("cake", "纸杯蛋糕"),
  matchbox: actor("matchbox", "火柴盒"),
  match: actor("match", "烧过的火柴"),
  hats: actor("hats", "一包派对帽"),
  popper: actor("popper", "彩带筒"),
  books: actor("books", "课本"),
};

stage(EV.tilt, (ctx, abs) => {
  deskPhone(ctx, abs, things, {
    unread: aq.param("unread"),
    time: aq.param("time"),
    nextTime: aq.param("nextTime"),
    hats: aq.param("hats"),
  });
  bloom(ctx, 0.32);
});
