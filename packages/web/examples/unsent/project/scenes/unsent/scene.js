// 她的手机上是打好的一大段话。拇指按在「发送」上，一直没有松开，最后她把聊天划走了。
import { bloom } from "../../code/draw.js";
import { shotHesitate } from "../../code/hesitate.js";
import { actor, stage } from "../../code/stage.js";
import { EV } from "../../code/timing.js";

const phone = actor("phone", "她的手机");
const tears = actor("tears", "屏幕上的眼泪");
const send = actor("send", "按着发送的手指");

stage(EV.hesitate, (ctx, abs) => {
  shotHesitate(ctx, abs, { phone, tears, send });
  bloom(ctx, 0.22, 24);
});
