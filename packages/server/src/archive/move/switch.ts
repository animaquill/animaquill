import { and, count, eq, inArray, sql } from "drizzle-orm";
import type { Tx } from "../../database.ts";
import {
  archives,
  lfsObjects,
  lfsUploads,
  projectRepos,
  projects,
  repoConflicts,
  repoMerges,
  repoMoveObjects,
  repoMoves,
  type MovedFrom,
} from "../../schema.ts";
import { lockProject } from "../../sync/hub.ts";
import { notifyLink } from "../links.ts";
import type { LfsObject } from "../repo-host.ts";
import { inUseOf } from "./in-use.ts";

/**
 * The one transaction that switches a project from its repository of the server's own to the one
 * on GitHub its history and large files were moved to (archive/move/mover.ts), once everything was
 * found there: every row that names the repository by `(provider, repo_id)` names the new one from
 * then on, in place. The commits are the same ones there (the history went as it was, every SHA
 * the same), so what the rows say of them stays: `head_sha`, `merged_sha`, `archived_seq`,
 * `merge_floor`, the archives and the merges. Archiving, merging, restoring and letting go of the
 * working copy then go to GitHub as for any project saved there, and see what was before as theirs:
 * without moving `archives` and `repo_merges` along, an archive would not see the merges of the
 * repository any more and would write back what one took out.
 *
 * Nothing changes where anything is not as it was when GitHub was checked: the link is not that one
 * any more, its branch moved, archiving is paused, a merge or a conflict waits, the working copy is
 * being made, an upload is being put into the repository here, or the platform knows an object of
 * Git LFS there that did not go. Then it says why, and the move tries again later.
 */

export interface SwitchTarget {
  readonly projectId: string;
  readonly fromRepoId: number;
  readonly fromDir: string;
  readonly installationId: number;
  readonly repoId: number;
  readonly ownerId: number;
  readonly ownerLogin: string;
  readonly name: string;
  readonly branch: string;
  readonly private: boolean;
  readonly createdHere: boolean;
  readonly byUser: string | null;
}

export interface Verified {
  /** The commit GitHub's branch was found at: the project's `head_sha` (or `merged_sha`). */
  readonly tip: string | undefined;
  /** The objects of Git LFS found on GitHub, each as large as it is. */
  readonly objects: readonly LfsObject[];
  /** The objects the pointers of the head name, of what the project uses now (in-use.ts). */
  readonly atHead: ReadonlySet<string>;
}

/** Why the switch did not happen now: it is tried again. */
export class NotSwitched extends Error {
  override name = "NotSwitched";
  readonly why: string;
  /** For "tooLargeInUse": which objects. */
  readonly oids: readonly string[];
  constructor(why: string, oids: readonly string[] = []) {
    super(why);
    this.why = why;
    this.oids = oids;
  }
}

/**
 * Switches the project, in `tx`, see above. Rejects with `NotSwitched` (the transaction is to be
 * rolled back then: nothing it did stays) where anything is not as it was.
 */
export const switchToGitHub = async (
  tx: Tx,
  move: SwitchTarget,
  verified: Verified,
  at: Date,
): Promise<void> => {
  const { projectId } = move;
  await lockProject(tx, projectId);
  const [link] = await tx
    .select()
    .from(projectRepos)
    .where(eq(projectRepos.projectId, projectId))
    .for("update");
  if (
    !link ||
    link.provider !== "local" ||
    link.repoId !== move.fromRepoId ||
    link.localDir !== move.fromDir
  )
    throw new NotSwitched("linkChanged");
  // What GitHub's branch has is what the project is archived to, or what was merged into it since.
  const tip = verified.tip;
  if (tip === undefined ? link.headSha !== null : tip !== (link.mergedSha ?? link.headSha))
    throw new NotSwitched("headMoved");
  if (link.state !== "ready") throw new NotSwitched("paused");
  if (link.pendingSha !== null) throw new NotSwitched("pending");
  if (link.mergeFrom !== null || link.dropping !== null) throw new NotSwitched("merging");
  const [project] = await tx
    .select({ copyState: projects.copyState })
    .from(projects)
    .where(eq(projects.id, projectId))
    .for("update");
  if (!project) throw new NotSwitched("gone");
  if (project.copyState === "restoring") throw new NotSwitched("restoring");
  const [merges] = await tx
    .select({ n: count() })
    .from(repoMerges)
    .where(and(eq(repoMerges.projectId, projectId), eq(repoMerges.state, "ready")));
  if ((merges?.n ?? 0) > 0) throw new NotSwitched("merging");
  const [conflicts] = await tx
    .select({ n: count() })
    .from(repoConflicts)
    .where(and(eq(repoConflicts.projectId, projectId), eq(repoConflicts.state, "open")));
  if ((conflicts?.n ?? 0) > 0) throw new NotSwitched("conflicts");
  const [moving] = await tx
    .select({ phase: repoMoves.phase })
    .from(repoMoves)
    .where(eq(repoMoves.projectId, projectId))
    .for("update");
  if (moving?.phase !== "switching") throw new NotSwitched("notSwitching");

  const from = { provider: "local" as const, repoId: move.fromRepoId };
  const to = { provider: "github" as const, repoId: move.repoId };
  const ofOld = (
    table: typeof lfsUploads | typeof lfsObjects | typeof archives | typeof repoMerges,
  ) => and(eq(table.provider, from.provider), eq(table.repoId, from.repoId));
  // Uploads on their way go on into GitHub: their staging files stay, the worker puts them there.
  // First, so that one the worker takes meanwhile waits for this, and is taken as GitHub's then.
  await tx
    .update(lfsUploads)
    .set({ ...to, updatedAt: at })
    .where(
      and(
        eq(lfsUploads.projectId, projectId),
        ofOld(lfsUploads),
        inArray(lfsUploads.state, ["receiving", "received"]),
      ),
    );
  // One being put into the repository here now would be in neither.
  const [pushing] = await tx
    .select({ n: count() })
    .from(lfsUploads)
    .where(and(ofOld(lfsUploads), eq(lfsUploads.state, "pushing")));
  if ((pushing?.n ?? 0) > 0) throw new NotSwitched("uploading");
  // Every object the platform knows the repository here to have went, or is known not to be there.
  const found = new Map(verified.objects.map((object) => [object.oid, object.size]));
  const known = await tx
    .select({ oid: lfsObjects.oid, size: lfsObjects.size })
    .from(lfsObjects)
    .where(ofOld(lfsObjects));
  const left = await tx.execute<{ oid: string }>(sql`
    select o.oid from ${lfsObjects} o
    left join repo_move_objects m on m.project_id = ${projectId} and m.oid = o.oid
    where o.provider = 'local' and o.repo_id = ${from.repoId}
      and (m.state is null or m.state = 'waiting')`);
  if (left.rows.length > 0) throw new NotSwitched("objectsLeft");
  // Nor one the project uses now that GitHub did not take (in-use.ts), as it is now, in here: one
  // only the history names stays behind, in the repository here.
  const refused = await tx
    .select({ oid: repoMoveObjects.oid })
    .from(repoMoveObjects)
    .where(and(eq(repoMoveObjects.projectId, projectId), eq(repoMoveObjects.state, "tooLarge")));
  if (refused.length > 0) {
    const inUse = await inUseOf(tx, projectId, from.repoId, verified.atHead);
    const used = refused.filter((object) => inUse.has(object.oid)).map((object) => object.oid);
    if (used.length > 0) throw new NotSwitched("tooLargeInUse", used);
  }
  for (const object of known)
    if (found.has(object.oid) && found.get(object.oid) !== object.size)
      throw new NotSwitched("objectsLeft");

  const movedFrom: MovedFrom = {
    provider: "local",
    repoId: move.fromRepoId,
    dir: move.fromDir,
    at: at.toISOString(),
    sha: tip ?? null,
  };
  await tx
    .update(projectRepos)
    .set({
      provider: "github",
      installationId: move.installationId,
      repoId: move.repoId,
      ownerId: move.ownerId,
      ownerLogin: move.ownerLogin,
      name: move.name,
      branch: move.branch,
      private: move.private,
      createdHere: move.createdHere,
      localDir: null,
      verifiedAt: null,
      checkedAt: at,
      linkedBy: move.byUser,
      linkedAt: at,
      movedFrom,
      failures: 0,
      nextAttemptAt: null,
      transientSince: null,
      unusableSince: null,
      unusableSeenAt: null,
      recheckAt: null,
      rechecks: 0,
      recheckedAt: null,
      goneCause: null,
    })
    .where(eq(projectRepos.projectId, projectId));
  // The same commits, there now: GitHub's links work for the archives before too, and the
  // archiver finds the merges of "the same repository" where they were.
  await tx
    .update(archives)
    .set(to)
    .where(and(eq(archives.projectId, projectId), ofOld(archives)));
  await tx
    .update(repoMerges)
    .set(to)
    .where(and(eq(repoMerges.projectId, projectId), ofOld(repoMerges)));
  for (let index = 0; index < verified.objects.length; index += 1000)
    await tx
      .insert(lfsObjects)
      .values(
        verified.objects
          .slice(index, index + 1000)
          .map((object) => ({ ...to, oid: object.oid, size: object.size, confirmedAt: at })),
      )
      .onConflictDoNothing();
  // Those of the repository here stay noted: the old copy keeps them on its disk until people take
  // it away, and what the storage here has used counts them as ever.
  await tx
    .update(repoMoves)
    .set({ phase: "done", reason: null, detail: null, finishedAt: at, updatedAt: at })
    .where(eq(repoMoves.projectId, projectId));
  await notifyLink(tx, [projectId]);
};
