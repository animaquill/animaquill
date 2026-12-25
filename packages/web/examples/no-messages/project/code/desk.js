// 夜里他的书桌：一个人对着蜡烛过生日、点蜡烛许愿，都在这张桌子边。拿起手机时背后虚掉的房间也在这里。
import { bedroom, desk, fairyGlow } from "./bedroom.js";
import { cupcake, partyHorn } from "./birthday-things.js";
import {
  blit,
  blurred,
  bokehDisc,
  buffer,
  castShadow,
  cutOut,
  devScale,
  figureMask,
  flicker,
  glow,
  grade,
  H,
  hash,
  inkLine,
  lightShaft,
  motes,
  onFigure,
  rimLight,
  vgrad,
  W,
} from "./draw.js";
import { drawKid } from "./kid.js";
import { fillPanes } from "./light.js";
import { GREY } from "./look.js";
import { ARMS, armTo, lockScreen, phone, SH, SW } from "./phone.js";
import { carried } from "./stage.js";
import { idle } from "./timing.js";

/**
 * 手机背后虚成光斑的房间：墙上的灯串、窗外的月亮，楼下几点手机的光和一小片粉色的横幅。
 * alive 是 0 到 1：0 是灰的、暗的；1 是关掉飞行模式以后，灯暖起来，颜色也回来了。
 */
export function roomBehind(c, abs, alive) {
  c.save();
  c.globalCompositeOperation = "lighter";
  for (let i = 0; i < 11; i++) {
    const t = i / 10;
    const x = -80 + t * 1240,
      y = 250 + 230 * 4 * t * (1 - t) + Math.sin(idle(abs) * 0.6 + i) * 4;
    const tw = 0.8 + 0.2 * Math.sin(idle(abs) * 1.7 + i * 2.3);
    const col = alive > 0.5 ? (i % 4 === 2 ? "255,150,190" : "255,206,130") : "215,215,215";
    bokehDisc(
      c,
      x,
      y,
      (40 + 14 * hash(i * 2.2)) * (1 + 0.25 * alive),
      col,
      (0.1 + 0.22 * alive) * tw,
    );
  }
  glow(c, 960, 520, 420, `rgba(110,135,230,${(0.1 + 0.12 * alive).toFixed(3)})`);
  bokehDisc(c, 980, 460, 95, "225,232,255", 0.16 + 0.08 * alive);
  for (let i = 0; i < 7; i++) {
    const x = 800 + i * 34 + Math.sin(idle(abs) * 2 + i) * 4,
      y = 760 + (i % 2) * 16;
    bokehDisc(
      c,
      x,
      y,
      20 + 6 * hash(i * 4.1),
      alive > 0.5 ? "255,250,225" : "205,205,205",
      (0.16 + 0.3 * alive) * (0.7 + 0.3 * Math.sin(idle(abs) * 5 + i)),
    );
  }
  bokehDisc(c, 905, 800, 46, alive > 0.5 ? "255,120,175" : "190,190,190", 0.1 + 0.3 * alive);
  c.restore();
}

/** 烛光最亮的地方：火苗的中间 */
const FLAME = [390, 944];

/** 火柴要碰到的烛芯 */
const WICK = [392, 958];

/** 墙上的窗，和 bedroom 画的那扇对齐 */
const WINDOW = { x: 640, y: 300, w: 330, h: 400 };

/** 桌子后面那条边的高度 */
const DESK_Y = 1080;

/** 他坐在桌子后面，头的中心在这里 */
const HIS_HEAD = [600, 810];

/** 他有多大 */
const HIS_SIZE = 1.1;

/** 烛光朝着他脸上的这里照 */
const FACE = [600, 800];

/** 桌子挡住他胸口以下：露出来的到头的中心下面这么远 */
const HIS_DOWN = 245;

/** 他的手柄的中心 */
const hisMiddle = (he) => he.middle(HIS_HEAD, HIS_SIZE, HIS_DOWN);

/** 带蜡烛的纸杯蛋糕：杯口的中间、大小；手柄的中心和宽高 */
const CAKE = { at: [390, 1170], size: 0.8, middle: [390, 1090], box: [215, 375] };

/** 桌上斜放着的手机：中心、大小、斜多少；手柄的宽高 */
const PHONE = { at: [860, 1200], size: 0.2, turn: -0.32, box: [210, 300] };

/** 叼在嘴里的喇叭：嘴的位置，手柄的中心和宽高。0, 0 是他的头 */
const HORN = { mouth: [4, 104], middle: [112, 146], box: [250, 150] };

/** 手搭在桌上的位置 */
const HAND_ON_DESK = [-92, 396];

/** 他被挪开以后看得见全身，手垂在这里 */
const HAND_DOWN = [-120, 432];

/** 点蜡烛时，捏着火柴的手在哪里、火柴头离手多远、肘往哪边弯。单位和 drawKid 一样 */
const STRIKE = { hand: [-150, 100], tip: [-40, 38], bend: -1 };

/** 蜡烛挪近他的脸以后，手从旁边把火柴伸过去：火柴头在手的右上方 */
const TIP_ASIDE = [84, -34];

/** 他身上的一点（drawKid 的单位）在书桌上的哪里，他被挪开了也对 */
const fromHim = (c, he, [x, y]) =>
  carried(c, he, hisMiddle(he), [HIS_HEAD[0] + HIS_SIZE * x, HIS_HEAD[1] + HIS_SIZE * y]);

/** 反过来：书桌上的一点，从他身上量在哪里 */
function towardsHim(c, he, [x, y]) {
  const o = fromHim(c, he, [0, 0]),
    u = fromHim(c, he, [1, 0]),
    v = fromHim(c, he, [0, 1]);
  const [ux, uy, vx, vy] = [u[0] - o[0], u[1] - o[1], v[0] - o[0], v[1] - o[1]];
  const area = ux * vy - uy * vx;
  return [((x - o[0]) * vy - (y - o[1]) * vx) / area, ((y - o[1]) * ux - (x - o[0]) * uy) / area];
}

/** 点蜡烛时手和火柴头的位置，写法和 STRIKE 一样：蜡烛挪到哪里就伸向哪里。够不着，或者会被脸、桌子挡住，就是 null */
function strikeAt(c, he, cake) {
  if (!he.moved() && !cake.moved()) return STRIKE;
  const wick = carried(c, cake, CAKE.middle, WICK);
  if (wick[1] > DESK_Y) return null;
  const [x, y] = towardsHim(c, he, wick);
  for (const tip of [STRIKE.tip, TIP_ASIDE]) {
    const hand = [x - tip[0], y - tip[1]];
    for (const bend of [-1, 1]) if (armTo(ARMS[0], hand, bend)) return { hand, tip, bend };
  }
  return null;
}

/** 没拿火柴 */
const NO_MATCH = { reach: 0, flare: 0, spark: 0 };

/** 这一帧他的姿势、火苗在哪里、屋里有多亮。参数和 candlelitDesk 的一样 */
function deskNow(c, abs, things, now) {
  const { he, cake } = things;
  const { lit, match = NO_MATCH } = now;
  const strike = strikeAt(c, he, cake);
  const reach = strike ? match.reach : 0;
  const rest = he.moved() ? HAND_DOWN : HAND_ON_DESK;
  const { hand: target, tip, bend } = strike ?? { ...STRIKE, hand: rest };
  const hand = [rest[0] + (target[0] - rest[0]) * reach, rest[1] + (target[1] - rest[1]) * reach];
  const matchHead = [hand[0] + tip[0], hand[1] + tip[1]];
  const pose = he.mood({
    body: he.moved() ? "full" : "bust",
    arms: he.moved() ? "down" : "table",
    hat: true,
    look: [-0.55, 0.7],
    tilt: -0.05,
    headY: Math.sin(idle(abs) * 1.6) * 3,
    ...now.kid,
  });
  if (reach > 0) Object.assign(pose, { handL: hand, bendL: bend });
  if (reach > 0.4) pose.shapeL = "hold";
  if (reach > 0.2) pose.grip = (k) => inkLine(k, [hand, matchHead], 2301, 4, "#d8b07a");
  // 屋里的光从火苗来，火柴划着的一瞬间从火柴头来
  const wick = carried(c, cake, CAKE.middle, WICK);
  const flame = carried(c, cake, CAKE.middle, FLAME);
  const struck = strike ? fromHim(c, he, matchHead) : wick;
  const flare = match.flare > 0.001 ? match.flare : 0;
  const light = Math.max(lit, flare);
  return {
    dark: 0.86,
    blur: 0,
    phoneOn: 1,
    time: "",
    smoke: 0,
    ...now,
    ...things,
    abs,
    pose,
    wick,
    spark: match.spark,
    source: flare > lit ? struck : flame,
    light,
    far: 1050 * (0.6 + 0.4 * light),
  };
}

/** 叼在他嘴里的喇叭，跟着他的头动 */
function hisHorn(c, { he, horn, blown, pose, abs }) {
  const draw = (k) => {
    k.save();
    k.translate(HIS_HEAD[0], HIS_HEAD[1]);
    k.scale(HIS_SIZE, HIS_SIZE);
    k.translate(pose.headX ?? 0, pose.headY ?? 0);
    k.rotate(pose.tilt ?? 0);
    horn(k, HORN.middle, HORN.box, (h) => partyHorn(h, ...HORN.mouth, blown.u, blown.droop, abs));
    k.restore();
  };
  he(c, HIS_HEAD, HIS_SIZE, draw, HIS_DOWN, 850);
}

/** 他和嘴里的喇叭 */
function him(c, now, withHorn = true) {
  const draw = (k) => drawKid(k, HIS_HEAD[0], HIS_HEAD[1], HIS_SIZE, now.pose);
  now.he(c, HIS_HEAD, HIS_SIZE, draw, HIS_DOWN, 850);
  if (now.horn && withHorn) hisHorn(c, now);
}

/** 纸杯蛋糕和蜡烛，不带火苗。灯从正上方来，纸杯的上沿和底下是暗的 */
function cakeBody(ctx, { cake, abs, lit }) {
  cake(ctx, CAKE.middle, CAKE.box, (c) => {
    cupcake(c, CAKE.at[0], CAKE.at[1], CAKE.size, abs, lit, 0, 1, "body");
    c.save();
    c.translate(CAKE.at[0], CAKE.at[1]);
    c.scale(CAKE.size, CAKE.size);
    c.beginPath();
    c.moveTo(-110, -10);
    c.lineTo(110, -10);
    c.lineTo(84, 130);
    c.lineTo(-84, 130);
    c.closePath();
    c.clip();
    c.fillStyle = vgrad(c, -10, 130, [
      [0, "rgba(30,12,18,0.5)"],
      [0.28, "rgba(30,12,18,0)"],
      [0.55, "rgba(30,12,18,0)"],
      [1, "rgba(30,12,18,0.42)"],
    ]);
    c.fillRect(-120, -20, 240, 160);
    c.restore();
  });
}

/** 桌上的手机，锁着屏。屏幕还没亮起来时是黑的 */
function phoneOnDesk(ctx, { phone: hisPhone, phoneOn, time }) {
  hisPhone(ctx, PHONE.at, PHONE.box, (c) =>
    phone(c, PHONE.at[0], PHONE.at[1], PHONE.size, PHONE.turn, (p) => {
      lockScreen(p, { time, airplane: true });
      if (phoneOn < 1) {
        p.fillStyle = `rgba(0,0,0,${1 - phoneOn})`;
        p.fillRect(0, 0, SW, SH);
      }
    }),
  );
}

/** 蛋糕和手机落在桌上的影子 */
function deskShadows(ctx, { cake, phone: hisPhone }) {
  cake(ctx, CAKE.middle, CAKE.box, (c) => {
    c.save();
    c.translate(392, 1274);
    c.scale(1, 0.18);
    glow(c, 0, 0, 140, "rgba(6,4,2,0.6)");
    c.restore();
  });
  hisPhone(ctx, PHONE.at, PHONE.box, (c) => {
    c.save();
    c.filter = `blur(${(7 * devScale(c)).toFixed(1)}px)`;
    c.translate(884, 1216);
    c.rotate(PHONE.turn);
    c.fillStyle = "rgba(4,3,2,0.5)";
    c.beginPath();
    c.roundRect(-64, -132, 128, 264, 18);
    c.fill();
    c.restore();
  });
}

/** 挪到他身前的蛋糕、手机：照在他身上的光不能画到它们上面 */
function movedInFront(c, now) {
  if (now.cake.moved()) cakeBody(c, now);
  if (now.phone.moved()) phoneOnDesk(c, now);
}

/** 离火苗越远越暗；灭了以后全黑下来 */
function darkness(ctx, { source: [x, y], light, far, dark }) {
  if (light > 0.01) {
    const g = ctx.createRadialGradient(x, y, far * 0.12, x, y, far);
    g.addColorStop(0, "rgba(4,5,16,0)");
    g.addColorStop(0.3, `rgba(4,5,16,${(dark * 0.24).toFixed(3)})`);
    g.addColorStop(0.62, `rgba(4,5,16,${(dark * 0.74).toFixed(3)})`);
    g.addColorStop(1, `rgba(4,5,16,${dark})`);
    ctx.fillStyle = g;
  } else ctx.fillStyle = `rgba(3,4,12,${dark})`;
  ctx.fillRect(-60, -60, W + 120, H + 120);
  // 桌子靠我们这边，烛光照不到
  ctx.fillStyle = vgrad(ctx, 1290, 1600, [
    [0, "rgba(4,5,14,0)"],
    [1, "rgba(4,5,14,0.6)"],
  ]);
  ctx.fillRect(-60, 1290, W + 120, H - 1230);
}

/** 月光把窗格印在桌面上 */
const deskPanes = (ctx) =>
  blurred(
    ctx,
    5,
    (c) => {
      c.fillStyle = vgrad(c, 1090, 1300, [
        [0, "rgba(165,185,255,0.16)"],
        [1, "rgba(165,185,255,0.07)"],
      ]);
      fillPanes(c, [
        [600, 1094],
        [905, 1090],
        [850, 1292],
        [470, 1300],
      ]);
    },
    "panes",
    1,
    "lighter",
  );

/** 房间、他、书桌和桌上的东西，暗下来的屋子，还有本来就亮着的：灯串、月亮、手机屏幕 */
function deskScene(ctx, now) {
  const { abs, blur, light, horn, phoneOn, smoke } = now;
  const room = (c) => bedroom(c, abs, 1, 1);
  if (blur > 0.3) blurred(ctx, blur, room, "deskRoom");
  else room(ctx);
  // 喇叭从嘴里拿开以后，放在最前面
  const inMouth = !horn?.moved();
  const drawHim = (c) => him(c, now, inMouth);
  drawHim(ctx);
  // 他背着火苗的那一侧是暗的
  const m = figureMask(ctx, drawHim, "deskKid");
  const shade = (c) => {
    const g = c.createLinearGradient(480, 900, 800, 660);
    g.addColorStop(0, "rgba(8,10,28,0)");
    g.addColorStop(1, `rgba(8,10,28,${(0.2 + 0.4 * light).toFixed(3)})`);
    c.fillStyle = g;
    c.fillRect(-1000, -1000, W + 2000, H + 2000);
  };
  onFigure(ctx, m, (c) => now.he(c, HIS_HEAD, HIS_SIZE, shade, HIS_DOWN));
  desk(ctx, DESK_Y);
  deskShadows(ctx, now);
  cakeBody(ctx, now);
  phoneOnDesk(ctx, now);
  if (!inMouth) hisHorn(ctx, now);
  darkness(ctx, now);
  // 灯串是灯，不会跟着暗下去；挡在它前面的他和东西把它遮住
  const lights = buffer(ctx, "deskFairy");
  fairyGlow(lights, abs, blur, 0.45 + 0.55 * light);
  lights.save();
  lights.setTransform(1, 0, 0, 1, 0, 0);
  lights.globalCompositeOperation = "destination-out";
  lights.drawImage(m.canvas, 0, 0);
  lights.restore();
  cutOut(lights, (c) => movedInFront(c, now));
  blit(ctx, lights, "lighter");
  deskPanes(ctx);
  // 月亮和窗玻璃
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  glow(ctx, 870, 390, 300, "rgba(190,205,255,0.14)");
  glow(ctx, 870, 390, 70, "rgba(255,250,225,0.35)");
  ctx.fillStyle = "rgba(120,140,220,0.07)";
  ctx.fillRect(WINDOW.x, WINDOW.y, WINDOW.w, WINDOW.h);
  ctx.restore();
  if (smoke > 0 && smoke < 1 && now.lit < 0.01)
    now.cake(ctx, CAKE.middle, CAKE.box, (c) => smokeWisp(c, 390, 970, smoke, abs));
  // 手机屏幕照亮它周围的桌面
  if (phoneOn > 0.01)
    now.phone(ctx, PHONE.at, PHONE.box, (c) => {
      c.save();
      c.globalCompositeOperation = "lighter";
      c.translate(860, 1205);
      c.scale(1, 0.55);
      glow(c, 0, 0, 230, "rgba(150,170,255,0.12)", phoneOn);
      c.restore();
    });
}

/** 从窗口斜着落进屋里的月光，里面有灰尘在飘 */
function moonShaft(ctx, abs) {
  const { x, y, w, h } = WINDOW;
  lightShaft(
    ctx,
    [
      [x + 10, y + h - 20],
      [x + w, y + h - 20],
      [x + w - 110, H + 60],
      [x - 330, H + 60],
    ],
    810,
    y + h,
    560,
    1650,
    "150,175,255",
    0.13,
    30,
    "shaft",
  );
  motes(ctx, abs, 760, 1080, 210, 300, 10, 77, "205,220,255", 0.6, 2.2);
}

/** 他被烛光投到墙上的影子：在他右上方，比他大，跟着火苗抖。不落在窗玻璃上，也不落在桌上 */
function hisShadow(ctx, now, flick, mask) {
  const { x, y, w, h } = WINDOW;
  const onWall = (c) => {
    c.beginPath();
    c.rect(-200, -200, W + 400, DESK_Y - 4 + 200);
    c.rect(x + 4, y + 4, w - 8, h - 8);
    c.clip("evenodd");
  };
  // 挪开的他要连同挪动一起放大，影子才接得上，所以从 mask 里取他现在的样子
  const still = !now.he.moved() && !now.horn?.moved();
  const shape = (c) => {
    if (still) return him(c, now);
    c.setTransform(c.getTransform().multiply(ctx.getTransform().inverse()));
    c.drawImage(mask.canvas, 0, 0);
  };
  // 影子不落在他自己身上，也不落在挪到他身前的东西上
  let clear = mask;
  if (now.cake.moved() || now.phone.moved())
    clear = figureMask(
      ctx,
      (c) => {
        him(c, now);
        movedInFront(c, now);
      },
      "deskFront",
    );
  const size = 1.5 + 0.4 * (flick - 1);
  castShadow(ctx, now.source, size, shape, "#03040b", 9, 0.62 * now.light, onWall, clear);
}

/** 火苗、它的光晕，光里的灰尘，还有落在桌面上的光和倒影 */
function candleGlow(ctx, now, flick) {
  const { abs, lit, light } = now;
  const [x, y] = now.source;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.translate(x, 1300);
  ctx.scale(1, 0.3);
  glow(ctx, 0, 0, 540, `rgba(255,160,70,${(0.2 * flick).toFixed(3)})`, light);
  ctx.restore();
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.translate(x, 1530);
  ctx.scale(0.16, 1);
  glow(ctx, 0, 0, 280, `rgba(255,185,100,${(0.3 * flick).toFixed(3)})`, light);
  ctx.restore();
  if (lit > 0.01)
    now.cake(ctx, CAKE.middle, CAKE.box, (c) =>
      cupcake(c, CAKE.at[0], CAKE.at[1], CAKE.size, abs, lit, 0, 1, "flame"),
    );
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  glow(ctx, x, y, 110, `rgba(255,236,190,${(0.4 * flick).toFixed(3)})`, light);
  glow(ctx, x, y, 340, `rgba(255,170,80,${(0.16 * flick).toFixed(3)})`, light);
  ctx.translate(x, y);
  ctx.scale(1, 0.05);
  glow(ctx, 0, 0, 460, `rgba(255,190,120,${(0.22 * flick).toFixed(3)})`, light);
  ctx.restore();
  motes(ctx, abs, x + 60, y - 120, 360, 320, 16, 41, "255,215,160", 0.8 * light, 2.6);
}

/** 刚吹灭，烛芯还红着一小会儿 */
function ember(ctx, { cake, abs, smoke }) {
  const k = 1 - smoke / 0.4;
  cake(ctx, CAKE.middle, CAKE.box, (c) => {
    c.save();
    c.globalCompositeOperation = "lighter";
    glow(c, 390, 972, 46, "rgba(255,120,50,0.35)", k);
    glow(c, 390, 972, 9, "rgba(255,170,90,1)", k * (0.8 + 0.2 * Math.sin(idle(abs) * 30)));
    c.restore();
  });
}

/** 屋里的光：影子发蓝，烛光是暖的，照在他的脸上，把他的影子投到墙上；月亮从背后给他勾一道冷边 */
function deskLight(ctx, now) {
  const { abs, light, far, smoke } = now;
  const [x, y] = now.source;
  const flick = flicker(abs);
  ctx.save();
  ctx.globalCompositeOperation = "soft-light";
  const blue = ctx.createRadialGradient(x, y, 160 * (0.4 + 0.6 * light), x, y, 980);
  blue.addColorStop(0, "rgba(30,55,130,0)");
  blue.addColorStop(1, "rgba(30,55,130,0.6)");
  ctx.fillStyle = light > 0.01 ? blue : "rgba(30,55,130,0.6)";
  ctx.fillRect(-60, -60, W + 120, H + 120);
  ctx.restore();
  moonShaft(ctx, abs);
  const m = figureMask(ctx, (c) => him(c, now), "deskKid");
  // 他身上的光到桌边为止：桌子和桌上的东西在他前面
  const inFront = (c) => {
    c.beginPath();
    c.moveTo(-60, DESK_Y + 2);
    c.lineTo(W + 60, DESK_Y - 8);
    c.lineTo(W + 60, H + 60);
    c.lineTo(-60, H + 60);
    c.closePath();
    c.fill();
    movedInFront(c, now);
  };
  if (light > 0.01) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    glow(ctx, x, y, far * 0.72, `rgba(255,160,70,${(0.2 * flick).toFixed(3)})`, light);
    ctx.restore();
    const warm = (c) => glow(c, x, y, 600, `rgba(255,168,88,${(0.62 * flick).toFixed(3)})`);
    onFigure(ctx, m, warm, "screen", light, inFront);
    hisShadow(ctx, now, flick, m);
    // 朝着火苗的一边勾一道暖边
    const [faceX, faceY] = carried(ctx, now.he, hisMiddle(now.he), FACE);
    const edge = 0.5 * light * flick;
    const reach = [x, y, 560];
    const color = "rgb(255,196,120)";
    rimLight(ctx, m, x - faceX, y - faceY, 4.5, color, edge, "lighter", 6, inFront, reach);
  }
  const cold = 0.1 + 0.2 * light;
  const moon = [880, 420, 760];
  rimLight(ctx, m, 0.55, -0.85, 4, "rgb(185,205,255)", cold, "lighter", 6, inFront, moon);
  if (light > 0.01) candleGlow(ctx, now, flick);
  if (now.lit < 0.01 && smoke > 0 && smoke < 0.4) ember(ctx, now);
  if (now.spark > 0) glow(ctx, now.wick[0], now.wick[1], 260, "rgba(255,200,120,0.9)", now.spark);
}

/**
 * 烛光下的书桌和坐在后面的他。烛光是暖的，别的都灰着。先把镜头摆好再调用。
 * things 是场景里能拖的东西 { he, cake, phone, horn }，没有喇叭就不给 horn。now 是这一刻的样子：
 *   kid      他的表情和帽子，和 drawKid 的一样
 *   lit      蜡烛烧得多旺，0 到 1
 *   dark     烛光照不到的地方有多暗，0 到 1
 *   blur     背后的房间虚多少
 *   time     手机上的时间；phoneOn 是屏幕有多亮，0 到 1
 *   blown    喇叭 { u: 吹出来多长, droop: 垂下去多少 }，都是 0 到 1
 *   match    火柴 { reach: 手伸出去多少, flare: 照亮屋子多少, spark: 烛芯上的光有多亮 }，都是 0 到 1
 *   smoke    吹灭以后的烟飘到哪了，0 到 1
 */
export function candlelitDesk(ctx, abs, things, now) {
  const frame = deskNow(ctx, abs, things, now);
  grade(ctx, GREY, (c) => deskScene(c, frame));
  deskLight(ctx, frame);
}

/** 蜡烛灭了以后的烟：从 (x, y) 升起来，左右飘着卷开，越来越淡。t 是 0 到 1 */
function smokeWisp(ctx, x, y, t, abs) {
  const fade = Math.sin(Math.PI * Math.min(1, t * 1.15)) * (1 - t);
  if (fade <= 0.01) return;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (let strand = 0; strand < 2; strand++) {
    const pts = [];
    const rise = 0.55 + 0.9 * t;
    for (let k = 0; k <= 12; k++) {
      const h = k * 34 * rise;
      const sway =
        Math.sin(k * 0.75 + idle(abs) * 2.4 + strand * 1.9) * (3 + k * 4.2) * (0.4 + t) +
        (strand ? 10 : -4) * (k / 12) * t * 3;
      pts.push([x + sway, y - h]);
    }
    const path = () => {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let k = 1; k < pts.length - 1; k++) {
        const mx = (pts[k][0] + pts[k + 1][0]) / 2,
          my = (pts[k][1] + pts[k + 1][1]) / 2;
        ctx.quadraticCurveTo(pts[k][0], pts[k][1], mx, my);
      }
    };
    for (const [w, a] of [
      [14, 0.06],
      [7, 0.12],
      [2.5, 0.28],
    ]) {
      const g = ctx.createLinearGradient(x, y, x, y - 12 * 34 * rise);
      g.addColorStop(0, `rgba(215,222,240,${(a * fade).toFixed(3)})`);
      g.addColorStop(0.6, `rgba(215,222,240,${(a * fade * 0.7).toFixed(3)})`);
      g.addColorStop(1, "rgba(215,222,240,0)");
      ctx.strokeStyle = g;
      ctx.lineWidth = w * (1 + 1.5 * t) * (strand ? 0.7 : 1);
      path();
      ctx.stroke();
    }
  }
  ctx.restore();
}
