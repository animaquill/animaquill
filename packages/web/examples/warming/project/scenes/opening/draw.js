import {
  say,
  go,
  out,
  smooth,
  lin,
  frame,
  bar,
  zero,
  colorOf,
  signed,
  FIRST,
  TEMPS,
  LEFT,
  STEP,
  ZERO,
  cl,
} from "../../code/bars.js";

// 镜头先贴近 1926 年那一根，再退到整张图。
aq.frame((t) => {
  const back = smooth(go(t, 2.9, aq.duration - 2.9));
  const zoom = Math.exp(lin(Math.log(7), 0, back));
  // 放大时那一根停在画面右边。
  const at = LEFT + STEP / 2,
    sx = lin(1640, at, back),
    sy = lin(300, ZERO, back);
  frame({ x: at - (sx - 960) / zoom, y: ZERO - (sy - 540) / zoom, zoom });
  zero(0.5, out(go(t, 0, 0.9)));
  bar(0, t, { grown: out(go(t, 0.35, 0.9)) });
  const title = say("title", aq.param("title", t)),
    note = say("note", aq.param("note", t));
  const gone = 1 - smooth(go(t, 2.85, 0.4));
  title.style.opacity = cl(0.25 + go(t, 0, 0.5)) * gone;
  title.style.transform = `translateY(calc(${(1 - out(go(t, -0.1, 0.8))) * 40} * var(--p)))`;
  note.style.opacity = smooth(go(t, 0.9, 0.5)) * gone;
  // 下一段的年份和数字先亮起来，接上时位置不变。
  const next = smooth(go(t, 3.25, 0.4));
  say("year", FIRST).style.opacity = next;
  const value = say("value", `${signed(TEMPS[0])} ℃`);
  value.style.opacity = next;
  value.style.color = colorOf(TEMPS[0], t);
});
