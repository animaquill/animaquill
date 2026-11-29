import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { nodeDisk } from "../local/disk.ts";
import { Objects } from "../local/objects.ts";
import { quiet } from "../../test/archive-support.ts";
import { git, gitWith, hasGit } from "../../test/git-http.ts";
import { objectHeader, writePack } from "./pack.ts";
import { nextChunk, objectOf, readHistory } from "./plan.ts";

/**
 * Packs as moving writes them (pack.ts), read by Git itself: `git index-pack --strict` takes them,
 * and `git fsck --strict` finds the repository whole, for objects that were loose and packed, an
 * empty tree, an empty file, a link and a submodule.
 */

if (!hasGit && process.env["CI"]) throw new Error("git is needed for these tests");
void quiet;

/** A repository with a bit of everything, bare, some of it packed by `git gc`. */
export const sampleRepository = (root: string) => {
  const work = join(root, "work");
  git(root, "init", "-q", "-b", "main", work);
  git(work, "commit", "-q", "--allow-empty", "-m", "nothing yet");
  writeFileSync(join(work, "animaquill.json"), '{"name":"片子"}\n');
  writeFileSync(join(work, "empty.txt"), "");
  symlinkSync("animaquill.json", join(work, "link"));
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "first");
  const other = git(work, "rev-parse", "HEAD").trim();
  git(work, "update-index", "--add", "--cacheinfo", `160000,${other},sub`);
  writeFileSync(join(work, "scenes.html"), "<p>1</p>\n".repeat(100));
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "second");
  const bare = join(root, "repo.git");
  git(root, "clone", "-q", "--bare", work, bare);
  git(bare, "gc", "-q");
  // And one loose on top of the packed ones.
  writeFileSync(join(work, "scenes.html"), "<p>2</p>\n");
  git(work, "commit", "-q", "-am", "third");
  git(work, "push", "-q", bare, "main");
  return { work, bare, head: git(bare, "rev-parse", "main").trim() };
};

const collect = async (pieces: AsyncIterable<Buffer>) => {
  const all: Buffer[] = [];
  for await (const piece of pieces) all.push(piece);
  return Buffer.concat(all);
};

describe.skipIf(!hasGit)("packs of a history", () => {
  let root: string;
  let sample: ReturnType<typeof sampleRepository>;
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "aq-pack-"));
    sample = sampleRepository(root);
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  test("the header of an object says its kind and its size, 4 bits then 7 a byte", () => {
    expect([...objectHeader("blob", 0)]).toEqual([0x30]);
    expect([...objectHeader("blob", 15)]).toEqual([0x3f]);
    expect([...objectHeader("commit", 16)]).toEqual([0x90, 0x01]);
    expect([...objectHeader("tree", 1_000_000)]).toEqual([0xa0, 0xa4, 0xe8, 0x03]);
  });

  test("a pack of all of it is what Git takes, and the repository it makes is whole", async () => {
    const objects = new Objects(sample.bare, nodeDisk(), process.platform);
    const history = await readHistory(objects, sample.head);
    expect(history.chain).toHaveLength(4);
    const chunk = (await nextChunk(objects, history, undefined, Infinity))!;
    expect(chunk.to).toBe(sample.head);
    let sent = 0;
    const pack = await collect(
      writePack(
        chunk.shas,
        (sha) => objectOf(objects, sha),
        (bytes) => (sent += bytes),
      ),
    );
    expect(sent).toBe(pack.length);
    const into = join(root, `into-${Date.now()}.git`);
    git(root, "init", "-q", "--bare", into);
    const indexed = gitWith(into, pack, "index-pack", "--strict", "--stdin", "--fix-thin");
    expect(indexed.status, indexed.stderr).toBe(0);
    git(into, "update-ref", "refs/heads/main", sample.head);
    const fsck = gitWith(into, new Uint8Array(), "fsck", "--strict", "--no-dangling");
    expect(fsck.status, fsck.stderr).toBe(0);
    expect(git(into, "rev-list", "main").trim().split("\n")).toEqual(
      git(sample.bare, "rev-list", "main").trim().split("\n"),
    );
    // Every object the history has, once.
    expect(new Set(chunk.shas).size).toBe(chunk.shas.length);
    expect(chunk.shas.length).toBe(history.objects);
  });

  test("parts one on top of the other take the whole history, each part a pack Git takes", async () => {
    const objects = new Objects(sample.bare, nodeDisk(), process.platform);
    const history = await readHistory(objects, sample.head);
    const into = join(root, `parts-${Date.now()}.git`);
    git(root, "init", "-q", "--bare", into);
    let boundary: string | undefined;
    let parts = 0;
    for (;;) {
      // As small as can be: one commit a part.
      const chunk = await nextChunk(objects, history, boundary, 1);
      if (!chunk) break;
      parts += 1;
      const pack = await collect(writePack(chunk.shas, (sha) => objectOf(objects, sha)));
      expect(gitWith(into, pack, "index-pack", "--strict", "--stdin").status).toBe(0);
      git(into, "update-ref", "refs/heads/main", chunk.to);
      // What the part reaches is all there, every time.
      expect(gitWith(into, new Uint8Array(), "fsck", "--strict", "--no-dangling").status).toBe(0);
      boundary = chunk.to;
    }
    expect(parts).toBe(4);
    expect(git(into, "rev-parse", "main").trim()).toBe(sample.head);
  });

  test("a pack never goes out with less than its header says", async () => {
    const objects = new Objects(sample.bare, nodeDisk(), process.platform);
    await expect(
      collect(writePack(["0".repeat(40)], (sha) => objectOf(objects, sha))),
    ).rejects.toThrow();
  });
});
