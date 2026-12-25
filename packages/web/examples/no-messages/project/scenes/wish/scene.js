// 23:58，他划火柴点上蜡烛，戴上派对帽，闭眼许愿：希望…有人记得我。一口气吹灭，屋里全黑。
import { candlelitDesk } from "../../code/desk.js";
import {
  blinkEyes,
  bloom,
  camera,
  easeIn,
  easeInOut,
  fit,
  handheld,
  measure,
  text,
  W,
  writeOn,
} from "../../code/draw.js";
import { INK, penFont } from "../../code/look.js";
import { phase, smooth } from "../../code/math.js";
import { actor, person, stage } from "../../code/stage.js";
import { EV, idle } from "../../code/timing.js";

const he = person("he", "他", { wears: "hat" });
const cake = actor("cake", "纸杯蛋糕", {}, { round: true });
const hisPhone = actor("phone", "他的手机");
const hint = actor("hint", "许愿的提示");
const wish = actor("wish", "他的愿望");

/** 书桌上能拖的东西 */
const things = { he, cake, phone: hisPhone };

/** 提示的字在画面正中，这个高度 */
const HINT_Y = 380;

/** 他的愿望写在这个高度 */
const WISH_Y = 390;

/** 愿望的字有多大 */
const WISH_SIZE = 84;

/** 一根火柴的光：一下子亮起来，再慢慢让给蜡烛 */
function matchFlare(abs) {
  const t = phase(abs, EV.match - 0.1, EV.match + 0.62);
  if (t <= 0 || t >= 1) return 0;
  const start = Math.min(1, (abs - EV.match + 0.1) / 0.05);
  return 0.95 * (start * (1 - easeIn(t)) * (0.92 + 0.08 * Math.sin(idle(abs) * 47)));
}

/** 黑屋子里，他伸手划着火柴点上蜡烛，再戴上派对帽。手机屏幕慢慢暗下去 */
function lightCandle(ctx, abs) {
  const reach =
    smooth(phase(abs, EV.match - 0.5, EV.match - 0.08)) *
    (1 - smooth(phase(abs, EV.match + 0.4, EV.match + 0.8)));
  const [hx, hy, hr] = handheld(abs, 5, 9);
  ctx.save();
  camera(ctx, 540, 900, 1.08 - 0.08 * easeInOut(phase(abs, EV.desk, EV.wish)), hr, hx, hy);
  candlelitDesk(ctx, abs, things, {
    lit: smooth(phase(abs, EV.match + 0.15, EV.match + 0.5)),
    kid: {
      hat: abs > EV.hatOn,
      eyes: blinkEyes(abs, 3, "sleepy"),
      look: reach > 0.3 ? [-0.9, 0.8] : [-0.55, 0.7],
    },
    match: {
      reach,
      flare: matchFlare(abs),
      spark: Math.sin(Math.PI * phase(abs, EV.match - 0.12, EV.match + 0.6)),
    },
    time: aq.param("time"),
    phoneOn: 1 - phase(abs, EV.desk, EV.desk + 1.2),
    dark: 0.93,
  });
  ctx.restore();
}

/** 提示他许愿的字，写愿望之前就收起来 */
function hintWords(ctx, abs) {
  const words = aq.param("hint");
  const shown = smooth(phase(abs, EV.wish + 0.3, EV.wish + 0.6));
  const alpha = shown * (1 - phase(abs, ...EV.wishHint));
  if (words === "" || alpha === 0) return;
  const size = fit(ctx, words, 64, W - 100);
  const box = [measure(ctx, words, size) + 24, size * 1.4];
  hint(ctx, [W / 2, HINT_Y], box, (c) =>
    text(c, words, W / 2, HINT_Y, { size, fill: "#ffe7b0", alpha, stroke: INK, lw: 10 }),
  );
}

/** 他许的愿：一个字一个字写出来，灭灯以后只剩淡淡的一行，慢慢没了 */
function wishWords(ctx, abs) {
  const words = aq.param("wish");
  const written = phase(abs, ...EV.wishWrite);
  if (words === "" || written === 0) return;
  const font = penFont(words);
  const size = fit(ctx, words, WISH_SIZE, W - 100, font);
  const box = [measure(ctx, words, size, font) + 24, size * 1.4];
  wish(ctx, [W / 2, WISH_Y], box, (c) => {
    const style = { size, font, fill: "#fff3d6" };
    if (abs >= EV.out) {
      const alpha = 0.6 * (1 - phase(abs, EV.out, EV.wishGone));
      text(c, words, W / 2, WISH_Y, { ...style, alpha });
      return;
    }
    c.save();
    c.translate(W / 2, WISH_Y);
    c.rotate(-0.03);
    text(c, writeOn(words, written), 0, 0, { ...style, stroke: INK, lw: 12 });
    c.restore();
  });
}

/** 他闭上眼许愿，一口气吹灭蜡烛，屋里只剩一缕烟 */
function makeWish(ctx, abs) {
  const out = abs >= EV.out;
  const [hx, hy, hr] = handheld(abs, 4, 10);
  ctx.save();
  camera(ctx, 520, 860, 1 + 0.16 * easeInOut(phase(abs, EV.wish, EV.out)), hr, hx, hy);
  candlelitDesk(ctx, abs, things, {
    lit: out ? 0 : 1,
    kid: {
      eyes: abs > EV.eyesShut ? "shut" : blinkEyes(abs, 3, "sleepy"),
      mouth: abs >= EV.blow && !out ? "blow" : "frown",
      look: [-0.5, 0.6],
    },
    smoke: out ? phase(abs, EV.out, EV.smokeGone) : 0,
    time: aq.param("time"),
    dark: out ? 0.96 : 0.86,
  });
  ctx.restore();
  if (!out) hintWords(ctx, abs);
  wishWords(ctx, abs);
}

stage(EV.desk, (ctx, abs) => {
  if (abs < EV.wish) lightCandle(ctx, abs);
  else makeWish(ctx, abs);
  bloom(ctx, 0.3);
});
