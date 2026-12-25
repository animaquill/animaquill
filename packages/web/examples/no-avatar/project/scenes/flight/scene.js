// 镜头从她的手机退出她的窗户，楼化成地图，一路飞过雪夜，冲进另一座城的岗亭，他的手机迎面撞过来。
import {
  camera,
  easeInOut,
  easeOut,
  filtered,
  flash,
  glow,
  litFigure,
  zoomBlur,
} from "../../code/draw.js";
import { BOOTH_AT, journey } from "../../code/flight.js";
import { closeOnHisPhone } from "../../code/his-phone.js";
import { phase } from "../../code/math.js";
import { newMessage } from "../../code/new-account.js";
import { actor, person, stage } from "../../code/stage.js";
import { EV } from "../../code/timing.js";
import { herInBed, herRoomSnow, herUnderDuvet, inBed, SIT, wholeBody } from "../../code/world.js";

const she = person("she", "她", { who: "girl" });
const phone = actor("phone", "他的手机");
const photoHer = person("photoHer", "她和男朋友合照里的她", { who: "girl" });
const photoHim = person("photoHim", "她和男朋友合照里的他");

/** 她捧在身前的手机在她房间的这里，光从这里照上来 */
const PHONE_LIGHT = [432, 886];

/** 她的窗户里：先是手机上那句话，很快淡成关了灯的房间 */
function throughWindow(c, abs) {
  const message = 1 - easeInOut(phase(abs, EV.pullOut + 0.06, EV.pullOut + 0.3));
  if (message < 1) darkRoom(c, abs);
  if (message <= 0) return;
  // 她的手机一闪就淡掉了，上面的东西不能单独拖，手柄才不会盖住房间
  filtered(c, "none", (k) => newMessage(k, abs, EV.newAccount), "her message", message);
}

/** 关了灯的房间：她坐在床上愣住了，手机的光照着她的脸 */
function darkRoom(c, abs) {
  c.save();
  camera(c, 540, 700, 1.29, 0, 0, 160);
  herRoomSnow(c, abs, { lamp: 0 });
  const body = wholeBody(c, she);
  herUnderDuvet(c, she, (k) => sheInDark(k, body), 1);
  inBed(c, she, (k) => glow(k, ...PHONE_LIGHT, 260, "rgba(150,180,255,0.35)"));
  c.restore();
}

/** 她，和照在她身上的手机光、窗外的月光。body 是 wholeBody 给的：画半身还是全身 */
function sheInDark(c, body) {
  const pose = she.mood({
    eyes: "wide",
    mouth: "o",
    brows: "worried",
    look: [0, 0.5],
    headY: 6,
    ...body,
  });
  litFigure(c, (k) => herInBed(k, SIT.x, SIT.y, SIT.s, pose), {
    shade: 0.55,
    shadeCol: "rgb(12,14,40)",
    lights: [
      { x: PHONE_LIGHT[0], y: PHONE_LIGHT[1] - 40, r: 420, rgb: "165,195,255", a: 0.5 },
      { x: 880, y: 420, r: 760, rgb: "120,150,240", a: 0.18 },
    ],
    rim: { ux: 0.7, uy: -0.7, rgb: "170,195,255", a: 0.42 },
  });
}

/** 冲进岗亭的灯光：他的手机从那个亮点里迎面放大，猛地停住 */
function crashIn(c, abs) {
  const e = easeOut(phase(abs, EV.crash, EV.arrive));
  const zoom = Math.pow(3.2, 1 - e);
  zoomBlur(
    c,
    (k) => {
      k.save();
      k.translate(BOOTH_AT[0] + (540 - BOOTH_AT[0]) * e, BOOTH_AT[1] + (860 - BOOTH_AT[1]) * e);
      k.scale(zoom, zoom);
      k.translate(-540, -860);
      closeOnHisPhone(k, abs, { phone, her: photoHer, him: photoHim });
      k.restore();
    },
    540,
    860,
    0.3 * (1 - e),
    "crash in",
  );
  flash(c, 0.7 * (1 - e) * (1 - e), "#fff3dd");
}

stage(EV.pullOut, (ctx, abs) => {
  if (abs < EV.crash) journey(ctx, abs, (c) => throughWindow(c, abs));
  else crashIn(ctx, abs);
});
