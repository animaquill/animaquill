import { USER, type Origin } from "./origin.ts";

/**
 * Who made a change, in short: the person at the editor, a batch of files that changed in the
 * project folder, an AI task, or something else. Only "user" is a person, see `USER`.
 */
export type SourceKind = "user" | "folder" | "ai" | "other";

export const sourceKindOf = (origin: Origin): SourceKind => {
  if (origin === USER) return "user";
  if (origin.startsWith("folder:")) return "folder";
  if (origin.startsWith("ai:")) return "ai";
  return "other";
};
