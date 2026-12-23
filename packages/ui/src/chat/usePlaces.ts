import type { ChatEntry } from "@animaquill/agent";
import { aiTask } from "@animaquill/core";
import { useSyncExternalStore } from "react";
import { useWorkbench } from "../app/context.ts";
import { placesOf, summaryOf } from "./summary.ts";

/**
 * How many places a turn changed that are in the project now, as its card says it: less once people
 * took some of them back, and none where all of it went.
 */
export function usePlaces(turn: {
  readonly task: string;
  readonly entries: readonly ChatEntry[];
}): number {
  const { changes, undo } = useWorkbench();
  return useSyncExternalStore(undo.subscribe, () => {
    const tally = changes.tallyOf(aiTask(turn.task));
    if (!tally) return placesOf(summaryOf(turn.entries));
    return tally.undone ? 0 : tally.count;
  });
}
