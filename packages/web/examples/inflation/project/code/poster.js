// 几个场景共用的动作和剪纸图形。坐标都按 1080×1920。
export const cl = (x) => Math.max(0, Math.min(1, x));
export const lin = (a, b, p) => a + (b - a) * p;
export const go = (t, at, long) => cl((t - at) / long);
export const out = (p) => 1 - (1 - p) ** 4;
// 冲过头一点再回来。
export const back = (p) => 1 + 2.4 * (p - 1) ** 3 + 1.4 * (p - 1) ** 2;
export const rnd = (i, k = 0) => {
  const v = Math.sin((i + 1) * 91.713 + k * 73.751) * 43758.5453;
  return v - Math.floor(v);
};
// 四种颜色从片段的参数里取，变了才写。
const now = {};
export function colors(t) {
  for (const name of ["red", "cream", "ink", "yellow"]) {
    const color = aq.param(name, t);
    if (now[name] !== color)
      document.documentElement.style.setProperty(`--${name}`, (now[name] = color));
  }
}
// 砸下来以后画面抖几下。
export const shake = (t, at, size = 26) =>
  t < at || t > at + 0.8 ? 0 : Math.sin((t - at) * 62) * size * Math.exp(-(t - at) * 9);
export const $ = (id) => document.getElementById(id);
export const say = (id, text) => {
  const el = $(id);
  if (el.textContent !== String(text)) el.textContent = text;
  return el;
};
// 大字从下面推上来。
export function rise(el, t, at, far = 130) {
  const p = go(t, at, 0.38);
  el.style.transform = `translateY(calc(${(1 - back(p)) * far} * var(--p)))`;
  el.style.opacity = p > 0 ? 1 : 0;
}
export const bowl = (color, noodle, line) => `
  <path d="M-52 -62 q-14 -22 0 -44 q14 -22 0 -44 M0 -66 q-14 -22 0 -44 q14 -22 0 -44" fill="none" stroke="${line}" stroke-width="10" stroke-linecap="round" opacity=".28"/>
  <path d="M20 -34 L104 -128 M44 -30 L124 -112" stroke="${line}" stroke-width="11" stroke-linecap="round"/>
  <path d="M-84 0 Q-80 -52 -44 -44 Q-22 -70 6 -46 Q36 -66 54 -38 Q84 -42 84 0Z" fill="${noodle}"/>
  <path d="M-58 -8 Q-52 -32 -30 -26 M-14 -10 Q-6 -36 16 -28 M34 -8 Q42 -26 60 -20" fill="none" stroke="${line}" stroke-width="7" stroke-linecap="round" opacity=".55"/>
  <path d="M-100 -4 H100 Q96 74 38 92 H-38 Q-96 74 -100 -4Z" fill="${color}"/>
  <path d="M-86 22 Q-78 58 -48 74" fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" opacity=".45"/>
  <rect x="-40" y="88" width="80" height="16" rx="4" fill="${color}"/>`;
