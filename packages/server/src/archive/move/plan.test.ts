import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lfsPointer } from "@animaquill/schema";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { git, hasGit } from "../../test/git-http.ts";
import { nodeDisk } from "../local/disk.ts";
import { Objects } from "../local/objects.ts";
import { planMove, readHistory } from "./plan.ts";

/**
 * What moving a history takes (plan.ts), of a history Git made: every commit (merges too), what its
 * objects come to, the pointers of Git LFS in it and at its head, objects the repository does not
 * have, and what GitHub does not take.
 */

if (!hasGit && process.env["CI"]) throw new Error("git is needed for these tests");

const oid = (n: number) => n.toString(16).padStart(64, "0");
const pointer = (n: number, size: number) =>
  lfsPointer(`sha256:${oid(n)}`, size) ??
  `version https://git-lfs.github.com/spec/v1\noid sha256:${oid(n)}\nsize ${size}\n`;

describe.skipIf(!hasGit)("counting what a move takes", () => {
  let root: string;
  let bare: string;
  let head: string;
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "aq-plan-"));
    const work = join(root, "work");
    git(root, "init", "-q", "-b", "main", work);
    writeFileSync(join(work, "animaquill.json"), "{}\n");
    // Only in the history: an object that went, and a large one GitHub would not take.
    writeFileSync(join(work, "old.mp4"), pointer(1, 10));
    writeFileSync(join(work, "huge.mov"), pointer(2, 3 * 1024 ** 3));
    git(work, "add", "-A");
    git(work, "commit", "-q", "-m", "one");
    git(work, "rm", "-q", "old.mp4", "huge.mov");
    writeFileSync(join(work, "now.mp4"), pointer(3, 20));
    writeFileSync(join(work, "big.bin"), Buffer.alloc(2048, 7));
    git(work, "add", "-A");
    git(work, "commit", "-q", "-m", "two");
    // A branch merged back, as a push merged into the project.
    git(work, "checkout", "-q", "-b", "side");
    mkdirSync(join(work, ".github", "workflows"), { recursive: true });
    writeFileSync(join(work, ".github", "workflows", "ci.yml"), "on: push\n");
    writeFileSync(join(work, "missing.wav"), pointer(4, 30));
    git(work, "add", "-A");
    git(work, "commit", "-q", "-m", "side");
    git(work, "checkout", "-q", "main");
    writeFileSync(join(work, "scenes.html"), "<p/>\n");
    git(work, "add", "-A");
    git(work, "commit", "-q", "-m", "three");
    git(work, "merge", "-q", "--no-ff", "-m", "merge", "side");
    bare = join(root, "repo.git");
    git(root, "clone", "-q", "--bare", work, bare);
    head = git(bare, "rev-parse", "main").trim();
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  test("every commit, the pointers, and what GitHub does not take", async () => {
    const objects = new Objects(bare, nodeDisk(), process.platform);
    const history = await readHistory(objects, head, 1024);
    expect(history.commits.size).toBe(5);
    // The first parents: one, two, three, the merge.
    expect(history.chain).toHaveLength(4);
    expect(history.chain.at(-1)).toBe(head);
    expect(history.gitBytes).toBeGreaterThan(0);
    expect(history.objects).toBe(
      git(bare, "rev-list", "--objects", "main").trim().split("\n").length,
    );
    expect(new Set(history.pointers.keys())).toEqual(new Set([oid(1), oid(2), oid(3), oid(4)]));
    expect(history.atHead).toEqual(new Set([oid(3), oid(4)]));
    expect(history.largeFiles).toEqual(["big.bin"]);
    expect(history.workflows).toEqual([".github/workflows/ci.yml"]);

    // The repository here has all but #4; one more that the platform noted (an upload not
    // archived yet), and #2 is larger than GitHub takes, only in the history.
    const here = new Map([
      [oid(1), 10],
      [oid(2), 3 * 1024 ** 3],
      [oid(3), 20],
      [oid(5), 50],
    ]);
    const { plan, lfs } = await planMove(history, [{ oid: oid(5), size: 50 }], async (asked) =>
      asked.map((object) => here.get(object.oid)),
    );
    expect(lfs.moving.map((object) => object.oid).toSorted()).toEqual([oid(1), oid(3), oid(5)]);
    expect(lfs.missing).toEqual([{ oid: oid(4), size: 30 }]);
    expect(plan).toMatchObject({
      head,
      commits: 5,
      lfs: {
        count: 3,
        bytes: 80,
        missing: 1,
        tooLargeHistory: [{ oid: oid(2), size: 3 * 1024 ** 3 }],
        tooLargeInUse: [],
      },
    });
    expect(plan.blockers).toEqual([
      { code: "largeFile", paths: ["big.bin"] },
      { code: "workflows", paths: [".github/workflows/ci.yml"] },
    ]);
    // Larger than GitHub takes, and used now: in the way.
    const used = await planMove(
      history,
      [],
      async (asked) => asked.map((object) => object.size),
      undefined,
      15,
    );
    expect(used.plan.lfs.tooLargeInUse.map((object) => object.oid)).toContain(oid(3));
    expect(used.plan.blockers.find((blocker) => blocker.code === "lfsTooLarge")?.paths).toContain(
      "now.mp4",
    );
  });

  test("a repository without commits takes nothing", async () => {
    const empty = join(root, `empty-${Date.now()}.git`);
    git(root, "init", "-q", "--bare", empty);
    const history = await readHistory(new Objects(empty, nodeDisk(), process.platform), undefined);
    const { plan } = await planMove(history, [], async (asked) => asked.map(() => undefined));
    expect(plan).toMatchObject({ head: null, commits: 0, gitBytes: 0, blockers: [] });
  });
});
