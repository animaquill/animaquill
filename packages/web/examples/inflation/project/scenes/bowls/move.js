import { $, colors, say, rise, back, go, cl, rnd, bowl, shake } from "../../code/poster.js";

const HALF = 2.9; // 从这一刻起掉下去一半
let made = "";
aq.frame((t) => {
  colors(t);
  const many = Math.round(cl(aq.param("many", t) / 10) * 10) || 1,
    few = Math.min(many, Math.round(aq.param("few", t)));
  const key = `${many}`;
  if (made !== key) {
    made = key;
    $("bowls").innerHTML = Array.from(
      { length: many },
      () => `<g>${bowl("var(--red)", "var(--yellow)", "var(--ink)")}</g>`,
    ).join("");
  }
  const late = t >= HALF;
  rise(say("head", aq.param(late ? "later" : "now", t)), t, late ? HALF : -0.3, 90);
  rise(say("unit", aq.param("unit", t)), t, 0);
  let shown = 0;
  for (const [i, el] of [...$("bowls").children].entries()) {
    const at = 0.25 + i * 0.125,
      p = go(t, at, 0.34);
    if (p > 0) shown++;
    const falls = i >= few,
      since = Math.max(0, t - HALF - (i - few) * 0.07);
    const drop = falls ? since * since * 2600 - since * 380 : 0;
    const x = 136 + (i % 5) * 202,
      y = 1020 + Math.floor(i / 5) * 240 + drop;
    const s = Math.max(0, back(p)) * 0.93,
      turn = falls ? since * (rnd(i) - 0.5) * 260 : Math.sin(t * 2.6 + i) * 2.5;
    // 掉出画面的不再画。
    el.setAttribute("visibility", p > 0 && y < 2100 ? "visible" : "hidden");
    if (y < 2100) el.setAttribute("transform", `translate(${x} ${y}) rotate(${turn}) scale(${s})`);
  }
  const gone = [...$("bowls").children].filter(
    (_, i) => i >= few && t > HALF + (i - few) * 0.07,
  ).length;
  const count = say("count", late ? many - gone : Math.max(1, shown));
  const hit = late ? HALF + (many - few) * 0.07 : 0.25 + many * 0.125;
  count.style.transform = `translate(calc(${shake(t, hit, 16)} * var(--p)), 0) scale(${1 + 0.28 * Math.exp(-Math.max(0, t - hit) * 8) * (t >= hit)})`;
});
