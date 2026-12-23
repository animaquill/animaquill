import "aq/kit";
import { stage, skyAt, sun, clouds, ground, ease, rnd, pal, dot, alpha } from "../../code/world.js";

stage(
  (t) => {
    skyAt(1);
    // 天一点点暗下来，最早的几颗星。
    for (let i = 0; i < 26; i++) {
      const on = ease(0.8 + rnd(i, 1) * 2, 1.6 + rnd(i, 1) * 2, t);
      alpha(on * (0.55 + 0.35 * Math.sin(t * 2 + i * 2)), () =>
        dot(rnd(i, 2) * 1920, 30 + rnd(i, 3) * 330, 2.5 + rnd(i, 4) * 3, pal.cream),
      );
    }
    sun(1585, 642 + t * 5, 116, t + 38, 1);
    clouds(t + 38, 1);
    ground(t + 38, 1, 0.4);
  },
  ["sky", "cream", "coral", "grass"],
);
