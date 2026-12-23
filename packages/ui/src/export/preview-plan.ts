import { outputPlan, type RenderPlan } from "@animaquill/core";

/** A plan with fewer pixels, no side of it longer than `side`: the same picture, made faster. */
export function smallPlan(plan: RenderPlan, side: number): RenderPlan {
  const scale = Math.min(side / Math.max(plan.width, plan.height), 1);
  return outputPlan(plan, {
    width: Math.max(Math.round(plan.width * scale), 1),
    height: Math.max(Math.round(plan.height * scale), 1),
    fps: plan.scenes.fps,
    fit: "bars",
  });
}
