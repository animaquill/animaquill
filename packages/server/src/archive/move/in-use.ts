import { ProjectStore } from "@animaquill/core";
import { hexDigestOf } from "@animaquill/schema";
import { and, asc, desc, eq, gt, inArray, lte } from "drizzle-orm";
import type { Executor } from "../../database.ts";
import {
  lfsObjects,
  lfsUploads,
  projectSnapshots,
  projectUpdates,
  projects,
} from "../../schema.ts";

/**
 * The large files a project uses now, as a move to GitHub goes by them (archive/move/): one of
 * these that GitHub does not take stops the move, as the project would lack it there; any other
 * that GitHub does not take stays behind in the repository here, as only its history names it.
 *
 * In use: what the pointers of the head of the repository here name (`atHead`); what the working
 * copy names, as people edit it now, archived or not (the hashes of its assets), where the platform
 * has it, and otherwise nothing more (let go of, or being made again: the head is the project
 * then); and uploads into the repository here on their way, which no asset may name yet.
 * Not in use: a file an asset had before it was replaced, which the platform noted as it was
 * uploaded (`lfs_objects`) and nothing names any more but the history.
 *
 * Where the working copy cannot be read, every object the platform noted for the repository counts
 * as in use: a move rather stops than leaves a file the project may use behind.
 */
export const inUseOf = async (
  db: Executor,
  projectId: string,
  fromRepoId: number,
  atHead: ReadonlySet<string>,
): Promise<Set<string>> => {
  const used = new Set(atHead);
  const uploads = await db
    .select({ oid: lfsUploads.oid })
    .from(lfsUploads)
    .where(
      and(
        eq(lfsUploads.projectId, projectId),
        eq(lfsUploads.provider, "local"),
        eq(lfsUploads.repoId, fromRepoId),
        inArray(lfsUploads.state, ["receiving", "received", "pushing"]),
      ),
    );
  for (const { oid } of uploads) used.add(oid);
  const copy = await workingCopyHashes(db, projectId).catch(() => null);
  if (copy === null) {
    const known = await db
      .select({ oid: lfsObjects.oid })
      .from(lfsObjects)
      .where(and(eq(lfsObjects.provider, "local"), eq(lfsObjects.repoId, fromRepoId)));
    for (const { oid } of known) used.add(oid);
  } else for (const oid of copy) used.add(oid);
  return used;
};

/**
 * The hashes of the assets of a project's working copy, as SHA-256 in hexadecimal (the oids of Git
 * LFS): empty where the platform does not have the copy now. Rejects where it does and the copy
 * does not read whole.
 */
export const workingCopyHashes = async (db: Executor, projectId: string): Promise<Set<string>> => {
  const [project] = await db
    .select({ head: projects.head, copyState: projects.copyState })
    .from(projects)
    .where(eq(projects.id, projectId));
  if (!project) throw new Error(`no project ${projectId}`);
  if (project.copyState !== "live") return new Set();
  const [snapshot] = await db
    .select({ seq: projectSnapshots.seq, state: projectSnapshots.state })
    .from(projectSnapshots)
    .where(and(eq(projectSnapshots.projectId, projectId), eq(projectSnapshots.reason, "compact")))
    .orderBy(desc(projectSnapshots.seq))
    .limit(1);
  const after = snapshot?.seq ?? 0;
  const rows = await db
    .select({ seq: projectUpdates.seq, data: projectUpdates.data })
    .from(projectUpdates)
    .where(
      and(
        eq(projectUpdates.projectId, projectId),
        gt(projectUpdates.seq, after),
        lte(projectUpdates.seq, project.head),
      ),
    )
    .orderBy(asc(projectUpdates.seq));
  if (after + rows.length !== project.head || rows.some((row, at) => row.seq !== after + at + 1))
    throw new Error(`the working copy of ${projectId} misses updates`);
  const { store } = ProjectStore.fromUpdates([
    ...(snapshot ? [snapshot.state] : []),
    ...rows.map((row) => row.data),
  ]);
  if (!store || store.isMissingUpdates) {
    store?.destroy();
    throw new Error(`the working copy of ${projectId} does not read`);
  }
  try {
    const hashes = new Set<string>();
    for (const asset of Object.values(store.getState().assets ?? {})) {
      const hex = asset.hash === undefined ? undefined : hexDigestOf(asset.hash);
      if (hex !== undefined) hashes.add(hex);
    }
    return hashes;
  } finally {
    store.destroy();
  }
};
