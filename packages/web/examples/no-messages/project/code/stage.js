// 每个场景的底座：一张竖屏画布、片子用的字体、这个镜头在全片里的时间，还有画面上能拖的人和东西。
import { H, openFrame, rootScale, W } from "./draw.js";

/** 画布上写字之前，字体要先到。 */
await Promise.all(
  [
    '400 20px "Gochi Hand"',
    '400 20px "Permanent Marker"',
    '400 20px "Long Cang"',
    '400 20px "Ma Shan Zheng"',
    '400 20px "ZCOOL KuaiLe"',
    '400 20px "Noto Sans SC"',
    '700 20px "Noto Sans SC"',
  ].map((font) => document.fonts.load(font, "a字")),
);

/** 每一帧开始时，先忘掉上一帧东西在哪里。 */
const forget = [];

const FPS = 30;

/** 剧情时刻之后的第一帧，片段从这一帧开始。 */
const frameAt = (time) => Math.ceil(time * FPS - 1e-6) / FPS;

/** 片段的第 0 秒是全片的第几秒。 */
let begun = 0;

/**
 * 这个镜头什么时候切走，按全片的秒：原来在第 at 秒，片段拉长、剪短了，就跟着片段的结尾挪。
 * 往下甩、变白、变黑这样的收尾从它倒着数，就总在结尾，不会演到一半甩一下。
 */
export const cutAt = (at) => at + Math.round((begun + aq.duration - frameAt(at)) * FPS) / FPS;

/** 画布的正中离左上角多远，按画东西用的单位。能拖的东西，位置从正中算起。 */
let middle = [W / 2, H / 2];

/**
 * 画一个镜头。draw 里的 abs 是全片的时间（秒），和 timing.js 里的剧情时刻对得上：片段在时间轴上挪到哪里，
 * 演的都是全片从 from 开始的那一段。画面按 1080 × 1920 画，左上角是 0, 0。
 */
export function stage(from, draw) {
  show(from, draw, (canvas) => [canvas.width / W, 0, 0]);
}

/**
 * 画一样小东西，比如一颗爱心、一个箭头。0, 0 在它的正中，大小照旧按 1080 × 1920 的画面算。片段比它大一圈就够，
 * 放在画面哪里、多大，在时间轴上改：片段不铺满画面，在编辑器里点别的地方，还点得到下面的人。
 */
export function piece(from, draw) {
  show(from, draw, (canvas) => [aq.view.pixelRatio, canvas.width / 2, canvas.height / 2]);
}

/** place 说画东西的一个单位是几个像素，0, 0 在画布的哪里 */
function show(from, draw, place) {
  const { width, height, pixelRatio } = aq.view;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
  document.body.append(canvas);
  const ctx = canvas.getContext("2d");
  const [scale, left, top] = place(canvas);
  middle = [canvas.width / 2 / scale, canvas.height / 2 / scale];
  // 多出来的一丁点（百万分之一秒）让正好落在整帧上的时间不会算少一帧：抖动、老胶片的划痕按帧号取随机数，
  // 片段挪到哪里，同一帧都是同一张画面。
  begun = frameAt(from);
  const start = begun + 1e-6;
  aq.frame((seconds) => {
    const abs = start + seconds;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(scale, 0, 0, scale, left, top);
    openFrame(scale, abs);
    for (const each of forget) each();
    drawn = 0;
    ctx.save();
    draw(ctx, abs);
    ctx.restore();
  });
}

/** 比画面大的东西，框离画面的边这么远：角上的手柄才好点。 */
const EDGE = 24;

/** 露在画面里的部分至少这么宽、这么高，才有框和手柄。 */
const LEAST = 24;

/** 两个框 [左, 上, 右, 下] 重叠的那一块 */
const overlap = (a, b) => [
  Math.max(a[0], b[0]),
  Math.max(a[1], b[1]),
  Math.min(a[2], b[2]),
  Math.min(a[3], b[3]),
];

/**
 * 一样东西的框 [左, 上, 右, 下]，从画面正中算起，只留看得见的那部分：在画面里，也在 hole 里（有的话）。
 * 整个看不见就没有；是人把它拖到外面去的（away），照样给，还能拖回来。
 */
function inPicture(whole, hole, away) {
  const [right, bottom] = middle.map((half) => half - EDGE);
  const seen = overlap(whole, [-right, -bottom, right, bottom]);
  const shown = hole ? overlap(seen, hole) : seen;
  if (shown[2] - shown[0] >= LEAST && shown[3] - shown[1] >= LEAST) return shown;
  return away ? whole : undefined;
}

/** 现在画的东西只从这一块看得见（through），从画面正中算起。没有就是整个画面。 */
let opening;

/**
 * draw 画的东西只从 [左, 上, 右, 下] 这一块看得见，比如手机屏幕、镜子、窗户：手柄的框也只套这一块里的。
 * area 不给，就是整个被挡住了，点不到。只管手柄，画面要另外用 ctx.clip() 切。
 */
export function through(ctx, area, draw) {
  let hole = [0, 0, 0, 0];
  if (area) {
    const [left, top, right, bottom] = area;
    const unit = rootScale();
    const view = ctx.getTransform();
    const corners = [
      [left, top],
      [right, top],
      [left, bottom],
      [right, bottom],
    ].map(([x, y]) => view.transformPoint({ x, y }));
    const xs = corners.map(({ x }) => x / unit - middle[0]),
      ys = corners.map(({ y }) => y / unit - middle[1]);
    hole = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }
  const before = opening;
  opening = before ? overlap(before, hole) : hole;
  draw();
  opening = before;
}

/** 这一帧已经画了几样能拖的东西。后画的在前面：两个人叠在一起，点到的是前面那个。 */
let drawn = 0;

/** 正在画影子、光，或者先量位置（aside），不算画过 */
let apart = false;

/** draw 里是影子、它发出的光，或者只是先量一量东西在哪里：不算画过它们，框和前后都看真画的那一次。 */
export function aside(draw) {
  const before = apart;
  apart = true;
  draw();
  apart = before;
}

/** 框的四个角里离 [x, y] 最远的一个，一样远就要右下角：拉着它缩放最稳。 */
function farCorner([left, top, right, bottom], [x, y]) {
  let best = [right, bottom];
  for (const each of [
    [left, bottom],
    [right, top],
    [left, top],
  ])
    if (Math.hypot(each[0] - x, each[1] - y) > Math.hypot(best[0] - x, best[1] - y) + 1)
      best = each;
  return best;
}

/**
 * 画面上能单独挪的东西。选中片段，在预览里拖它、缩放、转动，也能打关键帧；不动它，画面和原来一样。
 * 返回的函数把 draw 画的东西放到挪过以后的地方：
 *   const phone = actor("phone", "手机");
 *   phone(ctx, [540, 960], [420, 860], (c) => drawPhone(c, 540, 960));
 * 中间两个是它的中心和宽高，用画它时的坐标：镜头推拉时手柄跟着它走，比画面大也照实写，框只套露在画面里的那部分。
 * 中心不在正中的，宽高写成从中心算起的 [左, 上, 右, 下]。
 * 一帧里可以调用几次（人、影子、贴在他身上的东西），一起挪；手柄放在第一次的地方。more 是它自己的别的属性，现在的值用 phone.value("名字") 读。
 * phone.moved() 说它有没有被挪开、缩放或转过：平时被挡住不用画的，这时才画。
 * round 给圆的东西（人、气球、杯子蛋糕）：框的四个角是空的，点那里点到的是它后面的。
 * sparse 给稀稀拉拉的一片（飘着的心、笑声）：框里多半是空的，和别的东西叠着时，先点到别的。
 * within 给只能在一个框里挪的东西：within(原来的中心, 想去的中心, [宽, 高]) 返回最远能到的中心，
 * 都是画布上的坐标。再往外拖，它和手柄都停在那里。现成的有红笔改字（scenes/red-pen）的红笔字。
 */
export function actor(id, name, more = {}, { round, sparse, within } = {}) {
  let seen; // 这一帧它的中心（x、y）、框（box，从中心算起）、从哪一块看得见（hole）、第几个画的（order）。
  forget.push(() => (seen = undefined));
  /** 挪到框外面去的，拉回框里。v 是它的几个属性 */
  const keepIn = (v) => {
    if (!within || !seen) return v;
    const home = [seen.x + middle[0], seen.y + middle[1]];
    const [left, top, right, bottom] = seen.box;
    const size = [(right - left) * v.scale, (bottom - top) * v.scale];
    const [x, y] = within(home, [home[0] + v.x, home[1] + v.y], size);
    return { ...v, x: x - home[0], y: y - home[1] };
  };
  /** 它的中心现在离画面正中多远。v 是它的几个属性 */
  const centerOf = (v) => {
    const { x, y } = keepIn(v);
    return [seen.x + x, seen.y + y];
  };
  /** 它现在看得见的框。这一帧没画它，就没有框和手柄 */
  const frameOf = (v) => {
    if (!seen?.order) return undefined;
    const [x, y] = centerOf(v);
    const [left, top, right, bottom] = seen.box.map((each) => each * v.scale);
    const whole = [x + left, y + top, x + right, y + bottom];
    return inPicture(whole, seen.hole, v.x !== 0 || v.y !== 0);
  };
  const object = aq.object(id, {
    name,
    properties: {
      ...more,
      x: { type: "number", name: "左右", unit: "world", default: 0 },
      y: { type: "number", name: "上下", unit: "world", default: 0 },
      scale: { type: "number", name: "大小", unit: "ratio", default: 1, min: 0.1, max: 6 },
      rotation: { type: "angle", name: "旋转", default: 0 },
    },
    zIndex: () => (seen?.order ?? 0) - (sparse ? 1000 : 0), // 稀稀拉拉的排到最后面
    bounds: (v) => {
      const frame = frameOf(v);
      if (!frame) return undefined;
      const [width, height] = [frame[2] - frame[0], frame[3] - frame[1]];
      return [frame[0], frame[1], width, height, round ? Math.min(width, height) / 2 : 0];
    },
    handles: (v) => {
      const frame = frameOf(v);
      if (!frame) return [];
      const at = [(frame[0] + frame[2]) / 2, (frame[1] + frame[3]) / 2];
      const radius = Math.min(frame[2] - frame[0], frame[3] - frame[1]) / 3;
      const center = centerOf(v);
      return [
        { kind: "move", id: "move", at, bind: { x: "x", y: "y" } },
        { kind: "rotate", id: "turn", at, radius, bind: "rotation" },
        { kind: "scale", id: "size", at: farCorner(frame, center), center, bind: "scale" },
      ];
    },
  });
  const moved = () => {
    const { x, y, scale, rotation } = object.at();
    return x !== 0 || y !== 0 || scale !== 1 || rotation !== 0;
  };
  const put = (ctx, [cx, cy], size, draw) => {
    const unit = rootScale();
    const view = ctx.getTransform();
    const at = view.transformPoint({ x: cx, y: cy });
    const zoom = Math.hypot(view.a, view.b) / unit;
    const [width, height] = size;
    const box = (size.length === 4 ? size : [-width / 2, -height / 2, width / 2, height / 2]).map(
      (each) => each * zoom,
    );
    seen ??= { x: at.x / unit - middle[0], y: at.y / unit - middle[1], box };
    // 淡得快看不见的，也不算画了
    if (!apart && !seen.order && ctx.globalAlpha > 0.15)
      Object.assign(seen, { box, hole: opening, order: ++drawn });
    if (!moved()) {
      draw(ctx);
      return;
    }
    const { x, y, scale, rotation } = keepIn(object.at());
    // 在画面上挪，不在镜头里挪：指针走多远，它就走多远。几次都绕同一个中心转。
    const [px, py] = [(seen.x + middle[0]) * unit, (seen.y + middle[1]) * unit];
    ctx.save();
    ctx.setTransform(
      new DOMMatrix()
        .translate(px + x * unit, py + y * unit)
        .rotate(rotation)
        .scale(scale)
        .translate(-px, -py)
        .multiply(view),
    );
    draw(ctx);
    ctx.restore();
  };
  put.value = (key) => keepIn(object.at())[key];
  put.moved = moved;
  return put;
}

/**
 * 一样东西（actor）拖开、缩小、转动以后，原来在它上面 point 的一点跟到了哪里：握着手机的手、从字上拉出来的箭头用。
 * at 是它的中心，at 和 point 的一个单位在 ctx 里是 s。没动过，就是 point 自己。
 */
export function carried(ctx, thing, at, point, s = 1) {
  if (!thing.moved()) return point;
  const [x, y, scale, rotation] = ["x", "y", "scale", "rotation"].map(thing.value);
  const back = ctx.getTransform().inverse();
  const unit = rootScale() / s;
  const turn = (rotation * Math.PI) / 180;
  const dx = (point[0] - at[0]) * scale,
    dy = (point[1] - at[1]) * scale;
  return [
    at[0] + (back.a * x + back.c * y) * unit + dx * Math.cos(turn) - dy * Math.sin(turn),
    at[1] + (back.b * x + back.d * y) * unit + dx * Math.sin(turn) + dy * Math.cos(turn),
  ];
}

/** 能选的表情，换掉这一刻的眼睛、眉毛和嘴；不哭的那几种，眼泪也收住。“按剧情”是镜头里演的那样。 */
const MOODS = {
  按剧情: {},
  平静: { eyes: "open", brows: "flat", mouth: "flat", tears: 0 },
  开心: { eyes: "happy", brows: "up", mouth: "smile", tears: 0 },
  大笑: { eyes: "happy", brows: "up", mouth: "laugh", tears: 0 },
  惊讶: { eyes: "wide", brows: "up", mouth: "o", tears: 0 },
  难过: { eyes: "sad", brows: "sad", mouth: "frown" },
  想哭: { eyes: "teary", brows: "worried", mouth: "wobble" },
  生气: { eyes: "angry", brows: "angry", mouth: "flat", tears: 0 },
  犯困: { eyes: "sleepy", brows: "flat", mouth: "flat", tears: 0 },
  闭眼: { eyes: "shut", brows: "flat", mouth: "flat", tears: 0 },
};

/** 他的身形：从头的中心往左、往上、往右各到多远，单位和 drawKid 一样。戴上兜帽、派对帽就高一些 */
const FIGURES = { plain: [-210, -200, 210], hood: [-210, -260, 210], hat: [-210, -360, 210] };

/**
 * 画面上的一个人：能挪、能缩放、能转，还能换表情。at 是头的中心，s 是 drawKid 的大小：
 *   const he = person("he", "他");
 *   he(ctx, [540, 900], 2.3, (c) => drawKid(c, 540, 900, 2.3, he.mood(pose)));
 * 在这个镜头里一直戴着派对帽，写 person("he", "他", { wears: "hat" })；戴着兜帽，写 "hood"。
 * box 是他的框，要把他整个框住：在预览里点到框里，才点得到他。从头的中心量，单位和 drawKid 一样。写一个数，
 * 就是框到头下面多远：只看见头 170，半身 480，站着的全身 850。张开胳膊、戴着帽子的，四边都写：[左, 上, 右, 下]。
 * 平时腿被挡住、挪开以后才画出来的，feet 写挪开以后框到头下面多远。
 */
export function person(id, name, { wears = "plain" } = {}) {
  const mood = { type: "choice", name: "表情", options: Object.keys(MOODS), default: "按剧情" };
  const put = actor(id, name, { mood }, { round: true });
  /** 框的四边：[左, 上, 右, 下] */
  const sides = (box) => (Array.isArray(box) ? box : [...FIGURES[wears], box]);
  /** 缩放和转动绕着的地方，从头的中心往下多远：身子的正中，举起手来也不变 */
  const halfway = (box) => (Math.max(FIGURES[wears][1], sides(box)[1]) + sides(box)[3]) / 2;
  const here = (ctx, [x, y], s, draw, box = 480, feet = undefined) => {
    const half = halfway(box);
    const [left, top, right, bottom] = sides(box);
    const foot = put.moved() ? (feet ?? bottom) : bottom;
    const size = [left, top - half, right, foot - half].map((each) => each * s);
    put(ctx, [x, y + half * s], size, draw);
  };
  /** 缩放和转动绕着的地方在哪里。写法和画他的时候一样 */
  here.middle = ([x, y], s, box = 480) => [x, y + halfway(box) * s];
  here.value = put.value;
  here.moved = put.moved;
  here.mood = (pose) => ({ ...pose, ...MOODS[put.value("mood")] });
  return here;
}
