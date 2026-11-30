import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { ProjectStore, STORAGE, type CommandCall } from "@animaquill/core";
import { createProject, readLfsPointer } from "@animaquill/schema";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import type { SignedIn } from "../../auth/accounts.ts";
import { NO_LIMITS } from "../../limits.ts";
import type { LocalLfs } from "../../lfs/uploads.ts";
import {
  archives,
  lfsObjects,
  lfsUploads,
  projectRepos,
  projects,
  repoMerges,
  repoMoveObjects,
  repoMoves,
} from "../../schema.ts";
import { SyncHub } from "../../sync/hub.ts";
import { listProjects } from "../../sync/list.ts";
import { API, WEB_URL, clock, quiet, world, type World } from "../../test/archive-support.ts";
import { createTestDatabase, TEST_DATABASE, type TestDatabase } from "../../test/database.ts";
import { git, hasGit } from "../../test/git-http.ts";
import { hashOf, lfsWorld, oidOf, type LfsWorld } from "../../test/lfs-support.ts";
import { CODE, LINES, Window } from "../../test/merge-support.ts";
import { Archiver } from "../archiver.ts";
import { ProjectExporter } from "../exporter.ts";
import { GitHubPersonRepos } from "../github-host.ts";
import { LocalGitRepoHost } from "../local/host.ts";
import { nodeDisk } from "../local/disk.ts";
import { lfsPathOf } from "../local/lfs.ts";
import { Rebuilder } from "../rebuild.ts";
import { RepoHosts, type LocalPlace } from "../repo-host.ts";
import { RepositoryService } from "../service.ts";
import { startJobs } from "../../jobs.ts";
import { finishRemovals, type CopyCrashes } from "./copy.ts";
import { writePack } from "./pack.ts";
import { objectOf } from "./plan.ts";
import { enqueueMove, startMoving } from "./jobs.ts";
import { MOVE_REF, REFUSED_MOST, RepoMover, type MoveCrashes, type MoveOutcome } from "./mover.ts";
import { PushRejected } from "./receive-pack.ts";

/**
 * Moving a project's repository of the server's own to GitHub (mover.ts), on a database and a fake
 * GitHub that takes pushes as GitHub was found to (fake-github.ts): the history goes as it is,
 * every SHA the same, the large files with it, and the project is switched over once, with all of
 * it there; and archiving, merging, taking a merge back, letting go of the working copy and making
 * it again, and restoring then go on GitHub as for any project. It goes on from where it was after
 * stopping anywhere; it does not switch where GitHub lacks anything or has something it did not
 * push; and the project is edited and archived as ever meanwhile.
 */

if (!hasGit && process.env["CI"]) throw new Error("git is needed for these tests");

const GIB = 1024 ** 3;

class Crash extends Error {
  override name = "Crash";
}

describe.skipIf(!TEST_DATABASE || !hasGit)("moving a repository here to GitHub", () => {
  let t: TestDatabase;
  let w: World;
  let l: LfsWorld;
  let dataDir: string;
  let host: LocalGitRepoHost;
  let hosts: RepoHosts;
  let hub: SyncHub;
  let exporter: ProjectExporter;
  /** Merges archives queued, and archives the hub or the move queued. */
  let mergesQueued: string[];
  let archivesQueued: string[];
  beforeAll(async () => {
    t = await createTestDatabase();
    exporter = new ProjectExporter({ heapMb: 256 });
  });
  afterAll(async () => {
    await t?.drop();
  });
  beforeEach(async () => {
    w = await world(t.db, clock(new Date()));
    dataDir = mkdtempSync(join(tmpdir(), "aq-move-"));
    host = new LocalGitRepoHost({ dataDir, log: quiet });
    await host.prepare();
    hosts = new RepoHosts({ github: w.host, local: host });
    const local: LocalLfs = {
      fileBytes: 2 * GIB,
      maxBytes: undefined,
      stagingFloorBytes: undefined,
      room: async () => ({ free: 1024 * GIB, total: 2048 * GIB }),
      sameDisk: async () => true,
    };
    l = await lfsWorld(w, {
      hosts,
      local,
      personLimits: NO_LIMITS,
      limits: { chunkBytes: 1 << 20 },
    });
    mergesQueued = [];
    archivesQueued = [];
    hub = new SyncHub({
      db: t.db,
      log: quiet,
      linkLocal: true,
      merged: async (project) => {
        archivesQueued.push(project);
      },
    });
  });
  afterEach(async () => {
    l.done();
    rmSync(dataDir, { recursive: true, force: true });
    await t.db.delete(lfsUploads);
  });

  const archiver = () =>
    new Archiver({
      db: t.db,
      hosts,
      exporter,
      log: quiet,
      now: () => w.time.now,
      // Merges from GitHub on, as the platform has them now; those of repositories here always.
      merging: async () => true,
      enqueueMerge: async (merge) => {
        mergesQueued.push(merge);
      },
    });
  const user = (): SignedIn =>
    ({
      userId: w.userId,
      kind: "github",
      githubId: w.person.id,
      login: w.person.login,
    }) as SignedIn;
  const rebuilder = () =>
    new Rebuilder({ db: t.db, hosts, exporter, log: quiet, now: () => w.time.now });
  const service = (
    options: {
      rebuild?: (project: string) => Promise<void>;
      copyCrashes?: CopyCrashes;
      local?: LocalGitRepoHost;
    } = {},
  ) =>
    new RepositoryService({
      db: t.db,
      host: w.host,
      people: new GitHubPersonRepos({ apiUrl: API, fetch: w.github.fetch }),
      local: options.local ?? host,
      tokenFor: async () => w.github.grant(w.person),
      enqueue: async (job) => {
        archivesQueued.push(job.project);
      },
      isQueued: async () => false,
      webUrl: WEB_URL,
      log: quiet,
      now: () => w.time.now,
      ...(options.rebuild && { rebuild: options.rebuild, restoreWaitMs: 20_000 }),
      moves: {
        enqueue: async () => {},
        webUrl: WEB_URL,
        ...(options.copyCrashes && { copyCrashes: options.copyCrashes }),
      },
    });
  const mover = (crashes?: MoveCrashes, more: { chunkBytes?: number } = {}) =>
    new RepoMover({
      db: t.db,
      local: host,
      github: w.host,
      remote: (place, info) => w.host.receivePack(place, info),
      enqueueArchive: async (project) => {
        archivesQueued.push(project);
      },
      webUrl: WEB_URL,
      log: quiet,
      now: () => w.time.now,
      // Many parts, so that a push stops between two of them.
      chunkBytes: more.chunkBytes ?? 4096,
      wait: async () => {},
      lockWaitMs: 5000,
      uploadsWaitMs: 2000,
      ...(crashes && { crashes }),
    });
  const linkRow = async (id: string) =>
    (await t.db.select().from(projectRepos).where(eq(projectRepos.projectId, id)))[0]!;
  const moveRow = async (id: string) =>
    (await t.db.select().from(repoMoves).where(eq(repoMoves.projectId, id)))[0];

  /** A project of a window, saved to a repository here, archived once. */
  const made = async () => {
    const store = ProjectStore.create(createProject({ name: "片子" }));
    const run = (call: CommandCall) => {
      const result = store.execute(call);
      if (!result.ok) throw new Error(result.error.code);
    };
    run({ type: "file.write", params: { path: CODE, text: LINES.join("") } });
    const project = `mv${Date.now().toString(36)}${Math.floor(Math.random() * 1e9).toString(36)}`;
    const who = { userId: w.userId, session: `s-${w.userId}` };
    const window = await Window.open(hub, who, project, store);
    const link = await linkRow(project);
    expect(link.provider).toBe("local");
    const place: LocalPlace = { provider: "local", repoId: link.repoId, dir: link.localDir! };
    expect(await archiver().run(project, "first")).toMatchObject({ kind: "archived" });
    return {
      project,
      window,
      who,
      place,
      gitdir: host.pathOf(place),
      here: `local:${link.repoId}`,
    };
  };
  type Made = Awaited<ReturnType<typeof made>>;

  const write = (path: string, text: string): CommandCall => ({
    type: "file.write",
    params: { path, text },
  });
  /** A change, and its archive. */
  const archived = async (m: Made, path: string, text: string) => {
    expect(await m.window.change(write(path, text))).toMatchObject({ t: "ack" });
    expect(await archiver().run(m.project, "auto")).toMatchObject({ kind: "archived" });
  };
  /** A file as an asset, uploaded where the project is saved, and placed there. */
  const asset = async (
    m: Made,
    id: string,
    path: string,
    data: Buffer,
    repo = m.here,
    direct = false,
  ) => {
    if (data.length > 0 && !direct) await l.upload(m.project, data);
    else {
      // Nothing to send of an empty file: put there as a `git lfs push` of people's would.
      const target = lfsPathOf(m.gitdir, oidOf(data));
      mkdirSync(join(target, ".."), { recursive: true });
      writeFileSync(target, data);
      await t.db
        .insert(lfsObjects)
        .values({ provider: "local", repoId: m.place.repoId, oid: oidOf(data), size: data.length })
        .onConflictDoNothing();
    }
    expect(
      await m.window.change({
        type: "asset.add",
        params: { id, asset: { kind: "video", path, hash: hashOf(data), size: data.length } },
      }),
    ).toMatchObject({ t: "ack" });
    expect(
      await m.window.change(
        {
          type: "asset.setStorage",
          params: { asset: id, storage: "lfs", hash: hashOf(data), repo },
        },
        STORAGE,
      ),
    ).toMatchObject({ t: "ack" });
  };
  /** Merges what archives queued, as the API does, and has the window hear it. */
  const mergeQueued = async (m: Made) => {
    for (const merge of mergesQueued.splice(0)) await hub.mergeRepo(merge);
    m.window.hear();
  };
  /** A push of people's own into the repository here, with a merge commit of their own in it. */
  const pushHere = async (m: Made, file: string) => {
    const clone = join(dataDir, `clone-${Math.random().toString(36).slice(2)}`);
    git(dataDir, "clone", "--quiet", m.gitdir, clone);
    git(clone, "checkout", "-q", "-b", "side");
    writeFileSync(join(clone, "code", `${file}-side.js`), "side\n");
    git(clone, "add", "-A");
    git(clone, "commit", "-q", "-m", "side");
    git(clone, "checkout", "-q", "main");
    writeFileSync(join(clone, "code", `${file}.js`), "main\n");
    git(clone, "add", "-A");
    git(clone, "commit", "-q", "-m", "main");
    git(clone, "merge", "-q", "--no-ff", "-m", "merged", "side");
    git(clone, "push", "-q", "origin", "main");
    const pushed = git(clone, "rev-parse", "HEAD").trim();
    expect(await archiver().run(m.project, "check")).toMatchObject({ kind: "merging" });
    await mergeQueued(m);
    return pushed;
  };
  const startMove = async (m: Made, name = `moved-${Math.random().toString(36).slice(2, 8)}`) => {
    const status = await service().moves.start(user(), m.project, { create: { name } }, true);
    expect(status.phase).toBe("pushing");
    const row = (await moveRow(m.project))!;
    return { name, repoId: row.repoId!, repo: w.github.repos.get(row.repoId!)! };
  };
  /** Runs the move until it is done or stops, as the queue does, the clock on to each wait. */
  const runMove = async (m: Made, crashes?: MoveCrashes): Promise<MoveOutcome[]> => {
    const outcomes: MoveOutcome[] = [];
    for (let runs = 0; runs < 30; runs += 1) {
      const outcome = await mover(crashes).run(m.project);
      outcomes.push(outcome);
      if (outcome.kind !== "waiting") return outcomes;
      w.time.now = new Date(Math.max(w.time.now.getTime(), outcome.at.getTime()) + 1);
    }
    return outcomes;
  };
  const historyHere = (m: Made) => git(m.gitdir, "rev-list", "main").trim().split("\n");
  const tipOnGitHub = (repo: { defaultBranch: string; refs: Map<string, string> }) =>
    repo.refs.get(repo.defaultBranch);
  /** Every commit of the history here is there, as it is. */
  const sameHistory = (
    m: Made,
    repo: { objects: { has(sha: string, type?: "commit"): boolean } },
  ) => {
    for (const sha of historyHere(m)) expect(repo.objects.has(sha, "commit"), sha).toBe(true);
  };

  test(
    "200 archives and 5 large files go as they are; then everything goes on on GitHub",
    { timeout: 600_000 },
    async () => {
      const m = await made();
      const empty = Buffer.alloc(0);
      const big = randomBytes(3 * 1024 * 1024);
      const small = randomBytes(20_000);
      const other = randomBytes(5000);
      const old = randomBytes(7000);
      await asset(m, "e", "media/empty.bin", empty);
      await asset(m, "b", "media/big.mp4", big);
      await asset(m, "s", "media/small.mp4", small);
      await asset(m, "o", "media/other.wav", other);
      await asset(m, "h", "media/old.mov", old);
      await archived(m, "code/a.js", "a\n");
      // One only the history has.
      expect(await m.window.change({ type: "asset.remove", params: { asset: "h" } })).toMatchObject(
        { t: "ack" },
      );
      expect(await archiver().run(m.project, "auto")).toMatchObject({ kind: "archived" });
      let pushed = "";
      for (let n = 0; n < 200; n += 1) {
        if (n === 100) pushed = await pushHere(m, "pushed");
        await archived(m, `code/n${n % 7}.js`, `export const n = ${n};\n`);
      }
      const before = await linkRow(m.project);
      expect(before.headSha).toBe(git(m.gitdir, "rev-parse", "main").trim());
      expect(historyHere(m).length).toBeGreaterThan(200);
      expect(git(m.gitdir, "rev-list", "--merges", "main").trim()).not.toBe("");
      const merged = await t.db
        .select()
        .from(repoMerges)
        .where(eq(repoMerges.projectId, m.project));
      expect(merged.some((merge) => merge.toSha === pushed)).toBe(true);

      // Counted first, as the dialog does.
      const planned = await service().moves.plan(user(), m.project);
      expect(planned.plan).toMatchObject({
        head: before.headSha,
        lfs: { count: 5, missing: 0 },
        blockers: [],
        stale: false,
      });
      const { repo } = await startMove(m);
      expect(await runMove(m)).toEqual([{ kind: "done" }]);

      // The same history, every SHA, and the branch at the same commit, its default.
      expect(tipOnGitHub(repo)).toBe(before.headSha);
      expect(repo.defaultBranch).toBe("main");
      expect(w.github.history(repo.id).map((commit) => commit.sha)).toEqual(
        git(m.gitdir, "rev-list", "--first-parent", "main").trim().split("\n"),
      );
      sameHistory(m, repo);
      // The hidden ref is gone again; nothing else is there.
      expect([...repo.hiddenRefs.keys()]).toEqual([]);
      expect([...repo.refs.keys()]).toEqual(["main"]);
      for (const data of [empty, big, small, other, old])
        expect(repo.lfs.get(oidOf(data))?.equals(data), String(data.length)).toBe(true);
      // Never a delta, and no part pushed twice.
      const parts = w.github.pushes.flat().filter((push) => push.startsWith(MOVE_REF));
      expect(new Set(parts.map((push) => push.split("..")[1])).size).toBe(parts.length);

      // Switched in place: what the rows say of the commits stays.
      const after = await linkRow(m.project);
      expect(after).toMatchObject({
        provider: "github",
        installationId: w.installation,
        repoId: repo.id,
        localDir: null,
        headSha: before.headSha,
        archivedSeq: before.archivedSeq,
        mergedSha: before.mergedSha,
        mergeFloor: before.mergeFloor,
        branch: "main",
        movedFrom: { provider: "local", repoId: m.place.repoId, dir: m.place.dir },
      });
      const rows = await t.db.select().from(archives).where(eq(archives.projectId, m.project));
      expect(rows.length).toBeGreaterThan(200);
      expect(new Set(rows.map((row) => `${row.provider}:${row.repoId}`))).toEqual(
        new Set([`github:${repo.id}`]),
      );
      const merges = await t.db
        .select()
        .from(repoMerges)
        .where(eq(repoMerges.projectId, m.project));
      expect(new Set(merges.map((row) => `${row.provider}:${row.repoId}`))).toEqual(
        new Set([`github:${repo.id}`]),
      );
      const objects = await t.db
        .select()
        .from(lfsObjects)
        .where(and(eq(lfsObjects.provider, "github"), eq(lfsObjects.repoId, repo.id)));
      expect(objects).toHaveLength(5);
      expect(
        await t.db
          .select()
          .from(lfsObjects)
          .where(and(eq(lfsObjects.provider, "local"), eq(lfsObjects.repoId, m.place.repoId))),
        // Still on the disk here, in the old copy, and counted so.
      ).toHaveLength(5);
      const status = await service().status(user(), m.project);
      expect(status.repository).toMatchObject({
        place: "github",
        id: repo.id,
        movedFrom: { repo: m.here },
      });
      expect(status.move).toBeUndefined();
      const moved = await service().moves.status(user(), m.project);
      expect(moved.phase).toBe("done");
      // What is left of the repository here, which people can see the size of.
      expect(moved.copy?.bytes).toBeGreaterThan(0);
      // The list says so too, for the places of assets bound to the old name.
      const listed = (
        await listProjects(t.db, w.userId, { webUrl: WEB_URL, now: Date.now() })
      ).projects.find((each) => each.id === m.project);
      expect(listed?.repository).toMatchObject({ movedFrom: m.here });
      expect(listed?.repository?.moving).toBeUndefined();

      // The old one says where it went, and takes no push.
      const row = (await moveRow(m.project))!;
      expect(row.cleanedAt).not.toBeNull();
      expect(readFileSync(join(m.gitdir, "config"), "utf8")).toContain(
        `movedTo = "github:${repo.id}`,
      );
      const clone = join(dataDir, "late");
      git(dataDir, "clone", "-q", m.gitdir, clone);
      writeFileSync(join(clone, "late.txt"), "late\n");
      git(clone, "add", "-A");
      git(clone, "commit", "-q", "-m", "late");
      const refused = spawnSync("git", ["push", "origin", "main"], {
        cwd: clone,
        encoding: "utf8",
      });
      expect(refused.status).not.toBe(0);
      expect(refused.stderr).toContain(`/${w.person.login}/${repo.name}`);
      expect(refused.stderr).toContain("搬到 GitHub");
      expect(
        (await service().localRepositories(user())).repositories.map((r) => r.dir),
      ).not.toContain(m.place.dir);
      // Again: nothing more happens.
      expect(await mover().run(m.project)).toEqual({ kind: "done" });
      expect(await linkRow(m.project)).toMatchObject({ repoId: repo.id, linkedAt: after.linkedAt });

      // Archives go to GitHub, on top of what was there.
      await archived(m, "code/after.js", "after\n");
      const tip = w.github.history(repo.id)[0]!;
      expect(tip.parents[0]).toBe(before.headSha);
      expect(w.github.files(repo.id).get("code/after.js")).toBe("after\n");
      // The places bound to the repository here count on GitHub: assets.json and the pointers.
      const files = w.github.files(repo.id);
      const assetsJson = JSON.parse(files.get("assets.json")!) as {
        assets: Record<string, { storage?: string }>;
      };
      for (const id of ["e", "b", "s", "o"]) expect(assetsJson.assets[id]?.storage, id).toBe("lfs");
      expect(readLfsPointer(files.get("media/big.mp4")!)).toEqual({
        oid: oidOf(big),
        size: big.length,
      });
      // ...also one a window writes only now, bound to the repository here, as a late page does.
      const late = randomBytes(1000);
      await t.db
        .insert(lfsObjects)
        .values({ provider: "github", repoId: repo.id, oid: oidOf(late), size: late.length });
      w.github.addLfsObject(repo.id, late);
      await asset(m, "x", "media/late.mp4", late, m.here).catch(async () => {
        // The upload says it is there already (GitHub has it): only the place is written.
      });
      expect(await archiver().run(m.project, "auto")).toMatchObject({ kind: "archived" });
      const lateFiles = w.github.files(repo.id);
      expect(
        (
          JSON.parse(lateFiles.get("assets.json")!) as {
            assets: Record<string, { storage?: string }>;
          }
        ).assets["x"]?.storage,
      ).toBe("lfs");
      expect(readLfsPointer(lateFiles.get("media/late.mp4")!)?.oid).toBe(oidOf(late));

      // A change on GitHub merges into the project; taken back, it goes back on GitHub too.
      const theirs = w.github.commitAs(repo.id, w.person, { "code/gh.js": "gh\n" });
      expect(await archiver().run(m.project, "check")).toMatchObject({ kind: "merging" });
      const [merge] = [...mergesQueued];
      await mergeQueued(m);
      expect(m.window.store.exportFiles().files.get("code/gh.js")).toBe("gh\n");
      const taken = await hub.takeBack(m.project, w.userId, merge!);
      expect(taken).toMatchObject({ kind: "taken", direction: "undo" });
      m.window.hear();
      expect(m.window.store.exportFiles().files.get("code/gh.js")).toBeUndefined();
      expect(await archiver().run(m.project, "auto")).toMatchObject({ kind: "archived" });
      expect(w.github.files(repo.id).has("code/gh.js")).toBe(false);
      expect(w.github.history(repo.id)[0]!.parents[0]).toBe(theirs);

      // Let go of, and made again from GitHub, with its large files.
      m.window.peer.connection.close();
      await hub.idle();
      expect(await hub.release(m.project)).toMatchObject({ kind: "released" });
      await t.db.update(projects).set({ copyState: "restoring" }).where(eq(projects.id, m.project));
      expect(await rebuilder().run(m.project)).toMatchObject({ kind: "rebuilt" });
      expect(
        (await t.db.select().from(projects).where(eq(projects.id, m.project)))[0],
      ).toMatchObject({
        copyState: "live",
      });
      // The copy made again is what GitHub has, places of large files and all: nothing to archive.
      const filesBefore = w.github.files(repo.id);
      expect((await archiver().run(m.project, "auto")).kind).not.toBe("archived");
      expect(w.github.files(repo.id)).toEqual(filesBefore);
      expect(readLfsPointer(w.github.files(repo.id).get("media/big.mp4")!)?.oid).toBe(oidOf(big));

      // Deleted, and restored from GitHub: the history and the large files are all there.
      await t.db.delete(projects).where(eq(projects.id, m.project));
      const restored = await service({
        rebuild: async (id) => {
          await rebuilder().run(id);
        },
      }).restore(user(), { existing: { id: repo.id } });
      expect(restored.copy).toBe("live");
      const back = await linkRow(restored.project.id);
      expect(back).toMatchObject({ provider: "github", repoId: repo.id });
      const downloaded = await l.download(restored.project.id, big, "bytes=0-");
      expect(downloaded.body.equals(big)).toBe(true);
    },
  );

  /** A small project with a few archives and two large files, and its move started. */
  const small = async () => {
    const m = await made();
    const one = randomBytes(30_000);
    const two = randomBytes(40_000);
    await asset(m, "one", "media/one.mp4", one);
    await asset(m, "two", "media/two.mp4", two);
    for (let n = 0; n < 6; n += 1) await archived(m, `code/s${n}.js`, `${"x".repeat(3000)}${n}\n`);
    const started = await startMove(m);
    return { m, ...started, data: [one, two] };
  };
  /** Switched once, with everything there. */
  const switchedOnce = async (s: Awaited<ReturnType<typeof small>>, putAgain = 0) => {
    const link = await linkRow(s.m.project);
    expect(link).toMatchObject({ provider: "github", repoId: s.repoId });
    expect(tipOnGitHub(s.repo)).toBe(link.mergedSha ?? link.headSha);
    sameHistory(s.m, s.repo);
    for (const data of s.data) expect(s.repo.lfs.has(oidOf(data))).toBe(true);
    const row = (await moveRow(s.m.project))!;
    expect(row.phase).toBe("done");
    // No part twice, and no object put twice.
    const parts = w.github.pushes
      .flat()
      .filter((push) => push.startsWith(MOVE_REF) && !push.endsWith(`..${"0".repeat(40)}`));
    expect(new Set(parts.map((push) => push.split("..")[1])).size).toBe(parts.length);
    expect(w.github.calls.filter((call) => call === "POST lfs/verify").length).toBe(
      s.data.length + putAgain,
    );
  };

  test("goes on from where a push broke off, and puts no part twice", async () => {
    const s = await small();
    // The second part breaks off halfway.
    let parts = 0;
    const outcomes = await runMove(s.m, {
      afterChunk: () => {
        parts += 1;
        if (parts === 1) w.github.faults.receivePackCut = 150;
      },
    });
    expect(outcomes.at(-1)).toEqual({ kind: "done" });
    expect(outcomes.some((outcome) => outcome.kind === "waiting")).toBe(true);
    await switchedOnce(s);
  });

  test("goes on after a part went through and the worker died before it noted it", async () => {
    const s = await small();
    let died = false;
    const first = await mover({
      afterChunk: (pushed) => {
        if (pushed === 1 && !died) {
          died = true;
          throw new Crash("killed");
        }
      },
    }).run(s.m.project);
    expect(first.kind).toBe("waiting");
    const pushedBefore = w.github.pushes.length;
    expect(pushedBefore).toBeGreaterThanOrEqual(2);
    expect((await runMove(s.m)).at(-1)).toEqual({ kind: "done" });
    await switchedOnce(s);
  });

  test("a large file that broke off goes again; those that got there do not", async () => {
    const s = await small();
    w.github.faults.lfsCutUploads = 1;
    const outcomes = await runMove(s.m);
    expect(outcomes.some((outcome) => outcome.kind === "waiting")).toBe(true);
    expect(outcomes.at(-1)).toEqual({ kind: "done" });
    await switchedOnce(s);
    // Each object went in whole once: the one that broke off again, the other not.
    expect(w.github.calls.filter((call) => call === "PUT lfs/object")).toHaveLength(2);
  });

  test("the branch pushed, then the worker died: the project stays here, and goes on to switch once", async () => {
    const s = await small();
    const first = await mover({
      afterBranch: () => {
        throw new Crash("killed");
      },
    }).run(s.m.project);
    expect(first.kind).toBe("waiting");
    expect(await linkRow(s.m.project)).toMatchObject({ provider: "local" });
    expect(tipOnGitHub(s.repo)).toBe((await linkRow(s.m.project)).headSha);
    // Archived here meanwhile, as ever: the branch goes on from where it was pushed.
    await archived(s.m, "code/meanwhile.js", "meanwhile\n");
    expect((await runMove(s.m)).at(-1)).toEqual({ kind: "done" });
    await switchedOnce(s);
    expect(w.github.files(s.repoId).get("code/meanwhile.js")).toBe("meanwhile\n");
  });

  test("dies in the transaction of the switch: nothing of it stays, and the next run switches", async () => {
    const s = await small();
    const first = await mover({
      inSwitch: () => {
        throw new Crash("killed");
      },
    }).run(s.m.project);
    expect(first.kind).toBe("waiting");
    expect(await linkRow(s.m.project)).toMatchObject({ provider: "local", movedFrom: null });
    expect(
      (await t.db.select().from(archives).where(eq(archives.projectId, s.m.project))).every(
        (row) => row.provider === "local",
      ),
    ).toBe(true);
    expect((await runMove(s.m)).at(-1)).toEqual({ kind: "done" });
    await switchedOnce(s);
  });

  test("dies once switched, before tidying up: the next run only tidies up", async () => {
    const s = await small();
    await mover({
      afterSwitch: () => {
        throw new Crash("killed");
      },
    }).run(s.m.project);
    expect(await linkRow(s.m.project)).toMatchObject({ provider: "github" });
    expect((await moveRow(s.m.project))!.cleanedAt).toBeNull();
    const linked = (await linkRow(s.m.project)).linkedAt;
    expect(await mover().run(s.m.project)).toEqual({ kind: "done" });
    expect((await moveRow(s.m.project))!.cleanedAt).not.toBeNull();
    expect((await linkRow(s.m.project)).linkedAt).toEqual(linked);
    expect(s.repo.hiddenRefs.size).toBe(0);
    await switchedOnce(s);
  });

  test("does not switch while GitHub lacks an object", async () => {
    const s = await small();
    const [one] = s.data;
    const outcome = await mover({
      afterBranch: () => {
        // Gone on GitHub, and nothing goes in any more.
        w.github.removeLfsObject(s.repoId, oidOf(one!));
        w.github.faults.lfsDown = 1000;
      },
    }).run(s.m.project);
    expect(outcome.kind).not.toBe("done");
    expect(await linkRow(s.m.project)).toMatchObject({ provider: "local", movedFrom: null });
    w.github.faults.lfsDown = 0;
    expect((await runMove(s.m)).at(-1)).toEqual({ kind: "done" });
    // Put again, once.
    await switchedOnce(s, 1);
  });

  test("does not switch where somebody else pushed onto the branch on GitHub", async () => {
    const s = await small();
    const outcome = await mover({
      afterBranch: () => {
        w.github.commitAs(s.repoId, { id: 4242, login: "someone" }, { "README.md": "mine\n" });
      },
    }).run(s.m.project);
    expect(outcome).toEqual({ kind: "stopped", reason: "repoTouched" });
    expect(await linkRow(s.m.project)).toMatchObject({ provider: "local", movedFrom: null });
    expect((await moveRow(s.m.project))!.phase).toBe("stopped");
    // Archived here as ever.
    await archived(s.m, "code/still.js", "still\n");
  });

  test("pushes nothing into a repository that has another branch", async () => {
    const m = await made();
    const repo = w.github.addRepo(w.person, { name: `taken-${Date.now()}`, select: true });
    // Empty, as far as its default branch goes, with a branch of someone's all the same.
    const sha = repo.objects.commit({
      tree: repo.objects.tree([]),
      parents: [],
      author: { name: "x", email: "x@example.com", time: 1 },
      committer: { name: "x", email: "x@example.com", time: 1 },
      message: "x\n",
    });
    repo.refs.set("elsewhere", sha);
    await t.db.insert(repoMoves).values({
      projectId: m.project,
      fromRepoId: m.place.repoId,
      fromDir: m.place.dir,
      installationId: w.installation,
      repoId: repo.id,
      ownerId: repo.owner.id,
      ownerLogin: repo.owner.login,
      name: repo.name,
      branch: "main",
      private: true,
      createdHere: false,
      phase: "pushing",
    });
    expect(await mover().run(m.project)).toEqual({ kind: "stopped", reason: "repoTouched" });
    expect(w.github.pushes).toEqual([]);
    expect(repo.hiddenRefs.size).toBe(0);
    expect(await linkRow(m.project)).toMatchObject({ provider: "local" });
  });

  test("does not switch where GitHub's default branch is not the project's after the push", async () => {
    const s = await small();
    const outcome = await mover({
      afterBranch: () => {
        s.repo.defaultBranch = "trunk";
      },
    }).run(s.m.project);
    expect(outcome).toEqual({ kind: "stopped", reason: "defaultBranch" });
    expect(await linkRow(s.m.project)).toMatchObject({ provider: "local", movedFrom: null });
  });

  test("edited, archived and uploaded meanwhile: catches up, and loses nothing", async () => {
    const s = await small();
    let rounds = 0;
    const late = randomBytes(9000);
    let uploadedWhileSwitching: Awaited<ReturnType<LfsWorld["begin"]>> | undefined;
    const outcomes = await runMove(s.m, {
      afterChunk: async () => {
        // Edits and archives while the history goes.
        rounds += 1;
        if (rounds <= 3) await archived(s.m, `code/during${rounds}.js`, `${rounds}\n`);
      },
      afterBranch: async () => {
        // An upload that starts while the project is being switched waits.
        uploadedWhileSwitching = await l.begin(s.m.project, late);
      },
    });
    expect(outcomes.at(-1)).toEqual({ kind: "done" });
    expect(uploadedWhileSwitching!.status).toBe(503);
    expect(uploadedWhileSwitching!.headers["retry-after"]).toBe("5");
    await switchedOnce(s);
    const files = w.github.files(s.repoId);
    for (let n = 1; n <= 3; n += 1) expect(files.get(`code/during${n}.js`)).toBe(`${n}\n`);
    // Sent again by the editor, it goes to GitHub now, said to be of GitHub's repository.
    const again = await l.begin(s.m.project, late);
    expect(again.status).toBe(201);
    expect(again.json.repo).toBe(String(s.repoId));
    await l.sendAll(again.json.id, late, again.json.chunk);
    expect(await l.pusher.push(again.json.id)).toEqual({ kind: "done" });
    expect(s.repo.lfs.get(oidOf(late))?.equals(late)).toBe(true);
  });

  test("an upload that waited to be put into the repository here goes to GitHub after the switch", async () => {
    const s = await small();
    const waiting = randomBytes(12_000);
    // All of it came, and the worker did not put it here yet.
    const begun = await l.begin(s.m.project, waiting);
    expect(begun.json.repo).toBe(s.m.here);
    await l.sendAll(begun.json.id, waiting, begun.json.chunk);
    expect((await l.rowOf(begun.json.id))!.state).toBe("received");
    expect((await runMove(s.m)).at(-1)).toEqual({ kind: "done" });
    expect(await l.rowOf(begun.json.id)).toMatchObject({ provider: "github", repoId: s.repoId });
    expect((await l.checked(begun.json.id)).json.repo).toBe(String(s.repoId));
    expect(await l.pusher.push(begun.json.id)).toEqual({ kind: "done" });
    expect(s.repo.lfs.get(oidOf(waiting))?.equals(waiting)).toBe(true);
    expect(existsSync(lfsPathOf(s.m.gitdir, oidOf(waiting)))).toBe(false);
  });

  test("a push into the repository here while moving: merged into the project, and moved with it", async () => {
    const s = await small();
    let pushed: string | undefined;
    const outcomes = await runMove(s.m, {
      afterChunk: async (n) => {
        if (n === 0 && pushed === undefined) pushed = await pushHere(s.m, "during");
      },
    });
    expect(outcomes.at(-1)).toEqual({ kind: "done" });
    expect(s.repo.objects.has(pushed!, "commit")).toBe(true);
    expect(w.github.files(s.repoId).get("code/during.js")).toBe("main\n");
    await switchedOnce(s);
  });

  test("cancelled before the switch, the project stays here; paused, it waits; neither once switched", async () => {
    const s = await small();
    const moves = service().moves;
    await moves.pause(user(), s.m.project);
    expect(await mover().run(s.m.project)).toEqual({ kind: "none" });
    await moves.resume(user(), s.m.project);
    let cancelledAt: number | undefined;
    const outcome = await mover({
      afterChunk: async () => {
        if (cancelledAt === undefined) {
          cancelledAt = Date.now();
          await moves.cancel(user(), s.m.project);
        }
      },
    }).run(s.m.project);
    expect(outcome).toEqual({ kind: "none" });
    expect(await linkRow(s.m.project)).toMatchObject({ provider: "local" });
    expect((await moveRow(s.m.project))!.phase).toBe("cancelled");
    // Moved again into the same repository: on from where it was.
    await t.db
      .update(repoMoves)
      .set({ phase: "pushing" })
      .where(eq(repoMoves.projectId, s.m.project));
    expect((await runMove(s.m)).at(-1)).toEqual({ kind: "done" });
    await expect(moves.cancel(user(), s.m.project)).rejects.toMatchObject({ code: "switched" });
    await expect(moves.pause(user(), s.m.project)).rejects.toMatchObject({ code: "notMoving" });
  });

  test("while it moves, another repository, starting over, and letting go of the copy wait", async () => {
    const s = await small();
    await expect(
      service().link(user(), s.m.project, { create: { name: "another" }, switch: true }),
    ).rejects.toMatchObject({ code: "moving" });
    s.m.window.peer.connection.close();
    await hub.idle();
    expect(await hub.release(s.m.project)).toEqual({ kind: "busy" });
    await t.db
      .update(projectRepos)
      .set({ state: "paused", pauseReason: "broken" })
      .where(eq(projectRepos.projectId, s.m.project));
    await expect(service().restart(user(), s.m.project)).rejects.toMatchObject({ code: "moving" });
  });

  test("what keeps a project from moving says so, and nothing starts", async () => {
    const m = await made();
    const clone = join(dataDir, "wf");
    git(dataDir, "clone", "-q", m.gitdir, clone);
    mkdirSync(join(clone, ".github", "workflows"), { recursive: true });
    writeFileSync(join(clone, ".github", "workflows", "ci.yml"), "on: push\n");
    git(clone, "add", "-A");
    git(clone, "commit", "-q", "-m", "ci");
    git(clone, "push", "-q", "origin", "main");
    // Not a file of the project: the history has it all the same.
    await archiver().run(m.project, "check");
    await expect(
      service().moves.start(user(), m.project, { create: { name: "wf" } }, true),
    ).rejects.toMatchObject({
      code: "blocked",
      extra: { blockers: [expect.objectContaining({ code: "workflows" })] },
    });
    expect((await moveRow(m.project))!.phase).toBe("planned");
    expect([...w.github.repos.values()].some((repo) => repo.name === "wf")).toBe(false);
  });

  test("into a repository people have only where it has no commit", async () => {
    const m = await made();
    const used = w.github.addRepo(w.person, {
      name: `used-${Date.now()}`,
      select: true,
      files: { "README.md": "# hi\n" },
    });
    await expect(
      service().moves.start(user(), m.project, { existing: { id: used.id } }, true),
    ).rejects.toMatchObject({ code: "notEmpty" });
    const empty = w.github.addRepo(w.person, { name: `empty-${Date.now()}`, select: true });
    const status = await service().moves.start(
      user(),
      m.project,
      { existing: { id: empty.id } },
      true,
    );
    expect(status).toMatchObject({
      phase: "pushing",
      target: { fullName: `${w.person.login}/${empty.name}` },
    });
    expect(await runMove(m)).toEqual([{ kind: "done" }]);
    expect(tipOnGitHub(empty)).toBe((await linkRow(m.project)).headSha);
  });

  test("the large file storage of GitHub full: stops, and goes on later without putting again", async () => {
    const s = await small();
    w.github.faults.lfsQuota = true;
    expect(await mover().run(s.m.project)).toEqual({ kind: "stopped", reason: "githubQuota" });
    expect(await linkRow(s.m.project)).toMatchObject({ provider: "local" });
    w.github.faults.lfsQuota = false;
    await service().moves.resume(user(), s.m.project);
    expect(await runMove(s.m)).toEqual([{ kind: "done" }]);
    await switchedOnce(s);
  });

  test("a token that runs out is taken anew; a repository out of the installation stops it", async () => {
    const s = await small();
    w.github.expireInstallationTokens();
    expect(await runMove(s.m)).toEqual([{ kind: "done" }]);
    const other = await small();
    w.github.unselect(other.repoId);
    expect((await mover().run(other.m.project)).kind).toBe("stopped");
    expect(await linkRow(other.m.project)).toMatchObject({ provider: "local" });
  });

  test("without moving the merges along, what a merge brought would be written back: the switch has to", async () => {
    // Two projects alike: a secret pushed into the repository here and merged, moved to GitHub,
    // and taken away there by a forced push. For the second, the rows of its merges and archives
    // are put back to the repository here, as a switch without them would leave them.
    const after: { secret: boolean; inProject: boolean; outcomes: string[] }[] = [];
    for (const without of [false, true]) {
      const s = await small();
      const start = git(s.m.gitdir, "rev-parse", "main").trim();
      const clone = join(dataDir, `secret-${without}`);
      git(dataDir, "clone", "-q", s.m.gitdir, clone);
      writeFileSync(join(clone, "code", "secret.js"), "export const key = 'sk';\n");
      git(clone, "add", "-A");
      git(clone, "commit", "-q", "-m", "oops");
      git(clone, "push", "-q", "origin", "main");
      expect(await archiver().run(s.m.project, "check")).toMatchObject({ kind: "merging" });
      await mergeQueued(s.m);
      expect(s.m.window.store.exportFiles().files.has("code/secret.js")).toBe(true);
      await s.m.window.change({ type: "project.rename", params: { name: "编辑器的" } });
      expect((await runMove(s.m)).at(-1)).toEqual({ kind: "done" });
      if (without) {
        await t.db
          .update(archives)
          .set({ provider: "local", repoId: s.m.place.repoId })
          .where(eq(archives.projectId, s.m.project));
        await t.db
          .update(repoMerges)
          .set({ provider: "local", repoId: s.m.place.repoId })
          .where(eq(repoMerges.projectId, s.m.project));
      }
      // Taken away on GitHub, and people merge what GitHub has now.
      w.github.forcePush(s.repoId, w.person, start);
      const clean = w.github.commitAs(s.repoId, w.person, {
        "code/clean.js": "export const c = 1;\n",
      });
      expect(await archiver().run(s.m.project, "auto")).toEqual({
        kind: "paused",
        reason: "rewritten",
      });
      await service().mergeNow(user(), s.m.project, clean);
      const outcomes: string[] = [];
      for (let round = 0; round < 6; round += 1) {
        const outcome = await archiver().run(s.m.project, "auto");
        outcomes.push(outcome.kind === "paused" ? `paused:${outcome.reason}` : outcome.kind);
        if (outcome.kind !== "merging") break;
        await mergeQueued(s.m);
      }
      s.m.window.hear();
      after.push({
        secret: w.github.files(s.repoId).has("code/secret.js"),
        inProject: s.m.window.store.exportFiles().files.has("code/secret.js"),
        outcomes,
      });
    }
    const [moved, notMoved] = after;
    // As it should: what the history taken away brought goes out, and stays out.
    expect(moved).toEqual({
      secret: false,
      inProject: false,
      outcomes: ["merging", "merging", "archived"],
    });
    // Without: the archive does not see the merge that brought it, leaves it in the project, and
    // writes it back onto GitHub.
    expect(notMoved).toEqual({ secret: true, inProject: true, outcomes: ["merging", "archived"] });
  });

  test("counted objects that went missing here, and one in the history only larger than GitHub takes, stay", async () => {
    const s = await small();
    const rows = await t.db
      .select()
      .from(repoMoveObjects)
      .where(eq(repoMoveObjects.projectId, s.m.project));
    expect(rows).toEqual([]);
    rmSync(lfsPathOf(s.m.gitdir, oidOf(s.data[1]!)));
    expect((await runMove(s.m)).at(-1)).toEqual({ kind: "done" });
    const after = await t.db
      .select({ oid: repoMoveObjects.oid, state: repoMoveObjects.state })
      .from(repoMoveObjects)
      .where(eq(repoMoveObjects.projectId, s.m.project));
    expect(after.find((row) => row.oid === oidOf(s.data[1]!))?.state).toBe("missing");
    expect(s.repo.lfs.has(oidOf(s.data[1]!))).toBe(false);
  });

  test("a large file the project has that GitHub does not take stops the move; one only the history has stays behind", async () => {
    const m = await made();
    const used = randomBytes(50 * 1024 * 1024);
    const old = randomBytes(60 * 1024 * 1024);
    await asset(m, "u", "media/used.mov", used, m.here, true);
    await asset(m, "o", "media/old.mov", old, m.here, true);
    await archived(m, "code/a.js", "a\n");
    expect(await m.window.change({ type: "asset.remove", params: { asset: "o" } })).toMatchObject({
      t: "ack",
    });
    expect(await archiver().run(m.project, "auto")).toMatchObject({ kind: "archived" });
    // Only the history uses it now; the platform still notes it, as it was uploaded once.
    const known = async () =>
      (
        await t.db
          .select({ oid: lfsObjects.oid, size: lfsObjects.size })
          .from(lfsObjects)
          .where(and(eq(lfsObjects.provider, "local"), eq(lfsObjects.repoId, m.place.repoId)))
      ).toSorted((a, b) => a.oid.localeCompare(b.oid));
    const before = await known();
    expect(before.map((row) => row.oid)).toEqual(expect.arrayContaining([oidOf(used), oidOf(old)]));
    // GitHub takes nothing above 30,000 bytes: the one in use does not go.
    w.github.faults.lfsMaxBytes = 30_000;
    const { repo } = await startMove(m);
    expect(await mover().run(m.project)).toEqual({ kind: "stopped", reason: "tooLarge" });
    expect((await moveRow(m.project))!.detail).toContain("media/used.mov");
    // Which file, for people: the editor says what the project calls it.
    expect(await service().moves.status(user(), m.project)).toMatchObject({
      phase: "stopped",
      reason: "tooLarge",
      files: [{ oid: oidOf(used), size: used.length, path: "media/used.mov" }],
    });
    expect(await linkRow(m.project)).toMatchObject({ provider: "local", movedFrom: null });
    expect(await known()).toEqual(before);
    expect(repo.lfs.has(oidOf(used))).toBe(false);
    // Taking 55 MB: the one in use goes, the one only the history has stays behind, here.
    w.github.faults.lfsMaxBytes = 55 * 1024 * 1024;
    // Going on, it is no longer said.
    expect((await service().moves.resume(user(), m.project)).files).toBeUndefined();
    expect((await runMove(m)).at(-1)).toEqual({ kind: "done" });
    expect(repo.lfs.has(oidOf(used))).toBe(true);
    expect(repo.lfs.has(oidOf(old))).toBe(false);
    const states = await t.db
      .select({ oid: repoMoveObjects.oid, state: repoMoveObjects.state })
      .from(repoMoveObjects)
      .where(eq(repoMoveObjects.projectId, m.project));
    expect(states.find((row) => row.oid === oidOf(old))?.state).toBe("tooLarge");
    expect(await linkRow(m.project)).toMatchObject({ provider: "github" });
  });

  test("a file an asset had before it was replaced, larger than GitHub takes, stays behind: the move is done", async () => {
    const m = await made();
    const now = randomBytes(1024 * 1024);
    await asset(m, "a", "media/now.mov", now, m.here, true);
    await archived(m, "code/a.js", "a\n");
    // 2.5 GB the asset had before it was replaced: on the disk here, noted, and named by nothing
    // the project has now (a file of holes, as nothing reads it).
    const before = "ab".repeat(32);
    const size = 2_500_000_000;
    const target = lfsPathOf(m.gitdir, before);
    mkdirSync(join(target, ".."), { recursive: true });
    writeFileSync(target, "");
    truncateSync(target, size);
    await t.db
      .insert(lfsObjects)
      .values({ provider: "local", repoId: m.place.repoId, oid: before, size });
    // Counting says it stays behind, and nothing keeps the project back.
    const counted = await service().moves.plan(user(), m.project);
    expect(counted.plan?.lfs.tooLargeHistory.map((object) => object.oid)).toEqual([before]);
    expect(counted.plan?.lfs.tooLargeInUse).toEqual([]);
    expect(counted.plan?.blockers).toEqual([]);
    const { repo } = await startMove(m);
    expect((await runMove(m)).at(-1)).toEqual({ kind: "done" });
    expect(await linkRow(m.project)).toMatchObject({ provider: "github" });
    expect(repo.lfs.has(oidOf(now))).toBe(true);
    expect(repo.lfs.has(before)).toBe(false);
    // It stays in the repository here, and noted there.
    expect(existsSync(target)).toBe(true);
    const states = await t.db
      .select({ oid: repoMoveObjects.oid, state: repoMoveObjects.state })
      .from(repoMoveObjects)
      .where(eq(repoMoveObjects.projectId, m.project));
    expect(states.find((row) => row.oid === before)?.state).toBe("tooLarge");
  });

  test("once moved, a file only the repository here has, used again, comes from there; one nowhere is missing", async () => {
    const m = await made();
    const now = randomBytes(20_000);
    const before = randomBytes(60_000);
    await asset(m, "a", "media/now.mov", now, m.here, true);
    await asset(m, "b", "media/before.mov", before, m.here, true);
    await archived(m, "code/a.js", "a\n");
    // Replaced: only the history names it, and GitHub does not take it.
    expect(await m.window.change({ type: "asset.remove", params: { asset: "b" } })).toMatchObject({
      t: "ack",
    });
    expect(await archiver().run(m.project, "auto")).toMatchObject({ kind: "archived" });
    w.github.faults.lfsMaxBytes = 50_000;
    const { repo } = await startMove(m);
    expect((await runMove(m)).at(-1)).toEqual({ kind: "done" });
    expect(await linkRow(m.project)).toMatchObject({ provider: "github" });
    expect(repo.lfs.has(oidOf(before))).toBe(false);
    // GitHub says of an object it does not have that it does not have it, whatever its size.
    w.github.faults.lfsMaxBytes = 2 * 1024 ** 3;
    // Used again, as an undo or a late change of a page brings it back, by its old place.
    expect(
      await m.window.change({
        type: "asset.add",
        params: {
          id: "b",
          asset: {
            kind: "video",
            path: "media/before.mov",
            hash: hashOf(before),
            size: before.length,
          },
        },
      }),
    ).toMatchObject({ t: "ack" });
    const object = { oid: oidOf(before), size: before.length };
    const looked = await l.lookup(m.project, [object, { oid: oidOf(now), size: now.length }]);
    expect(looked.json).toEqual({
      objects: [
        { oid: oidOf(before), state: "ready" },
        { oid: oidOf(now), state: "ready" },
      ],
    });
    const got = await l.download(m.project, before, "bytes=0-");
    expect(got.status).toBe(206);
    expect(oidOf(got.body)).toBe(oidOf(before));
    // Neither on GitHub nor here: missing, as ever.
    const nowhere = randomBytes(1000);
    expect(
      (await l.lookup(m.project, [{ oid: oidOf(nowhere), size: nowhere.length }])).json,
    ).toEqual({ objects: [{ oid: oidOf(nowhere), state: "missing" }] });
    expect((await l.download(m.project, nowhere, "bytes=0-")).status).toBe(410);
    // Gone from the repository here too: missing, as ever.
    rmSync(lfsPathOf(m.gitdir, oidOf(before)));
    expect((await l.lookup(m.project, [object])).json).toEqual({
      objects: [{ oid: oidOf(before), state: "missing" }],
    });
    expect((await l.download(m.project, before, "bytes=0-")).status).toBe(410);
  });

  test("a working copy that does not read whole: everything noted here counts as in use, and keeps the switch back", async () => {
    const m = await made();
    const now = randomBytes(20_000);
    const before = randomBytes(60_000);
    await asset(m, "a", "media/now.mov", now, m.here, true);
    await asset(m, "b", "media/before.mov", before, m.here, true);
    await archived(m, "code/a.js", "a\n");
    expect(await m.window.change({ type: "asset.remove", params: { asset: "b" } })).toMatchObject({
      t: "ack",
    });
    expect(await archiver().run(m.project, "auto")).toMatchObject({ kind: "archived" });
    // An update of the working copy gone: the head says one more than there is, a gap in its
    // numbers, and it does not read (what it has is as it was, so the test is not of that).
    await t.db
      .update(projects)
      .set({ head: sql`${projects.head} + 1` })
      .where(eq(projects.id, m.project));
    w.github.faults.lfsMaxBytes = 50_000;
    const { repo } = await startMove(m);
    // The one replaced counts as in use, as nothing says otherwise: the move stops over it.
    expect(await mover().run(m.project)).toEqual({ kind: "stopped", reason: "tooLarge" });
    expect(
      (await service().moves.status(user(), m.project)).files?.map((file) => file.oid),
    ).toEqual([oidOf(before)]);
    expect(await linkRow(m.project)).toMatchObject({ provider: "local", movedFrom: null });
    expect(repo.lfs.has(oidOf(before))).toBe(false);
  });

  test("a file the working copy uses, not archived yet, that GitHub does not take stops the move", async () => {
    const m = await made();
    const fresh = randomBytes(1024 * 1024);
    // In the project, uploaded here, and not in any archive yet.
    await asset(m, "f", "media/fresh.mov", fresh, m.here, true);
    expect(git(m.gitdir, "ls-tree", "-r", "--name-only", "main")).not.toContain("fresh");
    w.github.faults.lfsMaxBytes = 30_000;
    const { repo } = await startMove(m);
    expect(await mover().run(m.project)).toEqual({ kind: "stopped", reason: "tooLarge" });
    expect(await service().moves.status(user(), m.project)).toMatchObject({
      phase: "stopped",
      reason: "tooLarge",
      files: [{ oid: oidOf(fresh), size: fresh.length }],
    });
    expect(await linkRow(m.project)).toMatchObject({ provider: "local", movedFrom: null });
    expect(repo.lfs.has(oidOf(fresh))).toBe(false);
    // Taken out of the project meanwhile: nothing uses it, and the move goes on to the end.
    expect(await m.window.change({ type: "asset.remove", params: { asset: "f" } })).toMatchObject({
      t: "ack",
    });
    await service().moves.resume(user(), m.project);
    expect((await runMove(m)).at(-1)).toEqual({ kind: "done" });
    expect(await linkRow(m.project)).toMatchObject({ provider: "github" });
  });

  test("a switch that a dead worker left behind keeps uploads waiting a few minutes at most", async () => {
    const s = await small();
    await t.db
      .update(repoMoves)
      .set({ phase: "switching", updatedAt: w.time.now })
      .where(eq(repoMoves.projectId, s.m.project));
    const data = randomBytes(5000);
    const waits = await l.begin(s.m.project, data);
    expect(waits.status).toBe(503);
    w.time.later(6 * 60_000);
    const goes = await l.begin(s.m.project, data);
    expect(goes.status).toBe(201);
    await l.sendAll(goes.json.id, data, goes.json.chunk);
    expect(await l.pusher.push(goes.json.id)).toEqual({ kind: "done" });
  });

  test("while it switches, a push into the repository here is turned away; where it did not switch, taken again", async () => {
    const s = await small();
    const pushInto = (name: string) => {
      const clone = join(dataDir, `hook-${name}`);
      git(dataDir, "clone", "-q", s.m.gitdir, clone);
      writeFileSync(join(clone, `${name}.txt`), `${name}\n`);
      git(clone, "add", "-A");
      git(clone, "commit", "-q", "-m", name);
      return spawnSync("git", ["push", "origin", "main"], { cwd: clone, encoding: "utf8" });
    };
    let during: ReturnType<typeof pushInto> | undefined;
    const first = await mover({
      afterBranch: () => {
        during = pushInto("during");
        throw new Crash("killed");
      },
    }).run(s.m.project);
    expect(first.kind).toBe("waiting");
    expect(during!.status).not.toBe(0);
    expect(during!.stderr).toContain("正在搬到 GitHub");
    // Not switched: pushes go in again.
    expect(pushInto("after").status).toBe(0);
  });

  test("a push refused again and again for where the hidden ref is stops the move", async () => {
    const s = await small();
    const refusing = new RepoMover({
      db: t.db,
      local: host,
      github: w.host,
      remote: (place, info) => {
        const real = w.host.receivePack(place, info);
        return {
          refs: () => real.refs(),
          push: async () => {
            throw new PushRejected("remoteMoved", "refs/animaquill/move failed to update ref");
          },
        };
      },
      enqueueArchive: async () => {},
      webUrl: WEB_URL,
      log: quiet,
      now: () => w.time.now,
      wait: async () => {},
    });
    const outcomes: MoveOutcome[] = [];
    for (let n = 0; n < 8; n += 1) {
      const outcome = await refusing.run(s.m.project);
      outcomes.push(outcome);
      if (outcome.kind !== "waiting") break;
      w.time.now = new Date(outcome.at.getTime() + 1);
    }
    expect(outcomes.filter((outcome) => outcome.kind === "waiting")).toHaveLength(REFUSED_MOST - 1);
    expect(outcomes.at(-1)).toEqual({ kind: "stopped", reason: "pushRefused" });
    expect(await linkRow(s.m.project)).toMatchObject({ provider: "local" });
  });

  test("checking thousands of large files on GitHub keeps the switch fresh, a hundred at a time", async () => {
    const m = await made();
    // 250 small ones the platform knows here: three hundreds to check.
    for (let n = 0; n < 250; n += 1) {
      const data = Buffer.from(`object ${n} ${Math.random()}`);
      const target = lfsPathOf(m.gitdir, oidOf(data));
      mkdirSync(join(target, ".."), { recursive: true });
      writeFileSync(target, data);
      await t.db
        .insert(lfsObjects)
        .values({ provider: "local", repoId: m.place.repoId, oid: oidOf(data), size: data.length });
    }
    await startMove(m);
    // Each check of sizes takes four minutes, as GitHub could; how old the switch is, each time.
    const ages: number[] = [];
    const slow: typeof w.host = {
      open(place, options) {
        const session = w.host.open(place, options);
        return new Proxy(session, {
          get(target, key) {
            if (key !== "lfsSizes") {
              const value = Reflect.get(target, key) as unknown;
              return typeof value === "function" ? value.bind(target) : value;
            }
            return async (objects: Parameters<typeof session.lfsSizes>[0]) => {
              const row = await moveRow(m.project);
              if (row?.phase === "switching")
                ages.push(w.time.now.getTime() - row.updatedAt.getTime());
              w.time.later(4 * 60_000);
              return session.lfsSizes(objects);
            };
          },
        });
      },
      receivePack: (place, info) => w.host.receivePack(place, info),
    } as typeof w.host;
    const moving = new RepoMover({
      db: t.db,
      local: host,
      github: slow,
      remote: (place, info) => w.host.receivePack(place, info),
      enqueueArchive: async () => {},
      webUrl: WEB_URL,
      log: quiet,
      now: () => w.time.now,
      wait: async () => {},
    });
    expect(await moving.run(m.project)).toEqual({ kind: "done" });
    expect(ages.length).toBeGreaterThanOrEqual(3);
    for (const age of ages) expect(age).toBeLessThan(5 * 60_000);
  });

  test("refusals count anew once people go on, and once a push goes through", async () => {
    const s = await small();
    let refuse = true;
    const refusing = () =>
      new RepoMover({
        db: t.db,
        local: host,
        github: w.host,
        remote: (place, info) => {
          const real = w.host.receivePack(place, info);
          return {
            refs: () => real.refs(),
            push: async (...args: Parameters<typeof real.push>) => {
              if (refuse) throw new PushRejected("remoteMoved", "failed to update ref");
              return real.push(...args);
            },
          };
        },
        enqueueArchive: async () => {},
        webUrl: WEB_URL,
        log: quiet,
        now: () => w.time.now,
        wait: async () => {},
      });
    const refusedTimes = async (times: number) => {
      for (let n = 0; n < times; n += 1) {
        const outcome = await refusing().run(s.m.project);
        expect(outcome.kind).toBe("waiting");
        if (outcome.kind === "waiting") w.time.now = new Date(outcome.at.getTime() + 1);
      }
    };
    await refusedTimes(REFUSED_MOST - 1);
    expect((await moveRow(s.m.project))!.progress.refused).toBe(REFUSED_MOST - 1);
    // People pause and go on: counted from nothing again, and four more do not stop it.
    await service().moves.pause(user(), s.m.project);
    await service().moves.resume(user(), s.m.project);
    expect((await moveRow(s.m.project))!.progress.refused).toBe(0);
    await refusedTimes(REFUSED_MOST - 1);
    expect((await moveRow(s.m.project))!.phase).toBe("waiting");
    // Once pushes go through, nothing of before counts.
    refuse = false;
    expect(await refusing().run(s.m.project)).toEqual({ kind: "done" });
    expect((await moveRow(s.m.project))!.progress.refused).toBe(0);
  });

  // ---- the copy of before a move (copy.ts)

  /**
   * A project moved to GitHub with a file GitHub did not take, which an asset had before it was
   * replaced: done, the copy here on the disk with that file in it.
   */
  const movedWithOld = async () => {
    const m = await made();
    const now = randomBytes(20_000);
    const before = randomBytes(60_000);
    await asset(m, "a", "media/now.mov", now, m.here, true);
    await asset(m, "b", "media/before.mov", before, m.here, true);
    await archived(m, "code/a.js", "a\n");
    expect(await m.window.change({ type: "asset.remove", params: { asset: "b" } })).toMatchObject({
      t: "ack",
    });
    expect(await archiver().run(m.project, "auto")).toMatchObject({ kind: "archived" });
    w.github.faults.lfsMaxBytes = 50_000;
    const started = await startMove(m);
    expect((await runMove(m)).at(-1)).toEqual({ kind: "done" });
    w.github.faults.lfsMaxBytes = 2 * 1024 ** 3;
    const link = await linkRow(m.project);
    expect(link).toMatchObject({ provider: "github", movedFrom: { sha: link.headSha } });
    return { m, ...started, now, before };
  };
  type Moved = Awaited<ReturnType<typeof movedWithOld>>;
  const localRows = (m: Made) =>
    t.db
      .select()
      .from(lfsObjects)
      .where(and(eq(lfsObjects.provider, "local"), eq(lfsObjects.repoId, m.place.repoId)));
  const removing = () => join(dataDir, "repos", ".removing");
  /** What the dialog shows people of the copy, as it asks before taking it away. */
  const seen = (s: Moved) => service().moves.copy(user(), s.m.project);
  /** Taking the copy away is refused for `code`, and nothing of it changed. */
  const kept = async (s: Moved, code: string) => {
    const rows = (await localRows(s.m)).length;
    const files = git(s.m.gitdir, "count-objects", "-v");
    const error = await service()
      .moves.removeCopy(user(), s.m.project, (await seen(s)).confirm)
      .then(
        () => undefined,
        (refused: unknown) =>
          refused as { code?: string; extra?: { problems?: { code: string }[] } },
      );
    expect(error?.code).toBe("copyKept");
    expect(error?.extra?.problems?.map((problem) => problem.code)).toContain(code);
    expect(existsSync(join(s.m.gitdir, "HEAD"))).toBe(true);
    expect(git(s.m.gitdir, "count-objects", "-v")).toBe(files);
    expect((await localRows(s.m)).length).toBe(rows);
    expect((await moveRow(s.m.project))!.copyRemovedAt).toBeNull();
    expect(existsSync(removing()) ? readdirSync(removing()) : []).toEqual([]);
  };

  test("the copy of before goes once all of it is on GitHub: said first what only it has, its objects forgotten", async () => {
    const s = await movedWithOld();
    const checked = await service().moves.copy(user(), s.m.project);
    expect(checked.problems).toEqual([]);
    expect(checked.dir).toBe(s.m.place.dir);
    expect(checked.bytes).toBeGreaterThan(80_000);
    // The file only it has, by its name in the history, as GitHub did not take it.
    expect(checked.files).toEqual([
      { oid: oidOf(s.before), size: s.before.length, path: "media/before.mov", state: "tooLarge" },
    ]);
    expect(checked.filesCount).toBe(1);
    expect(checked.target.fullName).toBe(`${w.person.login}/${s.name}`);
    const used = (await l.uploads.localSummary())!.usedBytes;
    expect((await localRows(s.m)).length).toBe(2);
    // Downloads of what GitHub does not have come from it meanwhile.
    expect((await l.download(s.m.project, s.before, "bytes=0-")).status).toBe(206);

    const removed = await service().moves.removeCopy(user(), s.m.project, checked.confirm);
    expect(removed.bytes).toBe(checked.bytes);
    expect(existsSync(s.m.gitdir)).toBe(false);
    expect(readdirSync(removing())).toEqual([]);
    expect(await localRows(s.m)).toEqual([]);
    expect((await l.uploads.localSummary())!.usedBytes).toBe(used - s.now.length - s.before.length);
    expect((await moveRow(s.m.project))!.copyRemovedAt).not.toBeNull();
    // Gone with it: missing, as anything nowhere is.
    expect((await l.download(s.m.project, s.before, "bytes=0-")).status).toBe(410);
    expect((await l.download(s.m.project, s.now, "bytes=0-")).status).toBe(206);
    expect((await service().moves.status(user(), s.m.project)).copy).toBeUndefined();
    await expect(
      service().moves.removeCopy(user(), s.m.project, checked.confirm),
    ).rejects.toMatchObject({
      code: "removed",
    });
    // Tidying up again writes nothing where it was.
    await t.db
      .update(repoMoves)
      .set({ cleanedAt: null })
      .where(eq(repoMoves.projectId, s.m.project));
    expect(await mover().run(s.m.project)).toEqual({ kind: "done" });
    expect(existsSync(s.m.gitdir)).toBe(false);
    // The project goes on on GitHub.
    await archived(s.m, "code/b.js", "b\n");
    expect(w.github.files(s.repoId).get("code/b.js")).toBe("b\n");
  });

  test("not where somebody pushed into the copy since: those commits are only there", async () => {
    const s = await movedWithOld();
    // As where the hook that turns pushes away could not be put there.
    rmSync(join(s.m.gitdir, "hooks", "pre-receive"));
    const clone = join(dataDir, "pushed-late");
    git(dataDir, "clone", "-q", s.m.gitdir, clone);
    writeFileSync(join(clone, "late.txt"), "late\n");
    git(clone, "add", "-A");
    git(clone, "commit", "-q", "-m", "late");
    git(clone, "push", "-q", "origin", "main");
    expect((await service().moves.copy(user(), s.m.project)).problems).toEqual([
      { code: "pushedHere" },
    ]);
    await kept(s, "pushedHere");
    // Pushed to GitHub as well: not only there any more.
    const late = git(s.m.gitdir, "rev-parse", "main").trim();
    const switched = (await linkRow(s.m.project)).movedFrom!.sha!;
    const shas = git(s.m.gitdir, "rev-list", "--objects", `${switched}..${late}`)
      .trim()
      .split("\n")
      .map((line) => line.split(" ")[0]!);
    const objects = host.objectsOf(s.m.place);
    const remote = w.host.receivePack(
      { provider: "github", installationId: w.installation, repoId: s.repoId },
      { owner: w.person.login, name: s.name },
    );
    const refs = await remote.refs();
    await remote.push(
      [{ ref: "refs/heads/main", from: switched, to: late }],
      () => writePack(shas, (sha) => objectOf(objects, sha)),
      refs.capabilities,
    );
    expect(s.repo.refs.get("main")).toBe(late);
    expect((await service().moves.copy(user(), s.m.project)).problems).toEqual([]);
  });

  test("not where GitHub's branch does not have the commit the project was switched at", async () => {
    const s = await movedWithOld();
    const first = w.github.history(s.repoId).at(-1)!.sha;
    s.repo.refs.set(s.repo.defaultBranch, first);
    expect((await service().moves.copy(user(), s.m.project)).problems).toEqual([
      { code: "notOnGitHub" },
    ]);
    await kept(s, "notOnGitHub");
  });

  test("not where GitHub lacks an object the move put there", async () => {
    const s = await movedWithOld();
    s.repo.lfs.delete(oidOf(s.now));
    const checked = await service().moves.copy(user(), s.m.project);
    expect(checked.problems).toContainEqual({
      code: "objectsMissing",
      files: [{ oid: oidOf(s.now), size: s.now.length, path: "media/now.mov" }],
    });
    await kept(s, "objectsMissing");
  });

  test("not where the working copy uses a file only the copy has", async () => {
    const s = await movedWithOld();
    // Used again, as an undo brings it back.
    expect(
      await s.m.window.change({
        type: "asset.add",
        params: {
          id: "b",
          asset: {
            kind: "video",
            path: "media/before.mov",
            hash: hashOf(s.before),
            size: s.before.length,
          },
        },
      }),
    ).toMatchObject({ t: "ack" });
    const checked = await service().moves.copy(user(), s.m.project);
    expect(checked.problems).toEqual([
      {
        code: "inUseMissing",
        files: [{ oid: oidOf(s.before), size: s.before.length, path: "media/before.mov" }],
      },
    ]);
    await kept(s, "inUseMissing");
  });

  test("a process that dies once the copy is set aside: put back as it starts; once noted: taken away", async () => {
    const s = await movedWithOld();
    const rows = (await localRows(s.m)).length;
    const dying = (copyCrashes: CopyCrashes) => service({ copyCrashes });
    await expect(
      dying({
        afterAside: () => {
          throw new Crash("died");
        },
      }).moves.removeCopy(user(), s.m.project, (await seen(s)).confirm),
    ).rejects.toThrow("died");
    // A crash that is no exception leaves it set aside: as the process that died left it.
    expect(existsSync(join(s.m.gitdir, "HEAD"))).toBe(true);
    renameSync(s.m.gitdir, join(removing(), `${s.m.project}.git`));
    expect(await finishRemovals(t.db, host, quiet)).toEqual({ removed: 0, back: 1 });
    expect(existsSync(join(s.m.gitdir, "HEAD"))).toBe(true);
    expect((await localRows(s.m)).length).toBe(rows);
    expect((await moveRow(s.m.project))!.copyRemovedAt).toBeNull();

    // Noted, and the process gone before the folder went.
    await expect(
      dying({
        afterNoted: () => {
          throw new Crash("died later");
        },
      }).moves.removeCopy(user(), s.m.project, (await seen(s)).confirm),
    ).rejects.toThrow("died later");
    expect(existsSync(s.m.gitdir)).toBe(false);
    expect(readdirSync(removing())).toEqual([`${s.m.project}.git`]);
    expect(await localRows(s.m)).toEqual([]);
    expect((await moveRow(s.m.project))!.copyRemovedAt).not.toBeNull();
    expect(await finishRemovals(t.db, host, quiet)).toEqual({ removed: 1, back: 0 });
    expect(readdirSync(removing())).toEqual([]);
    expect(existsSync(s.m.gitdir)).toBe(false);
  });

  test("not where the copy does not read: what cannot be listed is not said to be on GitHub", async () => {
    const s = await movedWithOld();
    const disk = nodeDisk();
    const failing = new LocalGitRepoHost({
      dataDir,
      log: quiet,
      disk: {
        ...disk,
        readdir: async (path) => {
          if (path.includes(`${s.m.project}.git`) && path.includes(join("lfs", "objects")))
            throw Object.assign(new Error("permission denied"), { code: "EACCES" });
          return disk.readdir(path);
        },
      },
    });
    const checked = await service({ local: failing }).moves.copy(user(), s.m.project);
    expect(checked.problems).toContainEqual({ code: "copyUnreadable", reason: "EACCES" });
    await expect(
      service({ local: failing }).moves.removeCopy(user(), s.m.project, checked.confirm),
    ).rejects.toMatchObject({ code: "copyKept" });
    expect(existsSync(join(s.m.gitdir, "HEAD"))).toBe(true);
    expect((await localRows(s.m)).length).toBe(2);
    expect((await moveRow(s.m.project))!.copyRemovedAt).toBeNull();
  });

  test("only as people saw it: another list now, or a push as it is set aside, keeps it", async () => {
    const s = await movedWithOld();
    const saw = await seen(s);
    // What goes with it changed since people looked: they look again.
    await expect(
      service().moves.removeCopy(user(), s.m.project, "0".repeat(64)),
    ).rejects.toMatchObject({ code: "copyChanged", extra: { confirm: saw.confirm } });
    const extra = randomBytes(3000);
    const target = lfsPathOf(s.m.gitdir, oidOf(extra));
    mkdirSync(join(target, ".."), { recursive: true });
    writeFileSync(target, extra);
    await expect(
      service().moves.removeCopy(user(), s.m.project, saw.confirm),
    ).rejects.toMatchObject({ code: "copyChanged" });
    const again = await seen(s);
    expect(again.files.map((file) => file.oid)).toContain(oidOf(extra));
    // A push that comes in between the check and the rename: put back, nothing goes.
    const tip = git(s.m.gitdir, "rev-parse", "main").trim();
    await expect(
      service({
        copyCrashes: {
          afterAside: () => {
            writeFileSync(
              join(removing(), `${s.m.project}.git`, "refs", "heads", "late"),
              `${tip}\n`,
            );
          },
        },
      }).moves.removeCopy(user(), s.m.project, again.confirm),
    ).rejects.toMatchObject({ code: "copyKept", extra: { problems: [{ code: "changedNow" }] } });
    expect(existsSync(join(s.m.gitdir, "refs", "heads", "late"))).toBe(true);
    expect(readdirSync(removing())).toEqual([]);
    expect((await localRows(s.m)).length).toBe(2);
    expect((await moveRow(s.m.project))!.copyRemovedAt).toBeNull();
  });

  test("a branch or tag only the copy has goes with it, said first; one GitHub has is not said", async () => {
    const s = await movedWithOld();
    const first = git(s.m.gitdir, "rev-list", "--max-parents=0", "main").trim();
    git(s.m.gitdir, "tag", "v1", first);
    rmSync(join(s.m.gitdir, "hooks", "pre-receive"));
    const clone = join(dataDir, "side-branch");
    git(dataDir, "clone", "-q", s.m.gitdir, clone);
    git(clone, "checkout", "-q", "-b", "side");
    writeFileSync(join(clone, "side.txt"), "side\n");
    git(clone, "add", "-A");
    git(clone, "commit", "-q", "-m", "side");
    git(clone, "push", "-q", "origin", "side");
    const side = git(clone, "rev-parse", "HEAD").trim();
    const checked = await seen(s);
    expect(checked.problems).toEqual([]);
    expect(checked.refs).toEqual([{ name: "refs/heads/side", sha: side }]);
    await service().moves.removeCopy(user(), s.m.project, checked.confirm);
    expect(existsSync(s.m.gitdir)).toBe(false);
  });

  test("set aside by a request that could not put it back: the next one puts it back first, and goes on", async () => {
    const s = await movedWithOld();
    const saw = await seen(s);
    mkdirSync(removing(), { recursive: true });
    renameSync(s.m.gitdir, join(removing(), `${s.m.project}.git`));
    // Looked at: back where it was, and as it was.
    const checked = await seen(s);
    expect(existsSync(join(s.m.gitdir, "HEAD"))).toBe(true);
    expect(checked.confirm).toBe(saw.confirm);
    renameSync(s.m.gitdir, join(removing(), `${s.m.project}.git`));
    // Taken away: back first, checked, then gone.
    await service().moves.removeCopy(user(), s.m.project, saw.confirm);
    expect(existsSync(s.m.gitdir)).toBe(false);
    expect(readdirSync(removing())).toEqual([]);
    expect((await moveRow(s.m.project))!.copyRemovedAt).not.toBeNull();
  });

  test("once its project is deleted, the copy is listed last as moved, and restored it takes pushes again", async () => {
    const s = await movedWithOld();
    const other = await made();
    await t.db.delete(projects).where(eq(projects.id, s.m.project));
    // The other project is saved here: not listed. A third one deleted, never moved: listed first.
    const third = await made();
    await t.db.delete(projects).where(eq(projects.id, third.project));
    const listed = (await service().localRepositories(user())).repositories;
    expect(listed.map((repo) => repo.dir)).toEqual([third.place.dir, s.m.place.dir]);
    expect(listed[0]!.movedTo).toBeUndefined();
    expect(listed[1]!.movedTo).toEqual({
      fullName: `${w.person.login}/${s.name}`,
      url: `${WEB_URL}/${w.person.login}/${s.name}`,
    });
    expect(listed.map((repo) => repo.dir)).not.toContain(other.place.dir);
    const restored = await service({
      rebuild: async (id) => {
        await rebuilder().run(id);
      },
    }).restoreLocal(user(), s.m.place.dir);
    expect(await linkRow(restored.project.id)).toMatchObject({
      provider: "local",
      localDir: s.m.place.dir,
    });
    expect(readFileSync(join(s.m.gitdir, "config"), "utf8")).not.toContain("movedTo");
    const clone = join(dataDir, "after-restore");
    git(dataDir, "clone", "-q", s.m.gitdir, clone);
    writeFileSync(join(clone, "again.txt"), "again\n");
    git(clone, "add", "-A");
    git(clone, "commit", "-q", "-m", "again");
    git(clone, "push", "-q", "origin", "main");
  });

  test("the overview: projects saved here, moves on their way, and copies of before a move", async () => {
    const s = await movedWithOld();
    const here = await made();
    const blob = randomBytes(5000);
    await asset(here, "z", "media/z.wav", blob);
    await archived(here, "code/z.js", "z\n");
    const going = await small();
    const overview = await service().moves.overview(user());
    expect(overview.here.find((each) => each.id === here.project)).toMatchObject({
      name: "片子",
      lfs: { count: 1, bytes: blob.length },
      blockers: [],
    });
    expect(overview.here.find((each) => each.id === here.project)!.archives).toBeGreaterThan(1);
    expect(overview.here.map((each) => each.id)).not.toContain(s.m.project);
    expect(overview.here.map((each) => each.id)).not.toContain(going.m.project);
    expect(overview.moves).toEqual([
      expect.objectContaining({
        id: going.m.project,
        phase: "pushing",
        target: `${w.person.login}/${going.name}`,
      }),
    ]);
    // Not in hand: waiting its turn. In hand: going.
    expect(overview.moves[0]?.queued).toBeGreaterThanOrEqual(0);
    await t.db
      .update(repoMoves)
      .set({
        progress: sql`${repoMoves.progress} || '{"runningAt":"2026-11-30T00:00:00Z"}'::jsonb`,
      })
      .where(eq(repoMoves.projectId, going.m.project));
    const inHand = await service().moves.overview(user());
    expect(inHand.moves[0]?.queued).toBeUndefined();
    // A run takes it in hand, and lets go of it as it ends.
    await t.db
      .update(repoMoves)
      .set({ progress: sql`${repoMoves.progress} - 'runningAt'` })
      .where(eq(repoMoves.projectId, going.m.project));
    await mover().run(going.m.project);
    expect((await moveRow(going.m.project))!.progress.runningAt).toBeUndefined();
    expect(overview.copies.count).toBe(1);
    expect(overview.copies.bytes).toBe((await service().moves.copy(user(), s.m.project)).bytes);
  });

  test(
    "many at once: one after another through the queue; one blocked back and one stopped hold up none of the rest",
    { timeout: 180_000 },
    async () => {
      // Moves other tests left on their way are not this one's.
      await t.db.delete(repoMoves);
      const first = await made();
      const quota = await made();
      await asset(quota, "q", "media/q.mp4", randomBytes(30_000));
      await archived(quota, "code/q.js", "q\n");
      const blocked = await made();
      const clone = join(dataDir, "wf-many");
      git(dataDir, "clone", "-q", blocked.gitdir, clone);
      mkdirSync(join(clone, ".github", "workflows"), { recursive: true });
      writeFileSync(join(clone, ".github", "workflows", "ci.yml"), "on: push\n");
      git(clone, "add", "-A");
      git(clone, "commit", "-q", "-m", "ci");
      git(clone, "push", "-q", "origin", "main");
      await archiver().run(blocked.project, "check");
      await mergeQueued(blocked);
      const last = await made();
      const boss = await startJobs(t.config, quiet);
      try {
        let running = 0;
        let most = 0;
        const runs: string[] = [];
        const counting = {
          run: async (project: string) => {
            running += 1;
            most = Math.max(most, running);
            runs.push(project);
            try {
              return await mover().run(project);
            } finally {
              running -= 1;
            }
          },
        } as unknown as RepoMover;
        await startMoving(boss, { db: t.db, mover: counting, log: quiet });
        const moving = new RepositoryService({
          db: t.db,
          host: w.host,
          people: new GitHubPersonRepos({ apiUrl: API, fetch: w.github.fetch }),
          local: host,
          tokenFor: async () => w.github.grant(w.person),
          enqueue: async (job) => {
            archivesQueued.push(job.project);
          },
          isQueued: async () => false,
          webUrl: WEB_URL,
          log: quiet,
          now: () => w.time.now,
          moves: { enqueue: (project) => enqueueMove(boss, project), webUrl: WEB_URL },
        });
        // GitHub's large file storage is full: only the one with a large file stops.
        w.github.faults.lfsQuota = true;
        const outcomes: string[] = [];
        for (const [m, name] of [
          [first, "first"],
          [quota, "quota"],
          [blocked, "kept"],
          [last, "last"],
        ] as const)
          outcomes.push(
            await moving.moves.start(user(), m.project, { create: { name } }, true).then(
              (status) => status.phase,
              (error: { code?: string }) => error.code ?? "failed",
            ),
          );
        expect(outcomes).toEqual(["pushing", "pushing", "blocked", "pushing"]);
        const phases = async () =>
          Promise.all(
            [first, quota, blocked, last].map(async (m) => (await moveRow(m.project))?.phase),
          );
        for (let waited = 0; waited < 120; waited += 1) {
          const now = await phases();
          if (now[0] === "done" && now[1] === "stopped" && now[3] === "done") break;
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
        expect(await phases()).toEqual(["done", "stopped", "planned", "done"]);
        expect((await moveRow(quota.project))!.reason).toBe("githubQuota");
        expect(await linkRow(quota.project)).toMatchObject({ provider: "local" });
        expect(await linkRow(blocked.project)).toMatchObject({ provider: "local" });
        expect(await linkRow(last.project)).toMatchObject({ provider: "github" });
        // One at a time, in the order they were started.
        expect(most).toBe(1);
        const firstRuns = [...new Set(runs)];
        expect(firstRuns).toEqual([first.project, quota.project, last.project]);
        // The one that stopped goes on once there is room, and moves too.
        w.github.faults.lfsQuota = false;
        await moving.moves.resume(user(), quota.project);
        for (let waited = 0; waited < 60; waited += 1) {
          if ((await moveRow(quota.project))?.phase === "done") break;
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
        expect((await moveRow(quota.project))!.phase).toBe("done");
      } finally {
        await boss.stop({ graceful: false });
      }
    },
  );
});
