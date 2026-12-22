import { mergeUpdates, ProjectStore } from "@animaquill/core";
import type { FolderRecords, ProjectLibrary } from "@animaquill/host";
import { CURRENT_FORMAT_VERSION } from "@animaquill/schema";

/**
 * Renames a project from the start page, without opening it: the same "project.rename" as in the
 * project, made on what its log has, and written into the log as a change of people, the way a
 * window writes one. A window that has the project open hears it through the log, as any change of
 * another window. A folder gets the name in its file the next time it opens, from the log: only the
 * window that writes a folder writes it, see `FolderSession`.
 */

export type RenameOutcome =
  | "renamed"
  /** It is called that already. */
  | "unchanged"
  /** Nothing usable is in its log. */
  | "unreadable"
  /** It is of a newer editor, which this one must not write to. */
  | "tooNew"
  /** It is locked, see the tags of a project: nothing about it changes until it is unlocked. */
  | "locked"
  /** The name is not one a project can have, or the log could not be written. */
  | "failed";

export interface RenameOptions {
  readonly projects: Pick<ProjectLibrary, "open">;
  /** The folders this browser knows, which say what each is called, see `FolderRecord.name`. */
  readonly records?: Pick<FolderRecords, "get" | "put">;
}

/** Renames what this browser keeps by `key`. Never rejects. */
export async function renameUnopened(
  key: string,
  name: string,
  { projects, records }: RenameOptions,
): Promise<RenameOutcome> {
  const wanted = name.trim();
  if (wanted === "") return "failed";
  let log;
  try {
    log = await projects.open(key);
  } catch (error) {
    console.warn("The project to rename could not be opened", error);
    return "unreadable";
  }
  let store: ProjectStore | undefined;
  try {
    const updates = await log.load();
    store = ProjectStore.fromUpdates(updates).store;
    if (!store) return "unreadable";
    const { manifest } = store.getState();
    if (manifest.formatVersion > CURRENT_FORMAT_VERSION) return "tooNew";
    if (manifest.name === wanted) return "unchanged";
    const made: Uint8Array[] = [];
    const stop = store.onLocalUpdate((update) => made.push(update));
    const result = store.execute({ type: "project.rename", params: { name: wanted } });
    stop();
    if (!result.ok && result.error.code === "project-locked") return "locked";
    if (!result.ok || made.length === 0) return "failed";
    await log.append(made.length === 1 ? (made[0] as Uint8Array) : mergeUpdates(made), wanted);
    // What lists show it by: the log says it already for itself.
    const record = await records?.get(key).catch(() => undefined);
    if (record) await records?.put({ ...record, name: wanted }).catch(() => {});
    return "renamed";
  } catch (error) {
    console.warn("The project could not be renamed", error);
    return "failed";
  } finally {
    store?.destroy();
    log.close();
  }
}
