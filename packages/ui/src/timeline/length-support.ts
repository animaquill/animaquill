import type { ProjectStore } from "@animaquill/core";

/**
 * For tests of what goes on at moments of a timeline, whatever is on it: the main timeline stays at
 * least that long, where a new one is as long as its clips. Not by a person, so it is no step to undo.
 */
export function fixLength(store: ProjectStore, seconds = 10): void {
  const section = Object.keys(store.getState().timelines["main"]?.sections ?? {}).at(-1);
  const params = { timeline: "main", section, duration: String(seconds) };
  const result = store.execute({ type: "section.update", params }, { origin: "test" });
  if (!result.ok) throw new Error(result.error.code);
}
