// 镜头从他的窗户退出来，他裹着被子睡下，灯灭了。街对面只剩一扇窗还亮着，镜头飞进去：她坐在床上哭。
import { blob, bloom, inkLine, paint, poly, vgrad } from "../../code/draw.js";
import { herRoomTears } from "../../code/her-room.js";
import { hisRoom } from "../../code/his-room.js";
import { HIM, INK } from "../../code/look.js";
import { clamp, lerp, phase, smooth } from "../../code/math.js";
import { actor, person, stage } from "../../code/stage.js";
import { LATE_NIGHT } from "../../code/story.js";
import { FILLS, HER_WIN, HIS_WIN, insideWindow, middleOf, nightStreet } from "../../code/street.js";
import { EV } from "../../code/timing.js";

const hisWindow = actor("hisWindow", "他的窗");
const herWindow = actor("herWindow", "她的窗");
const he = actor("he", "他", {}, { round: true, within: insideWindow(HIS_WIN) });
const she = person("she", "她", { who: "girl", within: insideWindow(HER_WIN) });
const bear = actor("bear", "小熊", {}, { round: true, within: insideWindow(HER_WIN) });
const lamp = actor("lamp", "台灯", {}, { within: insideWindow(HER_WIN) });

/** 他裹成一团，中心在他房间的这里 */
const CURLED_AT = [845, 993];

/** 那一团的宽和高 */
const CURLED_SIZE = [650, 400];

/** 关了灯，他和床暗下来这么多 */
const DARK = "rgba(6,10,30,0.4)";

/** 从他窗户退出来的时候，镜头停在窗户右下一点的地方 */
const ASIDE = [40, 30];

/** 停下来时的远近 */
const FAR = 2.3;

/** 枕头上露出来的一撮头发 */
const TUFT = [
  [690, 862],
  [700, 812],
  [722, 838],
  [742, 800],
  [762, 836],
  [786, 806],
  [798, 846],
  [812, 866],
];

/** 他蒙着头，被子鼓起的一团 */
const MOUND = [
  [560, 1010],
  [640, 900],
  [790, 860],
  [950, 820],
  [1080, 850],
  [1160, 920],
  [1160, 1180],
  [520, 1186],
];

/** 蒙着被子蜷成一团的他，只露出一撮头发。dark 是关了灯、他又不在床上时，自己暗下来 */
function curledUp(c, dark) {
  poly(c, TUFT, 82995, 1);
  paint(c, HIM.hair, INK, 4);
  if (dark) paint(c, DARK, null);
  blob(c, MOUND, 82996, 2);
  const cover = vgrad(c, 820, 1186, [
    [0, "#5b74a6"],
    [1, "#3b4f7c"],
  ]);
  paint(c, cover, INK, 6);
  if (dark) paint(c, DARK, null);
  const folds = [
    [
      [680, 960],
      [820, 910],
      [960, 940],
    ],
    [
      [640, 1080],
      [880, 1040],
      [1120, 1090],
    ],
  ];
  folds.forEach((fold, i) => inkLine(c, fold, 82997 + i, 4, "rgba(30,40,80,0.45)"));
}

/** 夜里他的房间，他蒙着被子睡了。lit 是他的台灯亮不亮，1 或 0 */
function hisRoomAsleep(c, abs, lit) {
  hisRoom(c, abs, { lamp: lit, lights: lit ? 0.7 : 0.2, clock: LATE_NIGHT });
  const darken = () => {
    if (lit) return;
    c.fillStyle = DARK;
    c.fillRect(480, 780, 700, 420);
  };
  const away = he.moved();
  if (away) darken();
  he(c, CURLED_AT, CURLED_SIZE, (k) => curledUp(k, away && !lit));
  if (!away) darken();
}

/** 这一刻镜头对着街上的哪一点，离得多近 */
function flight(abs) {
  const his = middleOf(HIS_WIN),
    hers = middleOf(HER_WIN);
  const rest = [his[0] + ASIDE[0], his[1] + ASIDE[1]];
  const [start, end] = EV.herWindow;
  if (abs < start) {
    // 从他的房间里退出来，停在外面，还在慢慢往后退
    const out = smooth(phase(abs, EV.leaveRoom, EV.leaveRoom + 0.55));
    const zoom =
      Math.exp(lerp(Math.log(FILLS), Math.log(FAR), out)) *
      (1 - 0.08 * phase(abs, EV.leaveRoom + 0.55, start));
    return { at: his.map((v, i) => lerp(v, rest[i], out)), zoom };
  }
  // 先退远一点，横着飞过街，再越来越快地冲进她的窗户
  const w = phase(abs, start, end);
  const across = smooth(clamp(w / 0.55));
  const near = FAR * 0.92;
  const into = -1.4 * w * w * w + 2.4 * w * w;
  const pullBack = 0.42 * Math.sin(Math.PI * clamp(w / 0.6)) ** 2;
  const zoom = Math.exp(Math.log(near) + Math.log(FILLS / near) * into - pullBack);
  return { at: rest.map((v, i) => lerp(v, hers[i], across)), zoom };
}

stage(EV.leaveRoom, (ctx, abs) => {
  const { at, zoom } = flight(abs);
  const hisLit = abs < EV.hisLightOff;
  nightStreet(ctx, abs, at, zoom, {
    day: 0,
    hisLit,
    herLit: true,
    hisRoom: (c) => hisRoomAsleep(c, abs, hisLit ? 1 : 0),
    herRoom: (c) => herRoomTears(c, abs, 0, { she, bear, lamp }),
    hisWindow,
    herWindow,
  });
  bloom(ctx, 0.22, 24);
});
