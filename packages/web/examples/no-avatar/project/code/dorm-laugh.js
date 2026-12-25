// 三年前的宿舍：两个室友看见爸爸的评论，笑起来；她一把将手机按在胸口，脸红了。
import { DORM_NIGHT_LAMP, dormNight, dormNightDesk } from "./dorm.js";
import {
  backOut,
  bloom,
  blurred,
  camera,
  easeInOut,
  easeOut,
  H,
  ik2,
  lerp2,
  litFigure,
  measure,
  oval,
  paint,
  rbox,
  text,
  W,
} from "./draw.js";
import { armSpecs, drawKid, hand, sleeveArm } from "./kid.js";
import { FONT, HER, INK } from "./look.js";
import { clamp, phase } from "./math.js";
import { drawPerson, ROOMMATES } from "./people.js";
import { phoneBack } from "./phone.js";
import { carried } from "./stage.js";
import { herPhoneBack } from "./world.js";

/** 室友笑出来的声音，写在她们头顶上 */
const LAUGH = "哈哈哈";

/** 每一声笑：中心 x、y，字多大，歪多少弧度，第几秒蹦出来。都绕开了脸 */
const LAUGHS = [
  [140, 690, 62, -0.2, 0.44],
  [330, 626, 72, 0.14, 0.54],
  [236, 566, 48, -0.06, 0.7],
];

/** 笑声的正中，缩放和转动绕着这里 */
const LAUGHS_AT = [235, 626];

/** 这一段里的几个时刻，从开头数的秒数 */
const LAUGH_AT = 0.4, // 室友笑出来
  NOTICE_AT = 0.56, // 她抬眼看她们
  SNATCH_AT = 0.86, // 她把手机往怀里按
  HELD_AT = 1.04, // 按住了
  END_AT = 1.63;

// 镜头推完

/** 她的头在这里，大小是 SHE_S */
const SHE_AT = [690, 720],
  SHE_S = 1.3;

/** 她的两个肩膀，单位和 drawKid 一样，头的中心是 0, 0；下面的手和胳膊肘也是。L 是画面左边的那只 */
const SHOULDER_L = [-92, 192],
  SHOULDER_R = [92, 192];

/** 看手机时的两只手，和跟着算出来的胳膊肘 */
const READ_L = [-58, 330],
  READ_R = [58, 330],
  READ_ELBOW_L = ik2(SHOULDER_L, READ_L, 134, 128, -1)[0],
  READ_ELBOW_R = ik2(SHOULDER_R, READ_R, 134, 128, 1)[0];

/** 把手机按在胸口时的两只手和胳膊肘，一条小臂横在手机前面 */
const HUG_L = [6, 352],
  HUG_R = [-44, 250],
  HUG_ELBOW_L = [-104, 322],
  HUG_ELBOW_R = [84, 318];

/** 她的手机有多宽多高 */
const PHONE = [96, 176];

/** 两个室友各自坐在哪、怎么笑：qi 是阿琪，离她近，指着她笑；ya 是小雅，在最左边，笑弯了腰。box 是框，见 classmate */
const LAUGHING = {
  qi: {
    at: [352, 872],
    late: 0, // 比第一声笑晚多少秒
    sway: 0, // 笑得一颠一颠，两个人不能一起颠
    lean: -0.06, // 笑的时候身子歪多少弧度
    look: { ...ROOMMATES.qi, seed: 961 },
    readTilt: 0.05, // 看手机时头歪多少
    box: [-190, -124, 200, 460],
    laugh: { tilt: -0.12, handR: [128, -46], shapeR: "open", bendR: 1 },
    laughBox: [-165, -150, 245, 460], // 指着她的手也在里面
    keepsPhone: true, // 笑的时候手里还拿着手机
  },
  ya: {
    at: [150, 892],
    late: 0.06,
    sway: 1.3,
    lean: 0.1,
    look: { ...ROOMMATES.ya, seed: 962 },
    readTilt: -0.06,
    box: [-190, -160, 200, 460], // 头顶上有个丸子
    laugh: {
      tilt: 0.16,
      arms: "laugh",
      handL: [-40, 280],
      shapeL: "fist",
      handR: [40, 292],
      shapeR: "fist",
    },
  },
};

/** 室友的大小 */
const ROOMMATE_S = 0.84;

/** 一个室友，坐在屋子那头自己的桌子边：先低头看手机，再笑起来。put 是她的 classmate，u 是这一段的第几秒 */
function roommate(c, abs, u, put, who) {
  const [x, y] = who.at;
  const s = ROOMMATE_S;
  const laugh = easeOut(phase(u, LAUGH_AT + who.late, LAUGH_AT + 0.2 + who.late));
  const bounce = laugh > 0 ? Math.abs(Math.sin(abs * 19 + who.sway)) * 7 * laugh : 0;
  const phone = (q) => phoneBack(q, 0, 238, 62, 112, 0.05);
  const reading = laugh < 0.3;
  const pose = put.mood({
    ...who.look,
    body: "full",
    legs: "sit",
    arms: "phone",
    ...(reading ? { face: "smile", tilt: who.readTilt } : { face: "laugh", ...who.laugh }),
    holding: reading || who.keepsPhone ? phone : undefined,
  });
  const leaning = (q) => {
    // 绕着胯歪，坐着的地方不动
    const hip = y + 350 * s;
    q.save();
    q.translate(x, hip);
    q.rotate(who.lean * laugh);
    q.translate(-x, -hip);
    drawPerson(q, x, y - bounce, s, pose);
    q.restore();
  };
  put(
    c,
    who.at,
    s,
    (k) =>
      litFigure(k, leaning, {
        shade: 0.3,
        shadeCol: "rgb(46,28,54)",
        lights: [
          // 头顶的一串小灯，和自己的手机：抬头笑了，手机就照不到脸了
          { x, y: y - 260, r: 420, rgb: "255,200,150", a: 0.24 },
          { x, y: y + 240 * s, r: 200, rgb: "215,226,255", a: 0.3 * (1 - laugh) },
        ],
        // 身后的窗
        rim: { ux: 0.1, uy: -1, rgb: "170,195,245", a: 0.55, width: 5 },
      }),
    (!reading && who.laughBox) || who.box,
  );
}

/** 室友头顶的笑声，一声接一声蹦出来，抖着。框只套着已经蹦出来的 */
function laughter(c, abs, u, put) {
  const out = LAUGHS.map(([x, y, size, rot, at]) => {
    const half = [measure(c, LAUGH, size) / 2 + 6, size * 0.75];
    return { x, y, size, rot, half, grown: backOut(clamp((u - at) / 0.16)) };
  }).filter(({ grown }) => grown > 0);
  if (!LAUGH || !out.length) return;
  const [midX, midY] = LAUGHS_AT;
  const box = [
    Math.min(...out.map(({ x, half }) => x - half[0])) - midX,
    Math.min(...out.map(({ y, half }) => y - half[1])) - midY,
    Math.max(...out.map(({ x, half }) => x + half[0])) - midX,
    Math.max(...out.map(({ y, half }) => y + half[1])) - midY,
  ];
  put(c, LAUGHS_AT, box, (k) => {
    for (const { x, y, size, rot, grown } of out) {
      k.save();
      k.translate(x, y + Math.sin(abs * 26 + x) * 4);
      k.rotate(rot);
      k.scale(grown, grown);
      k.lineWidth = 8;
      k.strokeStyle = INK;
      k.font = `400 ${size}px ${FONT.cn}`;
      k.textAlign = "center";
      k.textBaseline = "middle";
      k.strokeText(LAUGH, 0, 0);
      text(k, LAUGH, 0, 0, { size, fill: "#fff1d2" });
      k.restore();
    }
  });
}

/** 她的两条胳膊，hug 从 0 到 1 是从看手机到按在胸口。手机被挪开了，手跟过去，够不着就伸直为止 */
function armsTo(c, phone, phoneAt, hug) {
  const arms = {
    arms: "custom",
    handL: lerp2(READ_L, HUG_L, hug),
    handR: lerp2(READ_R, HUG_R, hug),
    elbowL: lerp2(READ_ELBOW_L, HUG_ELBOW_L, hug),
    elbowR: lerp2(READ_ELBOW_R, HUG_ELBOW_R, hug),
  };
  if (!phone.moved()) return arms;
  const held = (point) => carried(c, phone, phoneAt, point, SHE_S);
  return { arms: "custom", handL: held(arms.handL), handR: held(arms.handR) };
}

/** 手机被挪开以后，胳膊、手机和手在她的脸和桌子前面再画一遍：不然挪到脸前、放到桌上就看不见了 */
function armsInFront(c, x, y, s, pose) {
  const [left, right] = armSpecs(pose);
  c.save();
  c.translate(x, y);
  c.scale(s, s);
  pose.holding?.(c);
  const l = sleeveArm(c, SHOULDER_L, left, -1, pose, pose.seed + 260);
  const r = sleeveArm(c, SHOULDER_R, right, 1, pose, pose.seed + 270);
  pose.grip?.(c);
  const thumbUp = !!pose.thumbFlip;
  hand(c, l.wrist, l.ang, left.shape, !thumbUp, pose.seed + 280, HER.skin);
  hand(c, r.wrist, r.ang, right.shape, thumbUp, pose.seed + 290, HER.skin);
  c.restore();
}

/**
 * 她坐在自己桌前看手机，听见笑声抬起眼，缩起身子把手机按在胸口，闭上眼，脸越来越红。
 * 手机被挪开了，返回一个函数，画完桌子再调用它，画出胳膊和手机。
 */
function drawHer(c, abs, u, she, phone) {
  const [x, y] = SHE_AT;
  const s = SHE_S;
  const notice = easeOut(phase(u, NOTICE_AT, NOTICE_AT + 0.14));
  const hug = easeInOut(phase(u, SNATCH_AT, HELD_AT));
  const grabbed = u >= (SNATCH_AT + HELD_AT) / 2;
  const looked = notice > 0.4,
    hiding = hug > 0.35;
  const tremble = hug > 0.9 ? Math.sin(abs * 31) * 1.5 : 0;
  const headY = y - 10 * hug;
  const phoneAt = lerp2([0, 316], [-8, 282], hug);
  const drawPhone = (q) =>
    phone(q, phoneAt, PHONE, (k) => herPhoneBack(k, ...phoneAt, ...PHONE, 0.04 - 0.12 * hug));
  const pose = she.mood({
    who: "girl",
    outfit: "uniform",
    // 平时桌子挡着，只画上半身；她被挪开了，连腿一起画
    ...(she.moved() ? { body: "full", legs: "sit" } : { body: "bust" }),
    seed: 971,
    eyes: hiding ? "shut" : looked ? "wide" : "open",
    look: looked ? [-0.8, -0.1] : [0, 0.75],
    brows: hiding ? "worried" : looked ? "up" : undefined,
    mouth: hiding ? "bite" : looked ? "o" : "smile",
    blush: 0.35 + 0.3 * notice + 0.4 * hug,
    // 先朝她们偏过头，再转开、低下去
    turn: -0.15 * notice * (1 - hug) + 0.4 * hug,
    tilt: 0.1 * hug,
    // 她们一笑，她吓了一小跳
    headY: 14 * hug - 9 * Math.sin(Math.PI * phase(u, LAUGH_AT + 0.04, LAUGH_AT + 0.26)),
    shapeL: grabbed ? "fist" : "hold",
    shapeR: grabbed ? "fist" : "hold",
    // 看的时候从下面托着，拇指在屏幕上；按住以后小臂在手机前面
    ...(grabbed ? { holding: drawPhone } : { grip: drawPhone, thumbFlip: true }),
  });
  const posed = (draw) => (q) =>
    draw(q, x + tremble, headY, s, { ...pose, ...armsTo(q, phone, phoneAt, hug) });
  const [lampX, lampY] = DORM_NIGHT_LAMP;
  const lit = (figure) =>
    she(
      c,
      SHE_AT,
      s,
      (k) => {
        // 屏幕照在她脸上的光，跟着手机走
        const held = [x + phoneAt[0] * s, headY + phoneAt[1] * s];
        const [glowX, glowY] = carried(k, phone, held, [x, headY + 300 * s]);
        litFigure(k, figure, {
          shade: 0.34,
          shadeCol: "rgb(46,28,54)",
          lights: [
            // 右上方床沿夹着的灯，和她手里亮着的屏幕
            { x: lampX + 20, y: lampY + 80, r: 820, rgb: "255,196,130", a: 0.46 },
            { x: glowX, y: glowY, r: 400, rgb: "215,226,255", a: 0.36 * (1 - hug) },
          ],
          // 左后面的窗
          rim: { ux: -1, uy: -0.55, rgb: "170,195,245", a: 0.45, width: 6 },
        });
      },
      [-203, -165, 203, 420], // 两边的手肘也在里面
    );
  lit(posed(drawKid));
  return phone.moved() ? () => lit(posed(armsInFront)) : undefined;
}

/** 她桌上的杯子，口沿的中心在这里 */
const CUP_AT = [905, 1372];

/** 她桌子的后沿；从这里往下，桌上越来越暗 */
const DESK_Y = 1262;

/** 桌上的颜色：rgb 是灯下的颜色，越靠画面下边越暗，和桌子一样 */
function onDesk(c, [r, g, b], alpha = 1) {
  const dark = [20, 10, 16],
    deepest = 0.55;
  const low = [r, g, b].map((v, i) => v + (dark[i] - v) * deepest);
  const shade = c.createLinearGradient(0, DESK_Y, 0, H);
  shade.addColorStop(0, `rgba(${r},${g},${b},${alpha})`);
  shade.addColorStop(1, `rgba(${low},${alpha})`);
  return shade;
}

/** 她的杯子，冒着热气，底下一小片影子 */
function drawCup(c, abs) {
  const [x, y] = CUP_AT;
  const edge = onDesk(c, [26, 16, 25]),
    pink = onDesk(c, [168, 128, 142]);
  oval(c, x + 10, y + 148, 82, 18, 95200, 0.4);
  paint(c, onDesk(c, [20, 10, 16], 0.4), null);
  rbox(c, x - 70, y, 140, 150, 26, 95201, 0.6);
  paint(c, pink, edge, 4);
  oval(c, x, y, 70, 18, 95202, 0.4);
  paint(c, onDesk(c, [90, 58, 42]), edge, 3);
  // 把手：先描粗的边，再盖一道细的
  for (const [color, wide] of [
    [edge, 9],
    [pink, 5],
  ]) {
    rbox(c, x + 62, y + 34, 46, 70, 22, 95203, 0.4);
    paint(c, null, color, wide);
  }
  c.strokeStyle = onDesk(c, [240, 225, 220], 0.22);
  c.lineWidth = 4;
  for (let i = 0; i < 2; i++) {
    const left = x - 16 + i * 30,
      sway = Math.sin(abs * 1.3 + i * 2) * 6;
    c.beginPath();
    c.moveTo(left, y - 10);
    c.bezierCurveTo(left + 14 + sway, y - 50, left - 14 + sway, y - 80, left + 4, y - 120);
    c.stroke();
  }
}

/**
 * 画这一段，start 是它在全片的第几秒开始。能拖的人和东西由场景建好传进来：
 * she 她，qi 阿琪，ya 小雅，phone 她的手机，cup 她的杯子，laughs 笑声。
 * 她看手机时镜头慢慢松开；室友一笑，镜头朝她逼近，按住手机那一下猛地一凑，然后边歪边推，周围越来越虚、越来越暗。
 */
export function dormLaugh(c, abs, start, { she, qi, ya, phone, cup, laughs }) {
  const u = abs - start;
  const settle = easeOut(phase(u, 0, LAUGH_AT));
  const press = easeInOut(phase(u, LAUGH_AT, SNATCH_AT));
  const jolt = backOut(phase(u, SNATCH_AT, SNATCH_AT + 0.24));
  const shame = easeInOut(phase(u, HELD_AT, END_AT));
  const zoom = 1.05 - 0.05 * settle + 0.05 * press + 0.07 * jolt + 0.05 * shame;
  const rot = -0.01 * press - 0.025 * shame;
  /** 镜头对着她。depth 是离镜头多近：她是 1，越远的东西动得越少 */
  const view = (k, depth = 1) =>
    camera(k, ...SHE_AT, 1 + (zoom - 1) * depth, rot * depth, -14 * jolt * depth, 0);
  blurred(
    c,
    3,
    (k) => {
      view(k, 0.45);
      dormNight(k, abs);
    },
    "dorm room",
  );
  blurred(
    c,
    1.4 + 2.2 * shame,
    (k) => {
      view(k, 0.6);
      roommate(k, abs, u, ya, LAUGHING.ya);
      roommate(k, abs, u, qi, LAUGHING.qi);
    },
    "roommates",
  );
  c.save();
  view(c, 0.6);
  laughter(c, abs, u, laughs);
  c.restore();
  c.save();
  view(c);
  const phoneInFront = drawHer(c, abs, u, she, phone);
  c.restore();
  // 她的桌子在最前面，离镜头太近，是虚的
  blurred(
    c,
    2.5,
    (k) => {
      view(k, 1.2);
      dormNightDesk(k);
      cup(k, [CUP_AT[0] + 14, CUP_AT[1] + 20], [200, 290], (q) => drawCup(q, abs));
    },
    "her desk",
  );
  if (phoneInFront) {
    c.save();
    view(c);
    phoneInFront();
    c.restore();
  }
  const [x, y] = SHE_AT;
  const dark = c.createRadialGradient(x - 60, y + 60, 380, 540, 900, 1250);
  dark.addColorStop(0, "rgba(20,10,22,0)");
  dark.addColorStop(1, `rgba(20,10,22,${(0.55 + 0.25 * shame).toFixed(3)})`);
  c.fillStyle = dark;
  c.fillRect(-60, -60, W + 120, H + 120);
  bloom(c, 0.25);
}
