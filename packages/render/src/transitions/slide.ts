import { clear, contextOf, directionOf, numberOf, share, type TransitionCode } from "./code.ts";

/**
 * 滑入, 滑出: a clip comes in from a short way off while it gets all of its opacity, and goes out the
 * same way it would have gone on. `distance` is how far off, as a share of the picture along the way.
 */
const slide: TransitionCode = (aq) => {
  const context = contextOf(aq.canvas);
  aq.render(({ from, to, progress, use, values, width, height }) => {
    const [x, y] = directionOf(values["direction"]);
    const p = Number.isFinite(progress) ? progress : 0;
    const distance = numberOf(values, "distance", 0.15);
    // How far it still has to go, or how far it is gone.
    const off = (use === "exit" ? p : p - 1) * distance;
    clear(context, width, height);
    // All there after two thirds of the way, so that it is seen to move and not only to fade.
    context.globalAlpha = share((use === "exit" ? 1 - p : p) * 1.5);
    context.drawImage(use === "exit" ? from : to, x * off * width, y * off * height);
  });
};

export default slide;
