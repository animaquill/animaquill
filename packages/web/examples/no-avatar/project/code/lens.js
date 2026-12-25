// 镜头：对准手机、甩过去、点一下的圆圈、手机的光。
import { backOut, easeInOut, H, hash, W } from "./draw.js";
import { clamp, phase } from "./math.js";
import { phone, phoneHalo, SH, SW } from "./phone.js";
import { crackedGlass } from "./screen-parts.js";
import { EV } from "./timing.js";

/** 手机拿在眼前的位置：中心在画面的 cx, cy，s 是大小。别的位置也都这样写，可以再加 rot（转多少弧度） */
export const HELD = { cx: 540, cy: 930, s: 1 };

/** 两种颜色按 k（0 是 a，1 是 b）混在一起，返回 "r,g,b" */
export const lerpRgb = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k)).join(",");

/** 手机照出来的光：COOL 是平时的冷光，WARM 是看着她的照片时的暖光 */
export const COOL = [140, 170, 255],
  WARM = [255, 196, 140];

/** 手机四周的暗角，a 是最外面有多暗，亮的地方在 cx, cy */
export function phoneVignette(c, a, cx = 540, cy = 860) {
  if (a <= 0.005) return;
  const v = c.createRadialGradient(cx, cy, 420, cx, cy, 1200);
  v.addColorStop(0, "rgba(4,6,12,0)");
  v.addColorStop(1, `rgba(4,6,12,${a.toFixed(3)})`);
  c.fillStyle = v;
  c.fillRect(-60, -60, 1200, 2040);
}

/** 围着 cx, cy 的暗角，a 是最外面有多暗。比 phoneVignette 收得紧一点 */
export function darkRound(c, a, cx = 540, cy = 860) {
  if (a <= 0.005) return;
  const v = c.createRadialGradient(cx, cy, 380, cx, cy, 1200);
  v.addColorStop(0, "rgba(4,6,12,0)");
  v.addColorStop(1, `rgba(4,6,12,${a.toFixed(3)})`);
  c.fillStyle = v;
  c.fillRect(-60, -60, W + 120, H + 120);
}

/** 「不让他看」的开关那一页，手机在画面的哪里：先整个看见，慢慢推近开关，关掉以后镜头松开一点 */
export function permPlacement(abs) {
  const push = easeInOut(phase(abs, EV.allow + 0.12, EV.toggle - 0.02));
  const click = abs < EV.toggle ? 0 : Math.exp(-(abs - EV.toggle) / 0.07);
  const out = easeInOut(phase(abs, EV.toggle + 0.12, EV.reply));
  const at = aimLerp(
    aimLerp({ cx: 540, cy: 930, s: 1 }, aim(300, 500, 540, 830, 1.24), push),
    aim(300, 560, 540, 880, 1.08),
    out,
  );
  return { ...at, s: at.s * (1 + 0.012 * click) };
}

/** 她的手机照出来的光：COLD_HALO 是冷的，WARM_HALO 是关掉「不让他看」以后的暖光 */
export const COLD_HALO = [150, 180, 255],
  WARM_HALO = [255, 206, 150];

/** 她给爸爸打字那一页，手机在画面的哪里：接着上面的位置，她打字时慢慢凑近，发出去时跳到新的那句话上 */
export function chatPlacement(abs) {
  const t0 = EV.reply;
  const read = easeInOut(phase(abs, t0, t0 + 0.3));
  const writing = aimLerp(permPlacement(t0), aim(300, 540, 540, 870, 1.1), read);
  const creep = 1 + 0.035 * phase(abs, t0 + 0.3, EV.sendReply);
  const pop = backOut(phase(abs, EV.sendReply, EV.sendReply + 0.22));
  return aimLerp({ ...writing, s: writing.s * creep }, aim(330, 500, 540, 800, 1.2), pop);
}

/** 手机震动时，这一刻往左右挪了多少、歪了多少。buzz 是震得多厉害，0 到 1 */
function buzzing(abs, buzz) {
  if (buzz <= 0) return [0, 0];
  const f = Math.floor(abs * 40);
  return [(hash(f * 1.3) - 0.5) * 10 * buzz, (hash(f * 2.7) - 0.5) * 0.025 * buzz];
}

/** 在 at 处的手机上面画，坐标和屏幕里一样（600 × 1280），但不裁到屏幕里：手指、跟着手机的圈用 */
export function overScreen(c, at, draw) {
  c.save();
  c.translate(at.cx, at.cy);
  c.rotate(at.rot ?? 0);
  c.scale(at.s, at.s);
  c.translate(-SW / 2, -SH / 2);
  draw(c);
  c.restore();
}

/** 手指按在屏幕上的圆点，不画手。每个是 { x, y, k }：在屏幕的哪里，按下去多少（0 到 1） */
export function touchDots(c, touches) {
  for (const t of touches) {
    const k = clamp(t.k);
    if (k <= 0) continue;
    c.beginPath();
    c.arc(t.x, t.y, 30 + 6 * k, 0, Math.PI * 2);
    c.fillStyle = `rgba(255,255,255,${(0.32 * k).toFixed(3)})`;
    c.fill();
    c.lineWidth = 3;
    c.strokeStyle = `rgba(255,255,255,${(0.7 * k).toFixed(3)})`;
    c.stroke();
  }
}

/**
 * 近看的一部手机，放在 p（{ cx, cy, s, rot }）。screen 画屏幕里的东西，按 600 × 1280 画。o 里可以有：touches 是按着
 * 屏幕的手指（touchDots 的），buzz 让它震（0 到 1），old 是他那部屏幕有裂纹的旧手机。
 */
export function drawPhone(c, abs, p, screen, o = {}) {
  const [jx, jr] = buzzing(abs, clamp(o.buzz ?? 0));
  const at = { cx: p.cx + jx, cy: p.cy, s: p.s, rot: (p.rot ?? 0) + jr };
  phone(c, at.cx, at.cy, at.s, at.rot, (k) => {
    screen(k);
    if (o.old) crackedGlass(k);
    // 玻璃上的反光
    const g = k.createLinearGradient(-100, 0, SW + 100, SH);
    g.addColorStop(0.25, "rgba(255,255,255,0)");
    g.addColorStop(0.33, "rgba(255,255,255,0.05)");
    g.addColorStop(0.41, "rgba(255,255,255,0)");
    k.fillStyle = g;
    k.fillRect(0, 0, SW, SH);
  });
  if (o.touches?.length) overScreen(c, at, (k) => touchDots(k, o.touches));
}

/** 放在 p 的手机照亮的一圈，a 是多亮，rgb 是光的颜色。画在 drawPhone 前面 */
export const halo = (c, p, a = 1, rgb) => phoneHalo(c, p.cx, p.cy, p.s, p.rot ?? 0, a, rgb);

/** 在 t 这一刻点一下屏幕的 x, y：按下去再抬起来，一共 len 秒。返回 touchDots 要的一个点 */
export const tap = (abs, t, x, y, len = 0.22) => ({
  x,
  y,
  k:
    abs < t - 0.06 || abs > t + len
      ? 0
      : abs < t
        ? (abs - (t - 0.06)) / 0.06
        : 1 - clamp((abs - t - len * 0.6) / (len * 0.4)),
});

/** 手机放在哪里，屏幕上的 mx, my 才正好落在画面的 qx, qy。s 是手机的大小 */
export function aim(mx, my, qx, qy, s) {
  return { cx: qx - (mx - SW / 2) * s, cy: qy - (my - SH / 2) * s, s };
}

/** 从位置 a 走到位置 b，走了 e（0 到 1）。大小按倍数变，推近时快慢才均匀 */
export function aimLerp(a, b, e) {
  const s = a.s * Math.pow(b.s / a.s, e);
  return {
    cx: a.cx + (b.cx - a.cx) * e,
    cy: a.cy + (b.cy - a.cy) * e,
    s,
    rot: (a.rot ?? 0) + ((b.rot ?? 0) - (a.rot ?? 0)) * e,
  };
}

/** 甩镜头，T 是切过去的那一刻：之前的画面越来越快地甩出去 dist 这么远（正负是方向），之后的画面从另一边甩进来停住。
 * 返回 [这一刻挪了多少, 糊多长]。outLen、inLen 是甩出去、停下来各用几秒 */
export function whip(abs, T, dist, outLen = 0.15, inLen = 0.22) {
  if (abs < T) {
    const u = clamp((abs - (T - outLen)) / outLen);
    return [dist * u * u, ((Math.abs(dist) * 2 * u) / outLen / 48) * Math.sign(dist)];
  }
  const v = clamp((abs - T) / inLen);
  return [
    -dist * (1 - v) * (1 - v),
    ((Math.abs(dist) * 2 * (1 - v)) / inLen / 48) * Math.sign(dist),
  ];
}
