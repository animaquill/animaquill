// 他往上翻聊天记录，一直翻到七月，那时候她话很多。他点开她的头像，看她的朋友圈。
import { classmate } from "../../code/classmate.js";
import { bloom } from "../../code/draw.js";
import { shotHistory } from "../../code/history.js";
import { actor, person, stage } from "../../code/stage.js";
import { BAR } from "../../code/timing.js";

const phone = actor("phone", "他的手机");

/** 她发的照片里的三个人：她在中间，小美在左边，小琪在右边 */
const she = person("she", "她", { who: "girl" });
const mei = classmate("mei", "小美");
const qi = classmate("qi", "小琪");

stage(BAR(2), (ctx, abs) => {
  shotHistory(ctx, abs, { phone, she, mei, qi });
  bloom(ctx, 0.22, 24);
});
