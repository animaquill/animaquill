// 他一个字一个字写下「多穿点」，发了出去。
import { boothFront, boothFrontDesk } from "../../code/booth.js";
import { blurred, camera, castShadow, easeInOut, easeOut, litFigure } from "../../code/draw.js";
import { dadWithPhone, phoneShift } from "../../code/his-face.js";
import { phoneVignette } from "../../code/lens.js";
import { phase } from "../../code/math.js";
import { actor, aside, person, stage } from "../../code/stage.js";
import { WEAR_MORE } from "../../code/story.js";
import { EV } from "../../code/timing.js";

const dad = person("dad", "爸爸", { who: "dad" });
const phone = actor("phone", "他的手机");

/** 他的头在哪里 */
const DAD = [540, 600];

/** 他画多大 */
const DAD_S = 1.42;

/** 手机在他身前的位置和大小，以他的头为原点 */
const HELD = { x: -10, y: 400, width: 150, height: 270, rot: -0.08 };

/** 他写的话。屏幕朝着他，我们看不见字，只看见手：每写一个字，手在屏幕上划几下 */
const WORDS = [...WEAR_MORE];

/** 从开头算起，第几秒开始写第一个字 */
const WRITE_FROM = 0.12;

/** 从开头算起，第几秒写完最后一个字 */
const WRITE_TO = 0.9;

/** 从开头算起第几秒按发送 */
const SEND = 0.96;

/** 写每个字的 [开始, 结束]。三个字时一个比一个快，对着音效；字数变了就平均分 */
const STROKES =
  WORDS.length === 3
    ? [
        [WRITE_FROM, 0.42],
        [0.47, 0.68],
        [0.72, WRITE_TO],
      ]
    : WORDS.map((_, i) => {
        const each = (WRITE_TO - WRITE_FROM) / WORDS.length;
        return [WRITE_FROM + i * each, WRITE_FROM + (i + 0.9) * each];
      });

/** 不写的时候他的手停在屏幕边上的这里，以他的头为原点 */
const REST = [76, 372];

/** 按发送时手在这里 */
const SEND_BUTTON = [64, 330];

/** 开头以后 u 秒，他的手在屏幕上的哪里，按得多用力（0 到 1） */
function handOnScreen(u) {
  let [x, y] = REST;
  for (const [a, b] of STROKES) {
    const k = phase(u, a, b);
    if (k <= 0 || k >= 1) continue;
    const away = Math.sin(Math.PI * k);
    const v = u - a;
    x += away * (13 * Math.sin(v * 23) - 5);
    y += away * (15 * Math.sin(v * 17 + 0.6) - 18 + 26 * k);
  }
  const go =
    easeInOut(phase(u, WRITE_TO, SEND - 0.02)) * (1 - easeInOut(phase(u, SEND + 0.12, SEND + 0.4)));
  x += (SEND_BUTTON[0] - x) * go;
  y += (SEND_BUTTON[1] - y) * go;
  return [[x, y], Math.sin(Math.PI * phase(u, SEND - 0.05, SEND + 0.08))];
}

/** 他这一刻的姿势：抿着嘴写，发出去以后眉毛抬起来 */
function writingPose(u) {
  const [handAt, tap] = handOnScreen(u);
  const sent = u >= SEND + 0.04;
  return {
    coat: true,
    frontDetails: true,
    screenReflection: 0.85,
    eyes: "down",
    brows: sent ? "up" : u < WRITE_FROM ? "sad" : "worried",
    mouth: sent ? "flat" : "press",
    tilt: 0.04,
    arms: "type",
    typeHand: "half",
    handAt,
    tap,
  };
}

/** 他：墙上有月光投的影子，下巴底下是屏幕的暖光。flare 是发出去那一下屏幕亮了多少 */
function litDad(c, u, flare) {
  const pose = dad.mood(writingPose(u));
  const wall = c.getTransform();
  const draw = (k) => dadWithPhone(k, dad, phone, DAD, DAD_S, pose, HELD);
  dad(
    c,
    DAD,
    DAD_S,
    (k) => {
      // 影子只落在窗户左边的墙上；他挪开了，墙还在原来的地方
      const onWall = (q) => {
        const now = q.getTransform();
        q.setTransform(wall);
        q.beginPath();
        q.rect(-60, -60, 745, 2040);
        q.setTransform(now);
        q.clip();
      };
      // 影子里也有手机，先说好手柄放在他手里的这一个上
      const inHand = [DAD[0] + HELD.x * DAD_S, DAD[1] + HELD.y * DAD_S];
      aside(() => {
        phone(k, inHand, [HELD.width * DAD_S, HELD.height * DAD_S], () => {});
        castShadow(k, [960, 400], 1.13, draw, "#050a18", 25, 0.26, onWall);
      });
      const [dx, dy] = phoneShift(k, phone, DAD, DAD_S, HELD);
      litFigure(k, draw, {
        shade: 0.56,
        shadeCol: "rgb(14,22,44)",
        lights: [
          { x: 535 + dx, y: 700 + dy, r: 290, rgb: "255,186,122", a: 0.36 + 0.2 * flare },
          {
            x: inHand[0] + dx,
            y: inHand[1] + dy - 10,
            r: 210,
            rgb: "255,176,112",
            a: 0.2 + 0.15 * flare,
          },
          { x: 940, y: 460, r: 520, rgb: "160,185,240", a: 0.12 },
        ],
        rim: { ux: 1, uy: -0.45, rgb: "190,210,255", a: 0.5, width: 6 },
      });
    },
    630,
  );
}

stage(EV.takeCare, (ctx, abs) => {
  const u = abs - EV.takeCare;
  // 写的时候镜头慢慢凑近他的脸，发出去的一刻停住，再一点点往前
  const lean = easeInOut(phase(u, 0, SEND));
  const wait = phase(u, SEND + 0.12, 1.7);
  const flare = u < SEND ? 0 : Math.exp(-(u - SEND) / 0.2);
  // 开头还沉在上一个场景的失望里：低一点、暗一点
  const sunk = 1 - easeOut(phase(u, 0, 0.45));
  const zoom = (1 + 0.085 * lean + 0.035 * wait) * (1 - 0.03 * sunk);
  // 墙离得远，动得少
  const view = (c, depth) => camera(c, 540, 620, 1 + (zoom - 1) * depth, 0, 0, 40 * sunk * depth);
  ctx.save();
  view(ctx, 0.45);
  boothFront(ctx, abs, { blur: 3.5, clock: 2 + 53 / 60, lonely: true });
  ctx.restore();
  ctx.save();
  view(ctx, 1);
  litDad(ctx, u, flare);
  blurred(ctx, 0.7, (k) => boothFrontDesk(k, abs, { lonely: true }), "front desk");
  ctx.restore();
  phoneVignette(ctx, 0.45 * sunk, 540, 760);
});
