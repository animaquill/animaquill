import {
  clear,
  contextOf,
  directionOf,
  regionOnPicture,
  share,
  type TransitionCode,
} from "./code.ts";

/**
 * 擦除: an edge goes across the picture the way its direction says, and what it has gone past shows
 * the side after. The edge is soft over `softness` of the short side of the picture. It starts just
 * outside the picture and ends just outside the other side of it, so that nothing of the side after
 * shows at the start, and nothing of the side before at the end. At the edge of a clip it goes
 * across the box of the clip, so that a small one takes all of the time to show as well.
 *
 * Only the band of the soft edge mixes the two. On either side of it the picture is one of them as
 * it is, so that is all a frame copies there, whatever size the picture is.
 */
const wipe: TransitionCode = (aq) => {
  const context = contextOf(aq.canvas);
  aq.render((frame) => {
    const { from, to, progress, use, values, width, height } = frame;
    const [x, y] = directionOf(values["direction"]);
    const across = Math.abs(x) >= Math.abs(y);
    const box = regionOnPicture(frame);
    // In whole pixels, so that nothing shows in part of one before it is its turn.
    const low = Math.floor(across ? box.x : box.y);
    const high = Math.ceil(across ? box.x + box.width : box.y + box.height);
    const length = high - low;
    const soft = Math.max(Number(values["softness"]) * Math.min(width, height), 0.5) || 0.5;
    // How far the edge is from the side it starts at, at its end towards the side before.
    const edge = share(progress) * (length + soft);
    // Where the edge is on the picture: the side after shows fully up to `full`, not at all from `none`.
    const forwards = across ? x > 0 : y > 0;
    const along = (distance: number) => low + (forwards ? distance : length - distance);
    const full = along(edge - soft);
    const none = along(edge);
    // The band in whole pixels, so that what is outside it is a plain copy.
    const bandStart = Math.min(Math.max(Math.floor(Math.min(full, none)), low), high);
    const bandEnd = Math.min(Math.max(Math.ceil(Math.max(full, none)), bandStart), high);
    const band = bandEnd - bandStart;

    clear(context, width, height);
    /** Copies a stretch along the way the edge goes, from a side as it is. */
    const copy = (picture: CanvasImageSource, start: number, end: number) => {
      const size = end - start;
      if (size <= 0) return;
      if (across) context.drawImage(picture, start, 0, size, height, start, 0, size, height);
      else context.drawImage(picture, 0, start, width, size, 0, start, width, size);
    };
    // Before the band is what the edge went past for one way, the side before for the other.
    const [first, second] = forwards ? [to, from] : [from, to];
    const shows = (picture: CanvasImageSource) =>
      picture === to ? use !== "exit" : use !== "enter";
    if (shows(first)) copy(first, low, bandStart);
    if (shows(second)) copy(second, bandEnd, high);
    // What a clip paints outside its box, such as a shadow, goes with the side of the box next to it.
    const outside = (start: number, end: number, distance: number) => {
      const after = share((edge - distance) / soft);
      context.globalAlpha = use === "exit" ? 1 - after : after;
      copy(use === "exit" ? from : to, start, end);
      context.globalAlpha = 1;
    };
    outside(0, low, forwards ? 0 : length);
    outside(high, across ? width : height, forwards ? length : 0);
    if (band <= 0) return;

    // In the band, each side with as much of it as shows there, added up.
    const strip = aq.scratch(across ? band : width, across ? height : band);
    const part = contextOf(strip);
    const mix = (picture: CanvasImageSource, keep: GlobalCompositeOperation) => {
      part.setTransform(1, 0, 0, 1, 0, 0);
      part.globalCompositeOperation = "copy";
      part.globalAlpha = 1;
      if (across) part.drawImage(picture, -bandStart, 0);
      else part.drawImage(picture, 0, -bandStart);
      const gradient = across
        ? part.createLinearGradient(full - bandStart, 0, none - bandStart, 0)
        : part.createLinearGradient(0, full - bandStart, 0, none - bandStart);
      gradient.addColorStop(0, "#000000ff");
      gradient.addColorStop(1, "#00000000");
      part.globalCompositeOperation = keep;
      part.fillStyle = gradient;
      part.fillRect(0, 0, strip.width, strip.height);
      context.globalCompositeOperation = "lighter";
      context.drawImage(strip, across ? bandStart : 0, across ? 0 : bandStart);
      context.globalCompositeOperation = "source-over";
    };
    if (use !== "enter") mix(from, "destination-out");
    if (use !== "exit") mix(to, "destination-in");
  });
};

export default wipe;
