import { clear, contextOf, numberOf, type EffectCode } from "./code.ts";

const share = (value: number) => Math.min(Math.max(value, 0), 1);

/**
 * 裁切: shares of the box go at its sides and become transparent, with what is past those sides. A
 * side with nothing cropped keeps what is there, such as a shadow. The box stays as large as it is,
 * so that what is left stays where it was, and anything after this, also a transform, sees it so.
 * Sides that meet leave nothing.
 */
const crop: EffectCode = (aq) => {
  const context = contextOf(aq.canvas);
  aq.render(({ input, values, width, height, box }) => {
    clear(context, width, height);
    // A side that is not cropped keeps what is outside the box as well, such as a shadow.
    const side = (name: string) => share(numberOf(values, name));
    const left = side("left") > 0 ? box.x + side("left") * box.width : 0;
    const right = side("right") > 0 ? box.x + (1 - side("right")) * box.width : width;
    const top = side("top") > 0 ? box.y + side("top") * box.height : 0;
    const bottom = side("bottom") > 0 ? box.y + (1 - side("bottom")) * box.height : height;
    if (side("left") + side("right") >= 1 || side("top") + side("bottom") >= 1) return;
    context.save();
    context.beginPath();
    context.rect(left, top, right - left, bottom - top);
    context.clip();
    context.drawImage(input, 0, 0);
    context.restore();
  });
};

export default crop;
