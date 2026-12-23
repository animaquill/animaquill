// 一百根竖条：在哪、多高、什么颜色。几个场景共用，所以接得上。坐标按 1920×1080。
import { FIRST, TEMPS } from "./data.js";
export { FIRST, TEMPS };
export const N = TEMPS.length;
export const LEFT = 96,
  STEP = (1920 - 2 * LEFT) / N,
  ZERO = 800,
  TALL = 440; // TALL 是 1℃ 有多高
export const cl = (x) => Math.max(0, Math.min(1, x));
export const lin = (a, b, p) => a + (b - a) * p;
export const go = (t, at, long) => cl((t - at) / long);
export const smooth = (p) => p * p * (3 - 2 * p);
export const out = (p) => 1 - (1 - p) ** 4;
export const $ = (id) => document.getElementById(id);
export const say = (id, text) => {
  const el = $(id);
  if (el.textContent !== String(text)) el.textContent = text;
  return el;
};
export const signed = (v, digits = 2) => (v < 0 ? "−" : "+") + Math.abs(v).toFixed(digits);

const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const COLORS = ["cold", "cool", "mild", "warm", "hot", "top"];
const AT = [-0.36, -0.14, 0.06, 0.42, 0.82, 1.28];
/** 一个差值的颜色，从场景的六个颜色参数里取，中间的按比例混。 */
export function colorOf(v, t) {
  let i = 1;
  while (i < AT.length - 1 && v > AT[i]) i++;
  const p = cl((v - AT[i - 1]) / (AT[i] - AT[i - 1])),
    a = rgb(aq.param(COLORS[i - 1], t)),
    b = rgb(aq.param(COLORS[i], t));
  return `rgb(${a.map((x, k) => Math.round(lin(x, b[k], p))).join(",")})`;
}

const canvas = document.querySelector("canvas"),
  g = canvas.getContext("2d");
/** 准备好这一帧的画布，坐标是 1920×1080。view 是镜头：看着哪一点、放大几倍。 */
export function frame({ x = 960, y = 540, zoom = 1, shift = 0 } = {}) {
  const r = Math.min(2, aq.view.pixelRatio || 1),
    w = Math.round(aq.view.width * r),
    h = Math.round(aq.view.height * r);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, w, h);
  const s = w / 1920;
  g.setTransform(s * zoom, 0, 0, s * zoom, s * (960 - x * zoom), s * (540 - y * zoom + shift));
  return g;
}
/** 一根竖条。grown 是长出来多少，stretch 是伸到画面上下边多少，light 是亮不亮。 */
export function bar(i, t, { grown = 1, stretch = 0, light = 1, value = TEMPS[i] } = {}) {
  const tip = ZERO - value * TALL * grown,
    wide = STEP * lin(0.8, 1.02, stretch);
  const x = lin(LEFT + (i + 0.1) * STEP, (i * 1920) / N, stretch);
  const top = lin(Math.min(ZERO, tip), -10, stretch),
    end = lin(Math.max(ZERO, tip), 1090, stretch);
  g.globalAlpha = light;
  g.fillStyle = colorOf(value, t);
  g.fillRect(x, top, lin(wide, 1920 / N + 0.6, stretch), Math.max(end - top, grown > 0 ? 3 : 0));
  g.globalAlpha = 1;
}
export function zero(alpha, width = 1) {
  g.globalAlpha = alpha;
  g.fillStyle = "#efe6d5";
  g.fillRect(LEFT, ZERO - 1, (1920 - 2 * LEFT) * width, 2);
  g.globalAlpha = 1;
}
