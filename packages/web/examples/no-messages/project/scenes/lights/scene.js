// 他在黑着灯的房间里看手机：妈妈说，同学们在楼下等你两个小时了。几道手电筒的光从窗外照进来，他抬起头。
import { bedroom } from "../../code/bedroom.js";
import { bloom, camera, easeOut, flash, glow, H, handheld, lerp2, W } from "../../code/draw.js";
import { phase, smooth } from "../../code/math.js";
import { bigNote, FROM_MOM } from "../../code/messages.js";
import { drawKidWithPhone, HELD_PHONE } from "../../code/phone.js";
import { actor, person, stage } from "../../code/stage.js";
import { EV, idle } from "../../code/timing.js";

const he = person("he", "他", { wears: "hat" });

/** 他手里的手机，和它照在他身上的光 */
const hisPhone = actor("phone", "他的手机");

/** 画面上方的大通知 */
const momNote = actor("note", "妈妈的消息");

/** 他的头在这里，一个单位就是 drawKid 的一个单位 */
const HEAD = [330, 560];

/** 楼下的几道手电筒，从窗户照上来，在天花板和他身后的墙上晃 */
function torchBeams(ctx, abs) {
  const length = 1500;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 3; i++) {
    const angle = -2.1 + 0.35 * i + Math.sin(idle(abs) * (1.6 + i * 0.4) + i * 2) * 0.22;
    const x = 720 + i * 80,
      y = 700;
    const edge = (turn) => [
      x + Math.cos(angle + turn) * length,
      y + Math.sin(angle + turn) * length,
    ];
    ctx.beginPath();
    ctx.moveTo(x - 10, y);
    ctx.lineTo(...edge(-0.07));
    ctx.lineTo(...edge(0.07));
    ctx.lineTo(x + 10, y);
    ctx.closePath();
    const light = ctx.createRadialGradient(x, y, 0, x, y, length);
    light.addColorStop(0, "rgba(255,250,225,0.32)");
    light.addColorStop(1, "rgba(255,250,225,0)");
    ctx.fillStyle = light;
    ctx.fill();
  }
  ctx.restore();
}

/** 戴着派对帽的他，双手捧着手机：先含着泪看消息，再睁大眼看向窗户 */
function himWithPhone(ctx, abs) {
  const turned = smooth(phase(abs, EV.real + 0.42, EV.real + 0.72));
  const sees = turned > 0.5;
  const pose = he.mood({
    // 平时他下半身沉在黑里，不画；挪开了才画全身
    body: he.moved() ? "full" : "bust",
    hat: true,
    eyes: sees ? "wide" : "teary",
    brows: sees ? "up" : "worried",
    mouth: sees ? "o" : "wobble",
    tears: 0.35,
    look: lerp2([0, 0.75], [1, -0.1], turned),
    turn: 0.4 * turned,
  });
  const draw = (c) => {
    const [x, y] = HEAD;
    drawKidWithPhone(c, x, y, 1, pose, hisPhone);
    const { at, size } = HELD_PHONE;
    hisPhone(c, [x + at[0], y + at[1]], size, (k) =>
      glow(k, x, y + 140, 300, "rgba(200,225,255,0.3)"),
    );
  };
  he(ctx, HEAD, 1, draw, 480, 850);
}

stage(EV.real, (ctx, abs) => {
  const [hx, hy, hr] = handheld(abs, 5, 15);
  ctx.save();
  // 他在左边，窗在右边，都在大通知下面
  camera(ctx, 540, 860, 1.15 + 0.05 * phase(abs, EV.real, EV.window), hr, hx, hy + 304);
  bedroom(ctx, abs, 1, 1);
  ctx.fillStyle = "rgba(4,5,14,0.5)";
  ctx.fillRect(-60, -60, W + 120, H + 120);
  torchBeams(ctx, abs);
  himWithPhone(ctx, abs);
  ctx.restore();
  bigNote(ctx, FROM_MOM, easeOut(phase(abs, EV.real, EV.real + 0.18)), momNote);
  flash(ctx, 0.45 * (1 - phase(abs, EV.real, EV.real + 0.12)));
  bloom(ctx, 0.3);
});
