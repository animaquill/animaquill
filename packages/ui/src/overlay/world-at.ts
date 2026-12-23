import {
  buildRenderPlan,
  invert,
  transformPoint,
  type Point,
  type ProjectStore,
  type Size,
} from "@animaquill/core";
import type { QualitySnapshot } from "../preview/quality.ts";
import type { TimelineEditor } from "../timeline/editor.ts";
import { worldToScreen } from "./screen.ts";

interface Sources {
  readonly session: { readonly store: ProjectStore | undefined };
  readonly timeline: TimelineEditor;
  readonly previewQuality: { getSnapshot(): QualitySnapshot };
}

/** Where in the world a point of the preview is, whose frame is as large as this. */
export function worldAt(
  { session, timeline, previewQuality }: Sources,
  frame: Size,
  point: Point,
): Point | undefined {
  const { model } = timeline;
  const state = session.store?.getState();
  const { size } = previewQuality.getSnapshot();
  const plan = state && model && buildRenderPlan(state, model.id);
  if (!plan || !size) return undefined;
  const toScreen = worldToScreen(plan, { frame, ...size }, timeline.shownFrame / model.rate.fps);
  const toWorld = toScreen && invert(toScreen);
  return toWorld && transformPoint(toWorld, point);
}
