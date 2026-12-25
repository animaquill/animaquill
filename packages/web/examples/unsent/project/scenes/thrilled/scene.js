// 主屏幕像老电视一样花掉，闪回两小时前：收到他那一大段的时候，她高兴得脸都红了，头上冒出一颗颗爱心。
import { backOut, bloom, camera, glow, oldFilm, oldScreenCut } from "../../code/draw.js";
import { HER_SIT, herClose, littleHearts } from "../../code/her-room.js";
import { shotHesitate } from "../../code/hesitate.js";
import { phase } from "../../code/math.js";
import { actor, person, stage } from "../../code/stage.js";
import { BAR, BEAT, EV } from "../../code/timing.js";

const she = person("she", "她", { who: "girl" });
const phone = actor("phone", "她的手机");
const bear = actor("bear", "小熊", {}, { round: true });
const lamp = actor("lamp", "台灯");
const home = actor("home", "手机的主屏幕");

/** 闪回从这一刻开始 */
const CUT = BAR(16);

/** 到这一刻，画面全是回忆了 */
const MEMORY = CUT + BEAT;

/** 她的头在画面里的高度 */
const FACE_Y = 820;

/** 镜头离她多近 */
const CLOSE = 1.6;

/** 他的一大段到了：手机先亮了一下，她愣一下，然后笑开了，脸红着，左右晃，冒出爱心 */
function thrilled(c, abs) {
  const happy = abs > EV.ding2 + 0.08;
  const push = backOut(phase(abs, EV.ding2, EV.ding2 + 0.3));
  const onHer = (k, draw) => she(k, [HER_SIT.x, HER_SIT.y], HER_SIT.s, draw);
  herClose(c, abs, {
    z: CLOSE * (1 + 0.06 * push),
    fy: FACE_Y,
    phone: happy ? 0.6 : 1,
    pose: happy
      ? {
          eyes: "happy",
          mouth: "grin",
          blush: 1,
          tilt: -0.08 * Math.sin((abs - EV.ding2) * 9),
          phoneY: 262,
          handL: [-56, 312],
          handR: [56, 312],
        }
      : { eyes: "open", mouth: "flat", blush: 0.4, look: [0, 0.6], phoneY: 236 },
    things: { she, phone, bear, lamp },
    extra: (k) => {
      if (!happy) return;
      onHer(k, (h) => littleHearts(h, abs, EV.ding2 + 0.1, HER_SIT.x, HER_SIT.y - 120));
    },
  });
  if (happy) return;
  // 手机亮起来的光，在她手里的手机上
  const fade = 0.35 * (1 - phase(abs, EV.ding2, EV.ding2 + 0.2));
  const at = [540, 1180];
  onHer(c, (h) =>
    phone(h, at, [92, 176], (k) => glow(k, ...at, 380, `rgba(200,220,255,${fade.toFixed(3)})`)),
  );
}

/** 镜头加速冲进她的主屏幕，画面花成一条条竖线，换成那天晚上 */
function intoMemory(c, abs) {
  const p = phase(abs, CUT, MEMORY);
  const now = (k) => {
    k.save();
    camera(k, 540, 1060, 1 + 1.6 * Math.pow(p, 1.6));
    shotHesitate(k, CUT - 0.001, { phone: home });
    k.restore();
  };
  oldScreenCut(c, abs, p, now, (k) => thrilled(k, abs), 0.5);
}

stage(CUT, (ctx, abs) => {
  if (abs < MEMORY) intoMemory(ctx, abs);
  else oldFilm(ctx, abs, (k) => thrilled(k, abs));
  bloom(ctx, 0.2, 24);
});
