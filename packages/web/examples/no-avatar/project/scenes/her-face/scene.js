// 手机上又弹出一条：还在看手机？她把被子拉到鼻子底下，只露出眼睛，往窗户那边瞟了一眼。
import { backOut, camera, easeInOut, easeOut, smearV } from "../../code/draw.js";
import { whip } from "../../code/lens.js";
import { phase } from "../../code/math.js";
import { cutAt, person, stage } from "../../code/stage.js";
import { EV } from "../../code/timing.js";
import { herFace, herFaceBg } from "../../code/world.js";

const she = person("she", "她", { who: "girl" });

/** 镜头从手机甩上来，这么久停稳 */
const LAND = 0.22;

/** 离开前这么久，镜头开始甩回手机 */
const LEAVE = 0.15;

/** 她睁大眼，把被子拉上来，瞟一眼窗户，再看回手机 */
function pullsDuvetUp(c, abs) {
  const t = abs - EV.herFace;
  herFaceBg(c, abs);
  const glance = easeOut(phase(t, 0.3, 0.42)) * (1 - easeInOut(phase(t, 0.68, 0.82)));
  camera(c, 540, 760, 1 + 0.08 * backOut(phase(t, 0.3, 0.5)), 0, -22 * glance, 0);
  const dart = 0.25 * Math.sin(t * 9);
  herFace(c, she, {
    top: 1030 - 140 * easeOut(phase(t, 0.1, 0.55)),
    grip: easeOut(phase(t, 0.02, 0.16)),
    pose: she.mood({
      eyes: "wide",
      mouth: "o",
      brows: "up",
      look: [dart * (1 - glance) + 0.85 * glance, 0.55 - 0.8 * glance],
      turn: 0.22 * glance,
      blush: 0,
    }),
  });
}

stage(EV.herFace, (ctx, abs) => {
  const leaves = cutAt(EV.account);
  const [dy, streak] =
    abs < EV.herFace + LAND
      ? whip(abs, EV.herFace, 900)
      : abs > leaves - LEAVE
        ? whip(abs, leaves, -900)
        : [0, 0];
  smearV(
    ctx,
    (c) => {
      c.save();
      c.translate(0, dy);
      pullsDuvetUp(c, abs);
      c.restore();
    },
    streak,
    "whip",
  );
});
