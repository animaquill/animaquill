import { spring } from "./math.ts";

export const springs = {
  soft: spring({ bounce: 0.12, duration: 0.7 }),
  pop: spring({ bounce: 0.35, duration: 0.6 }),
  bouncy: spring({ bounce: 0.6, duration: 0.7 }),
};
