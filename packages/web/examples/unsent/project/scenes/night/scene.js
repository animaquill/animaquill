// 她的灯也灭了。月亮落下，太阳升起来，镜头飞进他的窗户，他已经坐起来，拿着那部关了一夜的手机。
import { bloom } from "../../code/draw.js";
import { herRoomNight, herUnderDuvet } from "../../code/her-room.js";
import { HIS_SIT, hisDuvet, hisInBed, hisPhoneBack, hisRoom } from "../../code/his-room.js";
import { crossedLegs, holdPhone } from "../../code/in-bed.js";
import { clamp, phase, smooth } from "../../code/math.js";
import { actor, person, stage } from "../../code/stage.js";
import { FILLS, HER_WIN, HIS_WIN, insideWindow, middleOf, nightStreet } from "../../code/street.js";
import { EV } from "../../code/timing.js";

const hisWindow = actor("hisWindow", "他的窗");
const herWindow = actor("herWindow", "她的窗");
const he = person("he", "他", { within: insideWindow(HIS_WIN) });
const she = person("she", "她", { who: "girl", within: insideWindow(HER_WIN) });
const sun = actor("sun", "太阳");
const moon = actor("moon", "月亮");

/** 开头镜头对着街上的这里，两扇窗都看得见 */
const BOTH_WINDOWS = [470, 1040];

/** 天亮用到这一刻为止 */
const DAYLIGHT = 45.75;

/** 从这一刻起，他坐起来了 */
const HE_IS_UP = 45.9;

/** 她的房间：灯亮着时她还在等，灯灭了，她捧着手机坐着睡着了。lamp 是 1 或 0 */
function herRoomAsleep(c, abs, lamp) {
  herRoomNight(c, abs, { lamp, lights: lamp ? 0.8 : 0.3 });
  herUnderDuvet(
    c,
    {
      eyes: lamp ? "sad" : "shut",
      tilt: lamp ? 0.05 : 0.28,
      look: [0, 0.8],
      phoneY: 270,
      handL: [-50, 330],
      handR: [50, 330],
    },
    { lamp, phone: lamp ? 1 : 0, things: { she } },
  );
}

/** 他的房间，天越来越亮。up 是他坐起来了没有；把他挪开，被子留在床上 */
function hisRoomDawn(c, abs, day, up) {
  hisRoom(c, abs, { lamp: 0, dawn: day });
  const duvet = () => hisDuvet(c, 1 - day, day);
  if (!up || he.moved()) duvet();
  if (!up) return;
  he(
    c,
    [HIS_SIT.x, HIS_SIT.y],
    HIS_SIT.s,
    (k) =>
      hisInBed(
        k,
        {
          ...he.mood({ eyes: "tired", mouth: "flat" }),
          look: [0, 0.9],
          ...holdPhone(k, null, HIS_SIT.s, hisPhoneBack),
          ...(he.moved() ? { holding: crossedLegs("he") } : {}),
        },
        { lamp: 0, phone: 0, dawn: day },
      ),
    340,
  );
  if (!he.moved()) duvet();
}

stage(EV.nightFalls, (ctx, abs) => {
  const day = smooth(phase(abs, EV.herLightOff + 0.05, DAYLIGHT));
  const herLit = abs < EV.herLightOff;
  // 先慢慢推近，再越来越快地冲进他的窗户
  const into = phase(abs, EV.intoHis[0], EV.intoHis[1]);
  const aside = smooth(clamp(into / 0.6));
  const near = 1.3 + 0.08 * phase(abs, EV.nightFalls, EV.intoHis[0]);
  const zoom = Math.exp(Math.log(near) + (Math.log(FILLS) - Math.log(near)) * Math.pow(into, 2.2));
  const his = middleOf(HIS_WIN);
  const cam = BOTH_WINDOWS.map((from, i) => from + (his[i] - from) * aside);
  nightStreet(ctx, abs, cam, zoom, {
    day,
    hisLit: false,
    herLit,
    hisRoom: (c) => hisRoomDawn(c, abs, day, abs > HE_IS_UP),
    herRoom: (c) => herRoomAsleep(c, abs, herLit ? 1 : 0),
    hisWindow,
    herWindow,
    sun,
    moon,
  });
  bloom(ctx, 0.2, 24);
});
