import { $, colors, say, rise, go, back, shake, lin } from "../../code/poster.js";

const START = 0.5,
  LAND = 4; // 从第几秒滚到第几秒
const digits = $("digits");
digits.innerHTML = "<div><span></span><span></span></div>".repeat(2);

// 一位数字：n 是整数时停在格子里，小数部分是正在往上滚的那一截。
function wheel(el, n) {
  const whole = Math.floor(n + 1e-6),
    part = n - whole;
  for (const [k, span] of [...el.children].entries()) {
    const text = String((((whole + k) % 10) + 10) % 10);
    if (span.textContent !== text) span.textContent = text;
    span.style.transform = `translateY(${(k - part) * 100}%)`;
  }
}
aq.frame((t) => {
  colors(t);
  const years = aq.param("years", t),
    first = aq.param("price", t),
    rate = aq.param("rate", t) / 100;
  const p = go(t, START, LAND - START),
    run = p < 1 ? p * p * (1.6 - 0.6 * p) : 1;
  const year = run * years,
    last = Math.round(first * (1 + rate) ** years);
  const price = Math.min(
    last,
    first * (1 + rate) ** year + (last - first * (1 + rate) ** years) * run,
  );
  const ones = price % 10;
  wheel(digits.children[0], Math.floor(price / 10) + Math.max(0, ones - 9));
  wheel(digits.children[1], ones);
  $("flood").style.transform = `scaleY(${lin(0, 1, run)})`;
  rise(say("head", aq.param("head", t)), t, -0.3);
  rise(say("unit", aq.param("unit", t)), t, 0);
  rise(say("year", `第 ${Math.floor(year + 1e-6)} 年`), t, 0);
  const hit = t >= LAND ? Math.exp(-(t - LAND) * 7) : 0;
  $("all").style.transform =
    `translate(calc(${shake(t, LAND)} * var(--p)), calc(${shake(t + 0.02, LAND + 0.02, 34)} * var(--p)))`;
  digits.style.transform = `scale(${1 + 0.13 * hit})`;
  const badge = say("badge", aq.param("badge", t)),
    q = go(t, LAND + 0.25, 0.3);
  badge.style.opacity = q > 0 ? 1 : 0;
  badge.style.transform = `rotate(-6deg) scale(${lin(2.1, 1, back(q))})`;
});
