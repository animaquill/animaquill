import { $, colors, say, rise, back, go, lin } from "../../code/poster.js";

// 每一拍缩一次，原来的大小留一圈虚线。
const SIZES = [1, 0.74, 0.5, 0.27];
const ghosts = [...document.querySelectorAll(".ghost")];
aq.frame((t) => {
  colors(t);
  rise(say("one", aq.param("one", t)), t, -0.3);
  rise(say("two", aq.param("two", t)), t, 0.35);
  say("money", aq.param("money", t));
  let size = 1;
  for (let i = 1; i < SIZES.length; i++) {
    const p = go(t, 0.5 + i * 0.5, 0.3);
    if (p > 0) size = lin(SIZES[i - 1], SIZES[i], back(p));
    ghosts[i - 1].setAttribute("transform", `scale(${SIZES[i - 1]})`);
    ghosts[i - 1].style.opacity = p > 0 ? 0.5 : 0;
    ghosts[i - 1].style.strokeWidth = 9 / SIZES[i - 1];
  }
  $("bill").setAttribute("transform", `scale(${size}) rotate(${Math.sin(t * 2.2) * 2})`);
});
