import { deflateSync } from "node:zlib";
import { readLfsPointer, LFS_POINTER_MAX_BYTES } from "@animaquill/schema";
import type { MovePlan } from "../../schema.ts";
import { EMPTY_TREE, isTreeMode, type GitObject, type Objects } from "../local/objects.ts";
import { RepoPaused, type LfsObject } from "../repo-host.ts";

/**
 * What moving a repository of the server's own to GitHub takes, read from its history alone: every
 * commit its branch reaches (not only the first parents), every tree and file of them, and the
 * pointers of Git LFS among the files. Read only, without the lock of archives: a repository's
 * objects are only ever added to, so a branch that moves meanwhile leaves what was read as it was.
 *
 * What GitHub does not take keeps a project from moving at all (`blockers`): a file of more than
 * 100 MiB (GH001), a file under `.github/workflows/`, which the App may not write, and an object
 * of Git LFS larger than GitHub's 2 GiB that the project uses now. One that only the history has
 * stays behind, in the repository here.
 */

/** The largest file GitHub takes into Git. */
export const GIT_FILE_MOST = 100 * 1024 * 1024;
/** The largest object GitHub's large file storage takes. */
export const LFS_OBJECT_MOST = 2 * 1024 ** 3;
/** Paths a blocker names at most. */
const PATHS_MOST = 20;

/**
 * An object, which has to be there: the empty tree also where a repository does not keep it, as
 * Git knows it by its name.
 */
export const objectOf = async (objects: Objects, sha: string): Promise<GitObject> => {
  const object = await objects.find(sha);
  if (object) return object;
  if (sha === EMPTY_TREE) return { type: "tree", data: Buffer.alloc(0) };
  throw new RepoPaused("broken", `the object ${sha} is not there`);
};

/** A commit as the history has it. */
export interface HistoryCommit {
  readonly tree: string;
  readonly parents: readonly string[];
}

/** The history of a branch, as `readHistory` finds it. */
export interface History {
  readonly head: string | undefined;
  /** Every commit the branch reaches, by its name. */
  readonly commits: ReadonlyMap<string, HistoryCommit>;
  /** The first parents from the first commit to the head, in that order. */
  readonly chain: readonly string[];
  /** Objects of Git, and what they come to deflated. */
  readonly objects: number;
  readonly gitBytes: number;
  /** The objects of Git LFS its pointers name, with a path of each. */
  readonly pointers: ReadonlyMap<string, { readonly size: number; readonly path: string }>;
  /** The oids the pointers of the head name: what the project has now. */
  readonly atHead: ReadonlySet<string>;
  readonly largeFiles: readonly string[];
  readonly workflows: readonly string[];
}

/** Reads a history through, see above. Rejects as the objects do where it does not read. */
export const readHistory = async (
  objects: Objects,
  head: string | undefined,
  /** The largest file GitHub takes, which a test makes smaller. */
  gitFileMost = GIT_FILE_MOST,
): Promise<History> => {
  const commits = new Map<string, HistoryCommit>();
  const chain: string[] = [];
  const pointers = new Map<string, { size: number; path: string }>();
  const atHead = new Set<string>();
  const largeFiles: string[] = [];
  const workflows: string[] = [];
  const seen = new Set<string>();
  let gitBytes = 0;
  if (head === undefined)
    return { head, commits, chain, objects: 0, gitBytes, pointers, atHead, largeFiles, workflows };
  const blobOf = async (sha: string) => {
    const peeked = await objects.peek(sha);
    if (!peeked) throw new RepoPaused("broken", `the blob ${sha} is not there`);
    if (peeked.type !== "blob") throw new RepoPaused("broken", `${sha} is no blob`);
    return peeked;
  };
  const counted = (data: Buffer) => {
    gitBytes += deflateSync(data, { level: 1 }).length + 4;
  };
  const walkTree = async (tree: string, prefix: string) => {
    if (seen.has(tree)) return;
    seen.add(tree);
    const object = await objectOf(objects, tree);
    if (object.type !== "tree") throw new RepoPaused("broken", `${tree} is not a tree`);
    counted(object.data);
    for (const item of await objects.tree(tree)) {
      const path = `${prefix}${item.name}`;
      if (isTreeMode(item.mode)) await walkTree(item.sha, `${path}/`);
      else if (item.mode === "160000") continue;
      else {
        if (path.startsWith(".github/workflows/") && workflows.length < PATHS_MOST)
          workflows.push(path);
        if (seen.has(item.sha)) continue;
        seen.add(item.sha);
        // Only how large a file is, without reading it: only a small one can be a pointer.
        const peeked = await blobOf(item.sha);
        gitBytes += peeked.stored ?? Math.ceil(peeked.size * 0.6) + 4;
        if (peeked.size > gitFileMost && largeFiles.length < PATHS_MOST) largeFiles.push(path);
        if (peeked.size < LFS_POINTER_MAX_BYTES && item.mode !== "120000") {
          const blob = await objects.get(item.sha, "blob");
          const pointer = readLfsPointer(blob.toString("utf8"));
          if (pointer && !pointers.has(pointer.oid))
            pointers.set(pointer.oid, { size: pointer.size, path });
        }
      }
    }
  };
  /** The pointers of a tree, wherever they are in it: for the head. */
  const pointersAt = async (tree: string, prefix: string) => {
    for (const item of await objects.tree(tree)) {
      const path = `${prefix}${item.name}`;
      if (isTreeMode(item.mode)) await pointersAt(item.sha, `${path}/`);
      else if (item.mode !== "160000" && item.mode !== "120000") {
        if ((await blobOf(item.sha)).size >= LFS_POINTER_MAX_BYTES) continue;
        const blob = await objects.get(item.sha, "blob");
        const pointer = readLfsPointer(blob.toString("utf8"));
        if (pointer) {
          atHead.add(pointer.oid);
          if (!pointers.has(pointer.oid)) pointers.set(pointer.oid, { size: pointer.size, path });
        }
      }
    }
  };
  // The first parents, from the head back.
  for (let at: string | undefined = head; at !== undefined;) {
    const commit = await objects.commit(at);
    if (!commit) throw new RepoPaused("broken", `the commit ${at} is not there`);
    chain.push(at);
    at = commit.parents[0];
  }
  chain.reverse();
  // Every commit, from the head.
  const queue = [head];
  while (queue.length > 0) {
    const sha = queue.pop() as string;
    if (commits.has(sha)) continue;
    const object = await objects.find(sha);
    if (!object || object.type !== "commit")
      throw new RepoPaused("broken", `the commit ${sha} is not there`);
    const commit = await objects.commit(sha);
    if (!commit) throw new RepoPaused("broken", `the commit ${sha} is not there`);
    commits.set(sha, { tree: commit.tree, parents: commit.parents });
    counted(object.data);
    await walkTree(commit.tree, "");
    // What the project has now: the pointers of the head, wherever their files were seen first.
    if (sha === head) await pointersAt(commit.tree, "");
    queue.push(...commit.parents);
  }
  return {
    head,
    commits,
    chain,
    objects: seen.size + commits.size,
    gitBytes,
    pointers,
    atHead,
    largeFiles,
    workflows,
  };
};

/** The objects of Git LFS that go, as `planMove` finds them. */
export interface LfsToMove {
  /** There, and taken by GitHub. */
  readonly moving: readonly LfsObject[];
  /** Named, and not there (or not as large) in the repository here. */
  readonly missing: readonly LfsObject[];
  /** Larger than GitHub takes. */
  readonly tooLarge: readonly (LfsObject & { readonly inUse: boolean })[];
}

/**
 * What a move takes: the history, and the objects of Git LFS of its pointers and of those the
 * platform noted for the repository (`known`, `lfs_objects`: uploads not archived yet, and files
 * assets had before), each looked for in the repository (`sizesHere`). `inUse`: what the project
 * uses now (in-use.ts), whose files larger than GitHub takes keep it from moving; the others stay
 * behind. Without it, the head and everything noted, which keeps back more than it has to.
 */
export const planMove = async (
  history: History,
  known: readonly LfsObject[],
  sizesHere: (objects: readonly LfsObject[]) => Promise<readonly (number | undefined)[]>,
  inUse: ReadonlySet<string> = new Set([...history.atHead, ...known.map((object) => object.oid)]),
  lfsObjectMost = LFS_OBJECT_MOST,
): Promise<{ readonly plan: MovePlan; readonly lfs: LfsToMove }> => {
  const wanted = new Map<string, number>();
  for (const [oid, { size }] of history.pointers) wanted.set(oid, size);
  for (const object of known) wanted.set(object.oid, object.size);
  const all = [...wanted].map(([oid, size]) => ({ oid, size }));
  const sizes: (number | undefined)[] = [];
  for (let at = 0; at < all.length; at += 500)
    sizes.push(...(await sizesHere(all.slice(at, at + 500))));
  const moving: LfsObject[] = [];
  const missing: LfsObject[] = [];
  const tooLarge: (LfsObject & { inUse: boolean })[] = [];
  for (const [index, object] of all.entries()) {
    if (sizes[index] !== object.size) missing.push(object);
    else if (object.size > lfsObjectMost)
      tooLarge.push({ ...object, inUse: inUse.has(object.oid) });
    else moving.push(object);
  }
  // A path of the history that names it, for people: one not archived yet has none.
  const withPath = (object: LfsObject) => {
    const path = history.pointers.get(object.oid)?.path;
    return path === undefined ? object : { ...object, path };
  };
  const blockers: { code: string; paths?: string[] }[] = [];
  if (history.largeFiles.length > 0)
    blockers.push({ code: "largeFile", paths: [...history.largeFiles] });
  if (history.workflows.length > 0)
    blockers.push({ code: "workflows", paths: [...history.workflows] });
  const used = tooLarge.filter((object) => object.inUse);
  if (used.length > 0)
    blockers.push({
      code: "lfsTooLarge",
      paths: used
        .slice(0, PATHS_MOST)
        .map((object) => history.pointers.get(object.oid)?.path ?? object.oid),
    });
  return {
    plan: {
      head: history.head ?? null,
      commits: history.commits.size,
      gitBytes: history.gitBytes,
      lfs: {
        count: moving.length,
        bytes: moving.reduce((sum, object) => sum + object.size, 0),
        missing: missing.length,
        tooLargeHistory: tooLarge
          .filter((object) => !object.inUse)
          .map(({ oid, size }) => withPath({ oid, size })),
        tooLargeInUse: used.map(({ oid, size }) => withPath({ oid, size })),
      },
      blockers,
    },
    lfs: { moving, missing, tooLarge },
  };
};

/** A push of part of a history: up to `to`, a commit of the first parents, with these objects. */
export interface Chunk {
  readonly to: string;
  readonly shas: readonly string[];
  /** What the objects come to, before they are deflated. */
  readonly bytes: number;
}

/**
 * The next part of a history to push on top of `boundary` (a commit of the first parents the other
 * side has, with everything it reaches; undefined for nothing yet): the commits of the first parents
 * after it, one by one, until what they bring comes to `mostBytes` (at least one commit), each with
 * every commit it reaches that `boundary` does not (as one a merge brought in), and their trees and
 * files, but for those the tree of `boundary` has. As Git itself does it: a file an older commit had
 * and `boundary` does not can go again, which the other side takes all the same. Undefined where
 * there is nothing after `boundary`.
 */
export const nextChunk = async (
  objects: Objects,
  history: History,
  boundary: string | undefined,
  mostBytes: number,
): Promise<Chunk | undefined> => {
  const start = boundary === undefined ? 0 : history.chain.indexOf(boundary) + 1;
  if (boundary !== undefined && start === 0)
    throw new Error(`${boundary} is not one of the first parents`);
  if (start >= history.chain.length) return undefined;
  const commitOf = (sha: string) => {
    const commit = history.commits.get(sha);
    if (!commit) throw new RepoPaused("broken", `the commit ${sha} is not there`);
    return commit;
  };
  // What the other side has: every commit `boundary` reaches, and the objects of its tree.
  const there = new Set<string>();
  const excluded = new Set<string>();
  if (boundary !== undefined) {
    const queue = [boundary];
    while (queue.length > 0) {
      const sha = queue.pop() as string;
      if (there.has(sha)) continue;
      there.add(sha);
      queue.push(...commitOf(sha).parents);
    }
    const walk = async (tree: string) => {
      if (excluded.has(tree)) return;
      excluded.add(tree);
      for (const item of await objects.tree(tree))
        if (isTreeMode(item.mode)) await walk(item.sha);
        else if (item.mode !== "160000") excluded.add(item.sha);
    };
    await walk(commitOf(boundary).tree);
  }
  const shas: string[] = [];
  const taken = new Set<string>();
  let bytes = 0;
  const take = async (sha: string, kind: "commit" | "tree" | "blob") => {
    taken.add(sha);
    shas.push(sha);
    // How large, without reading a file that is large: the pack reads it as it goes.
    const peeked = sha === EMPTY_TREE ? { type: "tree", size: 0 } : await objects.peek(sha);
    if (!peeked) throw new RepoPaused("broken", `the object ${sha} is not there`);
    if (peeked.type !== kind) throw new RepoPaused("broken", `${sha} is no ${kind}`);
    bytes += peeked.size + 32;
  };
  const takeTree = async (tree: string) => {
    if (excluded.has(tree) || taken.has(tree)) return;
    await take(tree, "tree");
    for (const item of await objects.tree(tree)) {
      if (isTreeMode(item.mode)) await takeTree(item.sha);
      else if (item.mode !== "160000" && !excluded.has(item.sha) && !taken.has(item.sha))
        await take(item.sha, "blob");
    }
  };
  let to = history.chain[start] as string;
  for (let index = start; index < history.chain.length; index += 1) {
    to = history.chain[index] as string;
    const queue = [to];
    while (queue.length > 0) {
      const sha = queue.pop() as string;
      if (there.has(sha) || taken.has(sha)) continue;
      const commit = commitOf(sha);
      await take(sha, "commit");
      await takeTree(commit.tree);
      queue.push(...commit.parents);
    }
    if (bytes >= mostBytes) break;
  }
  return { to, shas, bytes };
};
