import { clear, contextOf, numberOf, regionOf, share, type TransitionCode } from "./code.ts";

/**
 * 弹入, 弹出: a clip grows from `scale` of its size around the middle of its box, and past it and back
 * where the speed curve goes past the end. It goes out the same way backwards.
 */
const pop: TransitionCode = (aq) => {
  const context = contextOf(aq.canvas);
  aq.render((frame) => {
    const { from, to, progress, use, values, width, height } = frame;
    const p = Number.isFinite(progress) ? progress : 0;
    const there = use === "exit" ? 1 - p : p;
    const least = Math.max(numberOf(values, "scale", 0.5), 0);
    const scale = Math.max(least + (1 - least) * there, 0);
    clear(context, width, height);
    if (scale === 0) return;
    const box = regionOf(frame);
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    context.globalAlpha = share(there * 2);
    context.imageSmoothingQuality = "high";
    context.setTransform(scale, 0, 0, scale, x * (1 - scale), y * (1 - scale));
    context.drawImage(use === "exit" ? from : to, 0, 0);
  });
};

export default pop;
