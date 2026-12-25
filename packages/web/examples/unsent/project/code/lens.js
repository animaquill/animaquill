// 镜头：把手机摆进画面、对准屏幕上的一点、甩过去、震一下、暗角，还有让人留意手机上某处的光圈。
import { H, hash, W } from "./draw.js";
import { clamp } from "./math.js";
import { phone, phoneButtons, phoneHalo, SH, SW } from "./phone.js";

/** 摆在 p 的手机连外框的中心和宽高，给 actor 用：phone(ctx, ...phoneBox(p), (c) => drawPhone(c, abs, p, …))。 */
export const phoneBox = ({ cx, cy, s }) => [
  [cx, cy],
  [(SW + 52) * s, (SH + 52) * s],
];

/**
 * 正对着我们的一部手机，连它照亮的一圈和按在屏幕上的手指。p 是 { cx, cy, s, rot }：中心、大小、转多少弧度。
 * screen 画屏幕里的东西，坐标是屏幕的 600 × 1280。o 里都可以不写：
 *   thumbs   按着屏幕的手指，每个是 { x, y, touch }，见 touchDot
 *   buzz     0 到 1，震得多厉害
 *   buttons  0 到 1，电源键按下去多少
 *   halo     照亮四周的光有多强，默认 1；haloRgb 是光的颜色，"r,g,b"
 *   glare    玻璃上那道斜的反光往右挪多少
 */
export function drawPhone(c, abs, p, screen, o = {}) {
  const buzz = clamp(o.buzz ?? 0);
  const step = Math.floor(abs * 40);
  const jx = buzz > 0 ? (hash(step * 1.3) - 0.5) * 12 * buzz : 0;
  const jr = buzz > 0 ? (hash(step * 2.7) - 0.5) * 0.03 * buzz : 0;
  const rot = (p.rot ?? 0) + jr;
  const cx = p.cx + jx;
  if ((o.halo ?? 1) > 0) phoneHalo(c, cx, p.cy, p.s, rot, o.halo ?? 1, o.haloRgb);
  phoneButtons(c, cx, p.cy, p.s, rot, o.buttons ?? 0);
  phone(c, cx, p.cy, p.s, rot, (k) => {
    screen(k);
    // 玻璃上斜着的一道反光
    const glare = o.glare ?? 0;
    const g = k.createLinearGradient(-100 + glare, 0, SW + 100 + glare, SH);
    g.addColorStop(0.24, "rgba(255,255,255,0)");
    g.addColorStop(0.32, "rgba(255,255,255,0.05)");
    g.addColorStop(0.4, "rgba(255,255,255,0)");
    k.fillStyle = g;
    k.fillRect(0, 0, SW, SH);
  });
  const dots = (o.thumbs ?? []).filter(Boolean);
  if (!dots.length) return;
  c.save();
  c.translate(cx, p.cy);
  c.rotate(rot);
  c.scale(p.s, p.s);
  c.translate(-SW / 2, -SH / 2);
  for (const t of dots) touchDot(c, t);
  c.restore();
}

/** 按在屏幕上的手指，画成一个白色的圆点。x、y 是屏幕坐标，touch 从 0.6（刚碰到）到 1（按实了），再小就看不见。 */
export function touchDot(c, t) {
  const k = clamp((t.touch - 0.6) / 0.4);
  if (k <= 0) return;
  c.beginPath();
  c.arc(t.x, t.y, 30 + 6 * k, 0, Math.PI * 2);
  c.fillStyle = `rgba(255,255,255,${(0.32 * k).toFixed(3)})`;
  c.fill();
  c.lineWidth = 3;
  c.strokeStyle = `rgba(255,255,255,${(0.7 * k).toFixed(3)})`;
  c.stroke();
}

/** 在 t 这一刻点一下屏幕上的 x, y：提前 0.06 秒按下，len 秒后完全抬起。返回给 drawPhone 的 thumbs 用的手指。 */
export function tapAt(abs, t, x, y, len = 0.22) {
  const k = clamp(
    abs < t - 0.06 || abs > t + len
      ? 0
      : abs < t
        ? (abs - (t - 0.06)) / 0.06
        : 1 - clamp((abs - t - len * 0.6) / (len * 0.4)),
  );
  return { x, y, touch: k > 0 ? 0.6 + 0.4 * k : 0 };
}

/** 手机要摆在哪里，屏幕上的 mx, my 才正好落在画面的 qx, qy。s 是手机的大小，rot 是转多少弧度。 */
export function aim(mx, my, qx, qy, s, rot = 0) {
  const dx = (mx - SW / 2) * s,
    dy = (my - SH / 2) * s;
  const cs = Math.cos(rot),
    sn = Math.sin(rot);
  return { cx: qx - (dx * cs - dy * sn), cy: qy - (dx * sn + dy * cs), s, rot };
}

/** 从摆法 a 走到摆法 b，e 是走了多少，0 到 1。大小按倍数变，推近时快慢看着才均匀。 */
export function aimLerp(a, b, e) {
  const s = a.s * Math.pow(b.s / a.s, e);
  return {
    cx: a.cx + (b.cx - a.cx) * e,
    cy: a.cy + (b.cy - a.cy) * e,
    s,
    rot: (a.rot ?? 0) + ((b.rot ?? 0) - (a.rot ?? 0)) * e,
  };
}

/** 摆在 p 的手机，屏幕上的 mx, my 在画面的哪里 */
export function onPhone(p, mx, my) {
  const dx = (mx - SW / 2) * p.s,
    dy = (my - SH / 2) * p.s;
  const r = p.rot ?? 0;
  return [p.cx + dx * Math.cos(r) - dy * Math.sin(r), p.cy + dx * Math.sin(r) + dy * Math.cos(r)];
}

/**
 * 在 at 这一刻甩镜头：之前的画面越来越快地甩出去 dist 远（正负是方向），之后的画面从另一边进来、停稳。
 * outLen、inLen 是甩出去和停稳各用几秒。返回 [画面偏多少, 拖影多长]。
 */
export function whip(abs, at, dist, outLen = 0.15, inLen = 0.24) {
  if (abs < at) {
    const u = clamp((abs - (at - outLen)) / outLen);
    return [dist * u * u, ((Math.abs(dist) * 2 * u) / outLen / 48) * Math.sign(dist)];
  }
  const v = clamp((abs - at) / inLen);
  return [
    -dist * (1 - v) * (1 - v),
    ((Math.abs(dist) * 2 * (1 - v)) / inLen / 48) * Math.sign(dist),
  ];
}

/**
 * 让观众留意一处的黄圈：从 x, y 往外扩开，边扩边淡。rx、ry 是刚出来时的半径，starts 是每一圈出来的时刻，
 * rot 是转多少弧度，color 是 "r,g,b"。
 */
export function pulseRings(c, abs, x, y, rx, ry, starts, rot = 0, color = "255,209,102") {
  for (const t0 of starts) {
    const k = clamp((abs - t0) / 0.45);
    if (k <= 0 || k >= 1) continue;
    c.save();
    c.globalAlpha = 1 - k;
    c.strokeStyle = `rgb(${color})`;
    c.lineWidth = 7;
    c.beginPath();
    c.ellipse(x, y, rx + k * 70, ry + k * 40, rot, 0, Math.PI * 2);
    c.stroke();
    c.restore();
  }
}

/** 落在要留意的地方的一团黄光，r 是半径，a 是浓度 0 到 1。 */
export function clueGlow(c, x, y, r, a) {
  if (a <= 0) return;
  c.save();
  c.globalCompositeOperation = "screen";
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(255,214,110,${(0.55 * a).toFixed(3)})`);
  g.addColorStop(1, "rgba(255,214,110,0)");
  c.fillStyle = g;
  c.fillRect(x - r, y - r, 2 * r, 2 * r);
  c.restore();
}

/** 压暗 x, y 四周，只留中间一个亮圈：r 是亮圈的半径，a 是外面压多暗，0 到 1。 */
export function spotlight(c, x, y, r, a) {
  if (a <= 0) return;
  const g = c.createRadialGradient(x, y, r * 0.55, x, y, r * 2.2);
  g.addColorStop(0, "rgba(2,3,10,0)");
  g.addColorStop(1, `rgba(2,3,10,${a.toFixed(3)})`);
  c.fillStyle = g;
  c.fillRect(-60, -60, W + 120, H + 120);
}

/** 暗角：离 x, y 不到 r0 的地方不变，越往外越暗，到 r1 是 a（0 到 1）。 */
export function vignette(c, a, x = W / 2, y = H / 2, r0 = 380, r1 = 1200) {
  if (a <= 0) return;
  const g = c.createRadialGradient(x, y, r0, x, y, r1);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(1, `rgba(2,3,12,${a.toFixed(3)})`);
  c.fillStyle = g;
  c.fillRect(-60, -60, W + 120, H + 120);
}

/** 震一下：在 t 这一刻是 1，然后落回 0。tau 是落得多慢，单位秒。 */
export const kick = (abs, t, tau = 0.1) => (abs < t ? 0 : Math.exp(-(abs - t) / tau));

/** 0 到 1 的进度，从静止起步，很快到最快，然后一直慢下来。 */
export const softStart = (x) => {
  const v = clamp(x);
  return 1 - Math.pow(1 - v, 3) * (1 + 3 * v);
};
