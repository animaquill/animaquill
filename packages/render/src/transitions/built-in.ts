import blinds from "./blinds.ts";
import blur from "./blur.ts";
import type { TransitionCode } from "./code.ts";
import cover from "./cover.ts";
import dip from "./dip.ts";
import fade from "./fade.ts";
import { spin, whip, zoom } from "./motion.ts";
import pop from "./pop.ts";
import push from "./push.ts";
import shape from "./shape.ts";
import slide from "./slide.ts";
import { glitch, leak, pixelate } from "./style.ts";
import wipe from "./wipe.ts";

export type { Corners, TransitionCode, TransitionFrame, TransitionHost } from "./code.ts";
export { GettingReady, Shaders } from "../shaders.ts";

/**
 * The code of the transitions that come with the editor, by name, as the project format has them.
 * What cannot be found is drawn as a fade, which the plan says already: see `PlannedTransition`.
 * Counted as the effects are (see `BUILT_IN_EFFECT_CODE`), most read each side a few times at most;
 * a blur up to 28 times in all, zoom and spin 36, pixelate and whip 32.
 */
export const BUILT_IN_CODE: Readonly<Record<string, TransitionCode>> = {
  fade,
  dip,
  blur,
  slide,
  pop,
  push,
  cover,
  zoom,
  spin,
  whip,
  wipe,
  shape,
  blinds,
  pixelate,
  glitch,
  leak,
};

export const codeOf = (type: string): TransitionCode =>
  (Object.hasOwn(BUILT_IN_CODE, type) ? BUILT_IN_CODE[type] : undefined) ?? fade;

/** Whether a transition is drawn by shaders, which a browser without WebGL 2 cannot run. */
export const transitionNeedsShaders = (type: string): boolean => codeOf(type).shaders === true;
