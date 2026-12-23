import "aq/kit";
import { stage, skyAt, sun, clouds, ground, ease, lin, UP } from "../../code/world.js";

// 最后一秒镜头抬头看天，下一个场景从抬好头的地方接着。
const title = document.querySelector("#title");
stage(
  (t) => {
    const up = ease(aq.duration - 1, aq.duration, t);
    skyAt(0, undefined, undefined);
    sun(lin(1513, 1590, up), lin(226, 300, up), lin(92, 150, up), t);
    clouds(t, 0, UP * up);
    ground(t, 0, ease(1, 2.2, t), UP * up);
    title.style.opacity = 1 - ease(aq.duration - 1, aq.duration - 0.55, t);
  },
  ["sky", "cream", "coral", "grass"],
);
