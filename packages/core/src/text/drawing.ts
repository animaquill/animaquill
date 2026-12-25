/**
 * What drawing a text takes, for the compositor and whatever else loads little: nothing here may
 * bring in Yjs or Zod.
 */
export {
  layoutText,
  type Measure,
  type TextContent,
  type TextFont,
  type TextGlyph,
  type TextLayout,
  type TextLine,
} from "./layout.ts";
export {
  AT_REST,
  isInMotion,
  motionReach,
  textPosesAt,
  type MovingText,
  type TextCursor,
  type TextMotion,
  type TextMotions,
  type TextPose,
  type TextPoses,
  type TextSpan,
} from "./motion.ts";
export { heldPop, popReach, popsAt, speakingAt, withPops, type SpokenPop } from "./spoken.ts";
export { layoutStyleIn, textLookAt, type TextLayoutStyle, type TextLook } from "./style.ts";
