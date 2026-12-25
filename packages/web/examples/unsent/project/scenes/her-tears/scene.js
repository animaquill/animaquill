// 那是她的房间。她也抱着手机在哭。镜头从窗口进来，慢慢凑近她的脸。
import { bloom, fillBg } from "../../code/draw.js";
import { herRoomTears } from "../../code/her-room.js";
import { vignette } from "../../code/lens.js";
import { lerp, phase, smooth } from "../../code/math.js";
import { actor, person, stage } from "../../code/stage.js";
import { HER_VIEW } from "../../code/street.js";
import { EV } from "../../code/timing.js";

const she = person("she", "她", { who: "girl" });
const phone = actor("phone", "她的手机");
const bear = actor("bear", "小熊", {}, { round: true });
const lamp = actor("lamp", "台灯");

/** 镜头最后停在她脸上的这一点 */
const FACE = [470, 690];

/** 最后停下来时放大几倍 */
const CLOSE = 2.4;

/** 带着飞进窗口的速度凑近她的脸，越来越慢，歪一点；背后的房间慢慢变虚，四周慢慢暗下来 */
function creepIn(c, abs) {
  const p = phase(abs, EV.twist, EV.hesitate);
  const near = 0.9 * (1 - Math.pow(1 - p, 2.7)) + 0.1 * p;
  const zoom = HER_VIEW.zoom * Math.pow(CLOSE / HER_VIEW.zoom, near);
  const m = smooth(p);
  fillBg(c, "#120c1a");
  c.save();
  c.translate(540, lerp(960, 860, m));
  c.rotate(-0.035 * m);
  c.scale(zoom, zoom);
  c.translate(-lerp(HER_VIEW.at[0], FACE[0], m), -lerp(HER_VIEW.at[1], FACE[1], m));
  herRoomTears(c, abs, 7 * m, { she, phone, bear, lamp });
  c.restore();
  vignette(c, 0.62 * m, 540, 820, 240, 1000);
}

stage(EV.twist, (ctx, abs) => {
  creepIn(ctx, abs);
  bloom(ctx, 0.22, 24);
});
