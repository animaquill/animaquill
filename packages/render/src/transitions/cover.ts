import { clear, contextOf, directionOf, share, type TransitionCode } from "./code.ts";

/** How far the side before goes along while the side after goes all the way. */
const ALONG = 0.25;
/** How dark the side before gets under the side after. */
const DARKEST = 0.45;

/**
 * 滑动叠入: the side after slides in over the side before, the way its direction says, with a shadow
 * at its edge. The side before goes a part of the way along and gets darker, as a card that another
 * one is put on.
 */
const cover: TransitionCode = (aq) => {
  const context = contextOf(aq.canvas);
  aq.render(({ from, to, progress, values, width, height }) => {
    const [x, y] = directionOf(values["direction"]);
    const p = share(progress);
    clear(context, width, height);
    context.drawImage(from, x * p * ALONG * width, y * p * ALONG * height);
    // Only what is there gets darker: around it stays clear.
    context.globalCompositeOperation = "source-atop";
    context.fillStyle = `rgb(0 0 0 / ${DARKEST * p})`;
    context.fillRect(0, 0, width, height);
    context.globalCompositeOperation = "source-over";
    context.save();
    // The shadow comes and goes at the two ends, where there must be nothing of it.
    context.shadowColor = `rgb(0 0 0 / ${0.6 * share(p * 10) * share((1 - p) * 10)})`;
    context.shadowBlur = Math.min(width, height) * 0.08;
    context.drawImage(to, x * (p - 1) * width, y * (p - 1) * height);
    context.restore();
  });
};

export default cover;
