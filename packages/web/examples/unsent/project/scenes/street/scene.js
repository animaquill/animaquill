// 同一条街，天亮了。两扇窗里，两个人都对着手机笑，爱心从窗口飘出来，最后画面慢慢黑下去。
import { bloom, flash, glow, H, W } from "../../code/draw.js";
import { herRoomNight, herUnderDuvet } from "../../code/her-room.js";
import { HIS_SIT, hisDuvet, hisInBed, hisPhoneBack, hisRoom } from "../../code/his-room.js";
import { crossedLegs, holdPhone } from "../../code/in-bed.js";
import { phase, smooth } from "../../code/math.js";
import { heart } from "../../code/props.js";
import { actor, carried, cutAt, person, stage } from "../../code/stage.js";
import { HER_WIN, HIS_WIN, insideWindow, middleOf, nightStreet } from "../../code/street.js";
import { END, EV } from "../../code/timing.js";

const hisWindow = actor("hisWindow", "他的窗");
const herWindow = actor("herWindow", "她的窗");
const he = person("he", "他", { within: insideWindow(HIS_WIN) });
const she = person("she", "她", { who: "girl", within: insideWindow(HER_WIN) });
const sun = actor("sun", "太阳");
const hearts = actor("hearts", "飘着的心", {}, { sparse: true });

/** 她的房间，早上：灯关了，阳光从窗外照进来 */
function herRoomMorning(c, abs) {
  herRoomNight(c, abs, { lamp: 0, lights: 0.4 });
  herUnderDuvet(
    c,
    { eyes: "happy", mouth: "grin", blush: 1, look: [0, 0.8], tilt: -0.08, phoneY: 236 },
    { lamp: 0, phone: 0.5, dark: 0, things: { she } },
  );
  c.save();
  c.globalCompositeOperation = "soft-light";
  c.fillStyle = "rgba(255,230,190,0.85)";
  c.fillRect(-60, -60, W + 120, H + 120);
  c.globalCompositeOperation = "lighter";
  glow(c, 830, 470, 700, "rgba(255,214,160,0.3)");
  c.restore();
}

/** 他的房间，早上。把他挪开，被子留在床上 */
function hisRoomMorning(c, abs) {
  hisRoom(c, abs, { lamp: 0, dawn: 1 });
  if (he.moved()) hisDuvet(c, 0, 1);
  he(
    c,
    [HIS_SIT.x, HIS_SIT.y],
    HIS_SIT.s,
    (k) =>
      hisInBed(
        k,
        {
          ...he.mood({ eyes: "happy", mouth: "grin" }),
          blush: 0.8,
          look: [0, 0.9],
          ...holdPhone(k, null, HIS_SIT.s, hisPhoneBack),
          ...(he.moved() ? { holding: crossedLegs("he") } : {}),
        },
        { lamp: 0, phone: 0.4, dawn: 1 },
      ),
    340,
  );
  if (!he.moved()) hisDuvet(c, 0, 1);
}

/** 八颗爱心轮流从两扇窗（中心在 from 里）飘出来，飘到街的上空碰头 */
function floatingHearts(c, abs, from, zoom) {
  const [a, b] = from;
  const meet = [(a[0] + b[0]) / 2, Math.min(a[1], b[1]) - 260 * zoom * 0.5];
  for (let i = 0; i < 8; i++) {
    const [x0, y0] = from[i % 2];
    const t = ((abs - EV.outside) * 0.55 + i * 0.13) % 1;
    const x = x0 + (meet[0] - x0) * t + Math.sin(i * 2.3 + abs * 3) * 14,
      y = y0 + (meet[1] - y0) * t - Math.sin(Math.PI * t) * 80;
    c.save();
    c.globalAlpha *= Math.sin(Math.PI * t) * smooth(phase(abs, EV.outside, EV.outside + 0.3));
    heart(c, x, y, (12 + (i % 3) * 5) * Math.max(1, zoom * 0.6), "#ff7fa8", 4030 + i);
    c.restore();
  }
}

stage(EV.outside, (ctx, abs) => {
  // 镜头一直慢慢往后退，退到最后一帧
  const end = cutAt(END);
  const back = smooth(phase(abs, EV.outside, end));
  const zoom = 1.5 - 0.4 * back;
  const cam = [471, 1060 - 40 * back];
  nightStreet(ctx, abs, cam, zoom, {
    day: 1,
    hisLit: false,
    herLit: false,
    hisRoom: (c) => hisRoomMorning(c, abs),
    herRoom: (c) => herRoomMorning(c, abs),
    hisWindow,
    herWindow,
    sun,
  });
  glow(ctx, 540, 700, 1100, "rgba(255,220,170,0.18)");
  // 窗户挪到哪里，心就从哪里飘出来
  const windowAt = ([x, y]) => [540 + (x - cam[0]) * zoom, 960 + (y - cam[1]) * zoom];
  const his = windowAt(middleOf(HIS_WIN)),
    hers = windowAt(middleOf(HER_WIN));
  const from = [carried(ctx, hisWindow, his, his), carried(ctx, herWindow, hers, hers)];
  const middle = [(his[0] + hers[0]) / 2, his[1] - 60 * zoom];
  hearts(ctx, middle, [620 * zoom, 420 * zoom], (c) => floatingHearts(c, abs, from, zoom));
  flash(ctx, phase(abs, end - 0.6, end), "#000");
  bloom(ctx, 0.2, 24);
});
