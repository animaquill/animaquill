// 他打了一大段问她是不是不开心，又全部删掉，换成一句：以后不打扰你了。
import { chatScreen } from "../../code/chat.js";
import { bloom, easeOut } from "../../code/draw.js";
import { hisBokeh } from "../../code/his-room.js";
import { aim, aimLerp, drawPhone, kick, phoneBox, vignette } from "../../code/lens.js";
import { phase, smooth } from "../../code/math.js";
import { SH } from "../../code/phone.js";
import { actor, stage } from "../../code/stage.js";
import {
  deleted,
  GIVE_UP,
  HER_NAME,
  hisNightChat,
  inWin,
  typed,
  typingThumbs,
} from "../../code/story.js";
import { BAR, EV } from "../../code/timing.js";

const phone = actor("phone", "他的手机");

/** 键盘开着时，输入框最后一行字在屏幕的这么高；字多了，输入框从这里往上长 */
const LAST_LINE_Y = SH - 420 - 70;

/** 他打了又删的一大段，开头先叫她的名字。参数删空了，他就什么都不打 */
function longDraft() {
  const words = aq.param("draft");
  return words && `${HER_NAME}，${words}`;
}

/** 他的手机摆在 p，屏幕上是今晚的聊天，draft 是输入框里打到一半的字 */
function hisPhone(c, abs, p, draft, more) {
  const view = hisNightChat(abs, { draft, caret: true, keyboard: true });
  phone(c, ...phoneBox(p), (k) => drawPhone(k, abs, p, (s) => chatScreen(s, abs, view), more));
}

/** 他小心地打出一大段。镜头很快停稳，再跟着打出来的字慢慢凑近 */
function typesItAll(c, abs) {
  const [from, to] = EV.type1;
  const settle = easeOut(phase(abs, BAR(6), BAR(6) + 0.22));
  const lean = smooth(phase(abs, BAR(6) + 0.18, to));
  const p = aimLerp(
    aimLerp(
      aim(300, LAST_LINE_Y - 260, 540, 860, 0.98, 0.04),
      aim(300, LAST_LINE_Y - 200, 540, 900, 1.1, 0.015),
      settle,
    ),
    aim(270, LAST_LINE_Y - 60, 540, 930, 1.3, 0),
    lean,
  );
  const thumbs = typingThumbs(abs, from, to, 11);
  hisBokeh(c, abs, { dark: 0.2 + 0.1 * lean, shift: [0, (p.cy - 900) * 0.1] });
  hisPhone(c, abs, p, typed(longDraft(), abs, from, to), {
    thumbs: [thumbs.right, thumbs.left],
  });
  vignette(c, 0.35 + 0.1 * lean, 540, 900, 420, 1200);
}

/** 输入框里还剩什么：一大段删光，打出最后一句；这个镜头再长，那一句发出去了，输入框就空了 */
function draftLeft(abs) {
  if (abs < EV.type2[0]) return deleted(longDraft(), abs, ...EV.del1);
  return abs < EV.send1 ? typed(GIVE_UP, abs, ...EV.type2) : "";
}

/** 凑到输入框跟前：他按住退格，一大段全没了，画面跟着一顿一顿；空了一会儿，慢慢打出最后一句 */
function deletesItAll(c, abs) {
  const jolt = kick(abs, EV.del1[0], 0.12);
  // 退格键一秒按下去十次
  const press = inWin(abs, EV.del1) && ((abs - EV.del1[0]) * 10) % 1 < 0.5 ? 1 : 0;
  const push = smooth(phase(abs, EV.type2[0], EV.type2[1] + 0.2));
  const p = aimLerp(
    aim(250, 790, 540, 840, 2.15, -0.035),
    aim(240, 800, 540, 860, 2.4, -0.015),
    push,
  );
  const jolted = { ...p, s: p.s * (1 + 0.015 * jolt), cy: p.cy + 5 * press + 10 * jolt };
  hisBokeh(c, abs, { dark: 0.35, shift: [0, 0] });
  hisPhone(c, abs, jolted, draftLeft(abs));
  vignette(c, 0.45 + 0.1 * push, 540, 860, 360, 1150);
}

stage(BAR(6), (ctx, abs) => {
  if (abs < EV.del1[0]) typesItAll(ctx, abs);
  else deletesItAll(ctx, abs);
  bloom(ctx, 0.22, 24);
});
