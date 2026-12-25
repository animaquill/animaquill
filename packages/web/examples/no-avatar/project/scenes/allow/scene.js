// 现在，还是那个开关：她把「不让他（她）看」关掉了，屋子里慢慢暖回来。
import { permissionPage, TOGGLE_AT } from "../../code/chat-app.js";
import { easeInOut, smearV } from "../../code/draw.js";
import {
  COLD_HALO,
  darkRound,
  drawPhone,
  halo,
  lerpRgb,
  permPlacement,
  tap,
  WARM_HALO,
  whip,
} from "../../code/lens.js";
import { phase } from "../../code/math.js";
import { phoneBox } from "../../code/phone.js";
import { actor, carried, stage } from "../../code/stage.js";
import { SWITCH_OFF_TIME } from "../../code/story.js";
import { EV } from "../../code/timing.js";
import { roomBokeh } from "../../code/world.js";

const phone = actor("phone", "她的手机");

/** 左上角返回的箭头，她关掉开关以后点它，回到和爸爸的聊天 */
const BACK_AT = [40, 120];

/** 镜头从她的脸上甩下来：离开用多少秒，落到手机上用多少秒 */
const WHIP_OUT = 0.16,
  WHIP_IN = 0.24;

/** 镜头慢慢凑近那个开关，周围暗下去；关掉的一刻，暖光回来，镜头松开一点 */
function switchOff(c, abs) {
  const place = permPlacement(abs);
  const warm = easeInOut(phase(abs, EV.toggle + 0.02, EV.toggle + 0.4));
  const near = easeInOut(phase(abs, EV.allow + 0.12, EV.toggle - 0.02));
  roomBokeh(c, abs, { dark: 0.8 - 0.35 * warm, bright: 0.7 * warm });
  const box = phoneBox(place);
  phone(c, ...box, (k) => {
    halo(k, place, 1 + 0.2 * warm, lerpRgb(COLD_HALO, WARM_HALO, warm));
    const hidden = 1 - phase(abs, EV.toggle - 0.03, EV.toggle + 0.15);
    drawPhone(k, abs, place, (p) => permissionPage(p, hidden, { time: SWITCH_OFF_TIME }), {
      touches: [tap(abs, EV.toggle, ...TOGGLE_AT), tap(abs, EV.reply - 0.04, ...BACK_AT)],
    });
  });
  const middle = carried(c, phone, box[0], [place.cx, place.cy - 120]);
  darkRound(c, 0.45 * near * (1 - warm), ...middle);
}

stage(EV.allow, (ctx, abs) => {
  if (abs >= EV.allow + WHIP_IN) {
    switchOff(ctx, abs);
    return;
  }
  const [dy, long] = whip(abs, EV.allow, -900, WHIP_OUT, WHIP_IN);
  const falling = (c) => {
    c.translate(0, dy);
    switchOff(c, abs);
  };
  smearV(ctx, falling, long, "whip down");
});
