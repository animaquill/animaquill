// 晚上回家的路上，他隔着玻璃看一个大蛋糕，眼睛又落到下面最便宜的纸杯蛋糕上。镜头在店里往外看。
import { bigCake, cupcake } from "../../code/birthday-things.js";
import {
  blinkEyes,
  bloom,
  blurred,
  camera,
  easeInOut,
  fitLines,
  flash,
  glow,
  grade,
  H,
  handheld,
  measure,
  poly,
  ROW,
  rr,
  shaded,
  text,
  vgrad,
  W,
} from "../../code/draw.js";
import { drawKid } from "../../code/kid.js";
import { FONT, GREY, INK } from "../../code/look.js";
import { phase, smooth } from "../../code/math.js";
import { actor, person, stage } from "../../code/stage.js";
import { street } from "../../code/street.js";
import { EV, idle } from "../../code/timing.js";

const he = person("he", "他");
const birthdayCake = actor("cake", "大蛋糕");
const sign = actor("sign", "玻璃上的店名");

/** 三个纸杯蛋糕，从左到右 */
const cupcakes = [
  actor("cupcake1", "左边的纸杯蛋糕"),
  actor("cupcake2", "中间的纸杯蛋糕"),
  actor("cupcake3", "右边的纸杯蛋糕"),
];

/** 他站在窗外、蛋糕的右边，头的中心在这里 */
const HIS_HEAD = [780, 640];

/** 他有多大 */
const HIS_SIZE = 0.86;

/** 柜台挡住他腿以下：露出来的到头的中心下面这么远 */
const HIS_DOWN = 535;

/** 他站着不动，街走到了这一段 */
const STREET_AT = 380;

/** 柜台面的高度 */
const COUNTER = 1100;

/** 店名在玻璃上的位置、字的大小、最多写多宽多高。折成两行时，at 是第一行的位置，第二行到他的头发上面为止 */
const SIGN = { at: [800, 345], size: 84, room: [460, 150] };

/** 店名用马克笔的字体，它没有的字用圆体 */
const SIGN_FONT = `${FONT.marker}, ${FONT.cn}`;

/** 他低头看纸杯蛋糕看了多少，0 到 1 */
const lookDown = (abs) => smooth(phase(abs, EV.walk - 0.85, EV.walk - 0.6));

/** 窗外：夜里的街，他站在橱窗前，店里的暖光照在他身上和脚下 */
function outside(ctx, abs) {
  street(ctx, abs, STREET_AT);
  const down = lookDown(abs);
  const [x, y] = HIS_HEAD;
  const pose = he.mood({
    body: "full",
    arms: "pockets",
    eyes: down > 0.5 ? "sad" : blinkEyes(abs, 3, "open"),
    brows: down > 0.5 ? "sad" : undefined,
    look: down > 0.5 ? [0.05, 1] : [-0.85, 0.55],
    mouth: "flat",
  });
  const draw = (c) => {
    drawKid(c, x, y + 6 * down, HIS_SIZE, pose);
    c.save();
    c.globalCompositeOperation = "lighter";
    glow(c, x - 60, y + 160, 460, "rgba(255,226,170,0.17)");
    c.translate(x - 80, y + 520);
    c.scale(1, 0.22);
    glow(c, 0, 0, 520, "rgba(255,226,170,0.22)");
    c.restore();
  };
  he(ctx, HIS_HEAD, HIS_SIZE, draw, HIS_DOWN, 850);
}

/** 玻璃上斜着的一道反光：left 是上边的左端，wide 是多宽，slant 是往下斜出去多远 */
function reflection(ctx, left, wide, slant, alpha) {
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.fillStyle = `rgba(200,220,255,${alpha})`;
  ctx.beginPath();
  ctx.moveTo(left, -60);
  ctx.lineTo(left + wide, -60);
  ctx.lineTo(left + wide - slant, 1300);
  ctx.lineTo(left - slant, 1300);
  ctx.fill();
  ctx.restore();
}

/** 漆在玻璃上的店名，从店里看是反的。写长了先缩小，再折成两行 */
function shopName(ctx) {
  const words = aq.param("shop");
  if (words === "") return;
  const { size, rows } = fitLines(ctx, words, SIGN.size, SIGN.room, SIGN_FONT);
  const wide = Math.max(...rows.map((row) => measure(ctx, row, size, SIGN_FONT)));
  const more = (rows.length - 1) * ROW * size;
  const [x, y] = SIGN.at;
  sign(ctx, [x, y + more / 2], [wide + 24, size * 1.3 + more], (c) => {
    c.save();
    c.translate(x, y);
    c.scale(-1, 1);
    rows.forEach((row, i) =>
      text(c, row, 0, i * ROW * size, { size, font: SIGN_FONT, fill: "rgba(255,245,230,0.45)" }),
    );
    c.restore();
  });
}

/** 他呼在玻璃上的一团白气 */
function breath(ctx, abs) {
  const thick = (0.2 + 0.08 * Math.sin(idle(abs) * 3)).toFixed(3);
  const [x, y] = HIS_HEAD;
  const draw = (c) => glow(c, x - 10, y + 70, 80, `rgba(230,236,255,${thick})`);
  he(ctx, HIS_HEAD, HIS_SIZE, draw, HIS_DOWN, 850);
}

/** 大蛋糕：draw 画它，或者画落在它身上的光 */
const onCake = (ctx, draw) => birthdayCake(ctx, [330, 850], [590, 560], draw);

/** 橱窗里：柜台、两边的窗框、大蛋糕，旁边托盘里三个纸杯蛋糕，正好在他眼睛下面 */
function display(ctx, abs) {
  shaded(
    ctx,
    () =>
      poly(
        ctx,
        [
          [-80, COUNTER],
          [W + 80, COUNTER - 8],
          [W + 80, H + 80],
          [-80, H + 80],
        ],
        2101,
        1.5,
      ),
    "#d9cfc0",
    () => {
      ctx.fillStyle = "rgba(255,255,255,0.25)";
      ctx.fillRect(-80, COUNTER - 4, W + 160, 18);
      ctx.fillStyle = "rgba(60,40,20,0.35)";
      ctx.fillRect(-80, COUNTER + 70, W + 160, H);
    },
    INK,
    6,
  );
  for (const x of [-40, W - 30]) {
    rr(ctx, x, -80, 70, COUNTER + 100, 6);
    ctx.fillStyle = "#2a2420";
    ctx.fill();
  }
  onCake(ctx, (c) => bigCake(c, 330, COUNTER + 20, 1.15, abs));
  rr(ctx, 640, COUNTER + 44, 420, 30, 10);
  ctx.fillStyle = "#cfc6b8";
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  ctx.stroke();
  cupcakes.forEach((each, i) => {
    const x = 725 + i * 130;
    const draw = (c) => cupcake(c, x, COUNTER + 36, 0.48, abs, 0, 0, 0);
    each(ctx, [x, COUNTER + 36], [128, 128], draw);
  });
}

/** 店里从上面照下来的灯：蛋糕亮着，柜台上一圈光，柜台正面暗下去 */
function shopLight(ctx) {
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  onCake(ctx, (c) => glow(c, 340, COUNTER - 250, 420, "rgba(255,246,228,0.13)"));
  ctx.translate(380, COUNTER + 40);
  ctx.scale(1, 0.24);
  glow(ctx, 0, 0, 560, "rgba(255,240,215,0.24)");
  ctx.restore();
  ctx.fillStyle = vgrad(ctx, COUNTER + 70, COUNTER + 560, [
    [0, "rgba(16,12,10,0)"],
    [1, "rgba(16,12,10,0.62)"],
  ]);
  ctx.fillRect(-80, COUNTER + 70, W + 160, H);
}

stage(EV.bakery, (ctx, abs) => {
  // 先看清蛋糕，他虚在玻璃后面；再对到他脸上，蛋糕虚掉
  const focus = easeInOut(phase(abs, EV.bakery + 0.85, EV.bakery + 1.45));
  const drift = easeInOut(phase(abs, EV.bakery, EV.walk));
  const [hx, hy, hr] = handheld(abs, 3, 21);
  grade(ctx, GREY, (c) => {
    c.save();
    camera(c, 540, 960, 1.04 + 0.04 * drift, hr, hx - 40 * drift, hy);
    blurred(c, 6 * (1 - focus), (k) => outside(k, abs), "bg");
    reflection(c, 120, 180, 240, 0.06);
    reflection(c, 760, 60, 260, 0.04);
    shopName(c);
    breath(c, abs);
    blurred(c, 5 * focus, (k) => display(k, abs), "fg");
    shopLight(c);
    c.restore();
  });
  // 从上一段暗着进来
  flash(ctx, 1 - phase(abs, EV.bakery, EV.bakery + 0.4), "#0b0d1c");
  bloom(ctx, 0.3);
});
