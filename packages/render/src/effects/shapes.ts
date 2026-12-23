import {
  colorOf,
  drawnEffect,
  numberOf,
  roomier,
  type EffectFrame,
  type Room,
  type RoomFrame,
} from "./code.ts";

/**
 * Effects on the shape of a clip, drawn on a 2D canvas: 圆角, 描边, 投影, 倒影, 镜像翻转. Some of them
 * paint outside the clip box and take room for it.
 */

const least0 = (value: number) => Math.max(value, 0);
const share = (value: number) => Math.min(Math.max(value, 0), 1);

/** Whole pixels that something takes, without one more for what cosines leave over. */
const whole = (pixels: number) => Math.ceil(least0(pixels) - 1e-6);

/** A length that a parameter has in world units, in pixels. */
const lengthOf = (
  { values, pixelRatio }: Pick<EffectFrame, "values" | "pixelRatio">,
  name: string,
) => least0(numberOf(values, name)) * pixelRatio;

/** 圆角: the corners of the box go, along a circle of `radius`, at most half the short side. */
export const round = drawnEffect((context, frame) => {
  const { input, box } = frame;
  const radius = Math.min(lengthOf(frame, "radius"), box.width / 2, box.height / 2);
  if (radius <= 0) {
    context.drawImage(input, 0, 0);
    return;
  }
  context.beginPath();
  context.roundRect(box.x, box.y, box.width, box.height, radius);
  context.fill();
  context.globalCompositeOperation = "source-in";
  context.drawImage(input, 0, 0);
});

/** How far apart the copies that make an outline are along it, in pixels. */
const COPY_STEP = 4;
const FEWEST_COPIES = 16;
const MOST_COPIES = 72;

/** How wide the outline of a frame is, in pixels: never wider than its box, however it is set. */
const outlineOf = (
  frame: Pick<EffectFrame, "values" | "pixelRatio"> & {
    readonly box: Pick<EffectFrame["box"], "width" | "height">;
  },
) => Math.min(lengthOf(frame, "width"), Math.max(frame.box.width, frame.box.height) / 4);

/**
 * 描边: a line around whatever shows, also around a cut-out or round corners, outside of it. It is
 * the shape in one color, put down in a circle under the picture.
 */
export const outline = drawnEffect(
  (context, frame, spare) => {
    const { input, values, width, height } = frame;
    const wide = outlineOf(frame);
    if (wide > 0) {
      const { canvas, context: one } = spare;
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      one.globalCompositeOperation = "copy";
      one.drawImage(input, 0, 0);
      one.globalCompositeOperation = "source-in";
      one.fillStyle = typeof values["color"] === "string" ? values["color"] : "#ffffff";
      one.fillRect(0, 0, width, height);
      const around = (radius: number, copies: number) => {
        for (let copy = 0; copy < copies; copy += 1) {
          const angle = (copy / copies) * Math.PI * 2;
          context.drawImage(canvas, Math.cos(angle) * radius, Math.sin(angle) * radius);
        }
      };
      const copies = Math.ceil((wide * Math.PI * 2) / COPY_STEP);
      around(wide, Math.min(Math.max(copies, FEWEST_COPIES), MOST_COPIES));
      // Fine parts are thinner than the line is wide, so the space between needs some as well.
      if (wide > 6) around(wide / 2, FEWEST_COPIES);
    }
    context.drawImage(input, 0, 0);
  },
  ({ values, pixelRatio, width, height, before }) =>
    roomier(before, Math.ceil(outlineOf({ values, pixelRatio, box: { width, height } })) + 1),
);

/** Where a shadow falls, in pixels: how far along x and y, and how soft it is. */
function shadowOf(frame: Pick<RoomFrame, "values" | "pixelRatio">) {
  const distance = lengthOf(frame, "distance");
  const angle = (numberOf(frame.values, "angle", 90) * Math.PI) / 180;
  return {
    x: Math.cos(angle) * distance,
    y: Math.sin(angle) * distance,
    blur: lengthOf(frame, "blur"),
    opacity: share(numberOf(frame.values, "opacity")),
  };
}

/**
 * 投影: the shape of the clip in one color behind it, off by `distance` the way `angle` says, where 0
 * is to the right and 90 down. It is as soft as CSS `box-shadow` with the same `blur`.
 */
export const shadow = drawnEffect(
  (context, frame) => {
    const { x, y, blur, opacity } = shadowOf(frame);
    if (opacity > 0) {
      const [red, green, blue] = colorOf(frame.values, "color", [0, 0, 0]);
      const part = (value: number) => Math.round(value * 255);
      context.shadowColor = `rgb(${part(red)} ${part(green)} ${part(blue)} / ${opacity})`;
      context.shadowOffsetX = x;
      context.shadowOffsetY = y;
      context.shadowBlur = blur;
    }
    context.drawImage(frame.input, 0, 0);
    context.shadowColor = "transparent";
    context.shadowOffsetX = 0;
    context.shadowOffsetY = 0;
    context.shadowBlur = 0;
  },
  (frame): Room => {
    const { before } = frame;
    const { x, y, blur, opacity } = shadowOf(frame);
    if (opacity <= 0) return before;
    // The canvas blurs a shadow with half of `blur` as its standard deviation.
    const soft = blur * 1.5;
    return {
      left: before.left + whole(soft - x),
      top: before.top + whole(soft - y),
      right: before.right + whole(soft + x),
      bottom: before.bottom + whole(soft + y),
    };
  },
);

/**
 * 倒影: the clip upside down below itself, as on a polished table, getting weaker over `length`, a
 * share of the height of its box, and `gap` below it.
 */
export const reflection = drawnEffect(
  (context, frame, spare) => {
    const { input, values, box } = frame;
    context.drawImage(input, 0, 0);
    const opacity = share(numberOf(values, "opacity"));
    const long = Math.ceil(share(numberOf(values, "length", 0.4)) * box.height);
    if (opacity <= 0 || long < 1) return;
    const gap = lengthOf(frame, "gap");
    const wide = Math.max(Math.ceil(box.width), 1);
    const { canvas, context: mirror } = spare;
    canvas.width = wide;
    canvas.height = long;
    mirror.setTransform(1, 0, 0, -1, 0, box.height);
    mirror.drawImage(input, box.x, box.y, box.width, box.height, 0, 0, box.width, box.height);
    mirror.setTransform(1, 0, 0, 1, 0, 0);
    const fade = mirror.createLinearGradient(0, 0, 0, long);
    fade.addColorStop(0, `rgb(0 0 0 / ${opacity})`);
    fade.addColorStop(0.5, `rgb(0 0 0 / ${opacity * 0.3})`);
    fade.addColorStop(1, "rgb(0 0 0 / 0)");
    mirror.globalCompositeOperation = "destination-in";
    mirror.fillStyle = fade;
    mirror.fillRect(0, 0, wide, long);
    mirror.globalCompositeOperation = "source-over";
    // Behind the clip, so that a shadow or anything else already there stays on top.
    context.globalCompositeOperation = "destination-over";
    context.drawImage(canvas, box.x, box.y + box.height + gap);
  },
  (frame) => {
    const { values, height, before } = frame;
    if (share(numberOf(values, "opacity")) <= 0) return before;
    const long = Math.ceil(share(numberOf(values, "length", 0.4)) * height);
    return { ...before, bottom: before.bottom + long + Math.ceil(lengthOf(frame, "gap")) };
  },
);

/** 镜像翻转: left and right change places, or top and bottom, around the middle of the box. */
export const flip = drawnEffect(
  (context, { input, values, box }) => {
    const across = values["horizontal"] === true;
    const down = values["vertical"] === true;
    context.setTransform(
      across ? -1 : 1,
      0,
      0,
      down ? -1 : 1,
      across ? box.x * 2 + box.width : 0,
      down ? box.y * 2 + box.height : 0,
    );
    context.drawImage(input, 0, 0);
  },
  ({ before }) => {
    // What is around the box on one side goes to the other.
    const across = Math.max(before.left, before.right);
    const down = Math.max(before.top, before.bottom);
    return { left: across, right: across, top: down, bottom: down };
  },
);

/** 暗角: the corners get darker, or go to another color, from a soft oval in the middle outwards. */
export const vignette = drawnEffect((context, { input, values, width, height, box }) => {
  context.drawImage(input, 0, 0);
  const amount = share(numberOf(values, "amount"));
  if (amount <= 0) return;
  const [red, green, blue] = colorOf(values, "color", [0, 0, 0]).map((part) =>
    Math.round(part * 255),
  );
  // Where it starts and where it is all there, as shares of the way to a corner.
  const start = share(numberOf(values, "size", 0.5)) * 0.9;
  const end = start + 0.15 + share(numberOf(values, "softness", 0.6)) * 0.9;
  const reach = Math.max(end, 1);
  context.globalCompositeOperation = "source-atop";
  context.setTransform(
    (box.width / 2) * Math.SQRT2,
    0,
    0,
    (box.height / 2) * Math.SQRT2,
    box.x + box.width / 2,
    box.y + box.height / 2,
  );
  const gradient = context.createRadialGradient(0, 0, 0, 0, 0, reach);
  const STOPS = 16;
  gradient.addColorStop(0, `rgb(${red} ${green} ${blue} / 0)`);
  for (let stop = 0; stop <= STOPS; stop += 1) {
    const at = stop / STOPS;
    const strength = amount * at * at * (3 - 2 * at);
    const place = Math.min((start + (end - start) * at) / reach, 1);
    gradient.addColorStop(place, `rgb(${red} ${green} ${blue} / ${strength})`);
  }
  context.fillStyle = gradient;
  // As far as what is around the box, which gets as dark as the corners.
  context.fillRect(-width, -height, width * 2, height * 2);
});
