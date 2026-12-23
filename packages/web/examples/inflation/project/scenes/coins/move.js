import { $, colors, say, rise, go, rnd, cl } from "../../code/poster.js";

// 五摞硬币，一枚一枚落下来，把价签往上顶。
const COLUMNS = 5,
  HIGH = 9,
  THICK = 56,
  FLOOR = 1920;
const COINS = Array.from({ length: COLUMNS * HIGH }, (_, i) => {
  const column = i % COLUMNS,
    row = Math.floor(i / COLUMNS);
  return {
    x: 540 + (column - 2) * 186 + (rnd(i, 2) - 0.5) * 16,
    y: FLOOR - 34 - row * THICK,
    at: 0.15 + row * 0.29 + rnd(i, 1) * 0.2,
    row,
  };
});
$("coins").innerHTML = COINS.map(
  () =>
    `<g><rect x="-88" y="-26" width="176" height="52" rx="14" fill="var(--yellow)" stroke="var(--ink)" stroke-width="8"/><path d="M-52 -8 V10 M-26 -8 V10 M0 -8 V10 M26 -8 V10 M52 -8 V10" stroke="var(--ink)" stroke-width="7"/></g>`,
).join("");
aq.frame((t) => {
  colors(t);
  rise(say("one", aq.param("one", t)), t, -0.3);
  rise(say("two", aq.param("two", t)), t, 0.5);
  say("tag", aq.param("tag", t));
  let top = 0;
  for (const [i, coin] of COINS.entries()) {
    const p = go(t, coin.at, 0.3);
    const y = coin.y - 1500 * (1 - p * p);
    $("coins").children[i].setAttribute("transform", `translate(${coin.x} ${y})`);
    $("coins").children[i].setAttribute("visibility", p > 0 ? "visible" : "hidden");
  }
  // 价签搁在硬币上：每满一层顶高一层，顶上去时弹一下。
  for (let row = 0; row < HIGH; row++) {
    const s = t - (0.15 + row * 0.29 + 0.42);
    if (s > 0) top += 1 - Math.exp(-14 * s) * Math.cos(20 * s);
  }
  const y = FLOOR - 8 - top * THICK;
  $("board").setAttribute(
    "transform",
    `translate(540 ${y}) rotate(${Math.sin(t * 9) * 1.6 * cl(3.2 - t)})`,
  );
});
