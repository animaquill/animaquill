// 她打开和爸爸的聊天，上面全是他发来的话。她回：爸，这么晚还不睡？
import { chatPage, permissionPage, SEND_AT } from "../../code/chat-app.js";
import { easeInOut, easeOut } from "../../code/draw.js";
import { chatPlacement, drawPhone, halo, tap, WARM_HALO } from "../../code/lens.js";
import { phase } from "../../code/math.js";
import { phoneBox, SH, SW } from "../../code/phone.js";
import { outOfScreen } from "../../code/screen-parts.js";
import { actor, stage } from "../../code/stage.js";
import { REPLY, REPLY_TIME, SHE_CALLS_DAD, SWITCH_OFF_TIME } from "../../code/story.js";
import { EV } from "../../code/timing.js";
import { roomBokeh } from "../../code/world.js";

const phone = actor("phone", "她的手机");
const bubble = actor("bubble", "她发出去的气泡");

/** 从开关那一页退回聊天，用多少秒 */
const BACK = 0.2;

/** 她打字：过了多少秒开始，打完用多少秒 */
const TYPE_AFTER = 0.22,
  TYPE_FOR = 0.45;

/** 这一刻的聊天：爸爸以前发的话，她正在打的字，发出去以后的气泡。putBubble 把气泡放到拖开以后的地方 */
function chatNow(p, abs, putBubble) {
  const sent = abs >= EV.sendReply;
  const letters = Array.from(REPLY);
  const start = EV.reply + TYPE_AFTER;
  const typed = Math.round(letters.length * phase(abs, start, start + TYPE_FOR));
  const fromDad = aq.param("fromDad").split("\n");
  const pop = phase(abs, EV.sendReply, EV.sendReply + 0.15);
  chatPage(p, {
    time: REPLY_TIME,
    title: SHE_CALLS_DAD,
    items: [
      ...fromDad.map((text) => ({ text, rose: true })),
      ...(sent ? [{ mine: true, text: REPLY, pop, put: putBubble }] : []),
    ],
    draft: sent ? "" : letters.slice(0, typed).join(""),
    caret: !sent,
    press: sent ? 0 : phase(abs, EV.sendReply - 0.08, EV.sendReply),
  });
}

/** 她看着爸爸没人回的话，屋子暗了一点；打好字发出去，镜头凑近新的气泡，屋子又亮又暖 */
stage(EV.reply, (ctx, abs) => {
  const place = chatPlacement(abs);
  const glad = easeOut(phase(abs, EV.sendReply, EV.sendReply + 0.3));
  const guilt =
    easeInOut(phase(abs, EV.reply, EV.reply + 0.3)) *
    (1 - phase(abs, EV.sendReply, EV.sendReply + 0.25));
  roomBokeh(ctx, abs, {
    dark: 0.45 + 0.15 * guilt - 0.2 * glad,
    bright: 0.7 - 0.4 * guilt + 0.3 * glad,
  });
  const back = easeOut(phase(abs, EV.reply, EV.reply + BACK));
  const loose = outOfScreen();
  const screen = (p) => {
    // 开关那一页往右退走，聊天从左边露出来
    p.save();
    p.translate(-0.3 * SW * (1 - back), 0);
    chatNow(p, abs, loose.hold(bubble));
    p.fillStyle = `rgba(0,0,0,${(0.4 * (1 - back)).toFixed(3)})`;
    p.fillRect(0, 0, SW, SH);
    p.restore();
    if (back >= 1) return;
    p.save();
    p.translate(SW * back, 0);
    permissionPage(p, 0, { time: SWITCH_OFF_TIME });
    p.restore();
  };
  phone(ctx, ...phoneBox(place), (c) => {
    halo(c, place, 1.2 + 0.25 * glad, WARM_HALO.join(","));
    drawPhone(c, abs, place, screen, { touches: [tap(abs, EV.sendReply, ...SEND_AT)] });
    loose.draw(c);
  });
});
