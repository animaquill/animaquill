import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { STORAGE } from "@animaquill/core";
import { eq } from "drizzle-orm";
import { Archiver } from "../archive/archiver.ts";
import { ProjectExporter } from "../archive/exporter.ts";
import { LocalGitRepoHost } from "../archive/local/host.ts";
import { lfsPathOf } from "../archive/local/lfs.ts";
import { linkLocal } from "../archive/local/links.ts";
import { RepoHosts } from "../archive/repo-host.ts";
import { createDatabase } from "../database.ts";
import {
  installations,
  lfsObjects,
  projectRepos,
  repoMoveObjects,
  repoMoves,
  users,
} from "../schema.ts";
import { clock, edit, Editor, newProject, quiet, write, type World } from "./archive-support.ts";

/**
 * The real worker (`node src/worker-main.ts`) moving a project's repository of its own to GitHub
 * (archive/move/), and killed (`kill -9`) while it puts the large files: started again, it goes on
 * from there and switches the project over once; then Git itself reads everything GitHub (the fake
 * one, fake-github-server.ts, as a server) has of it whole (`git index-pack`, `git fsck --strict`),
 * every commit as it is here, and every large file is there. For scripts/oss-move-run of the
 * platform's repository, in a container with a PostgreSQL:
 *   DATABASE_HOST=… DATABASE_PASSWORD=… node src/test/move-smoke.ts
 * Ends with 0 where all went.
 */

const fail = (what: string): never => {
  throw new Error(what);
};
const step = (what: string) => console.log(`== ${what}`);
const until = async (what: string, check: () => Promise<boolean>, ms = 120_000) => {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) fail(`${what}: not in time`);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
};
const git = (cwd: string, ...args: string[]) => {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (result.status !== 0) fail(`git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout;
};

const dir = mkdtempSync(join(tmpdir(), "aq-move-smoke-"));
const dataDir = join(dir, "data");
mkdirSync(dataDir);
const env = {
  DATABASE_HOST: process.env["DATABASE_HOST"] ?? "127.0.0.1",
  DATABASE_PORT: process.env["DATABASE_PORT"] ?? "5432",
  DATABASE_NAME: process.env["DATABASE_NAME"] ?? "test",
  DATABASE_USER: process.env["DATABASE_USER"] ?? "test",
  DATABASE_PASSWORD: process.env["DATABASE_PASSWORD"] ?? "test",
};
const children: ChildProcess[] = [];
const started = (command: string[], more: Record<string, string>, name: string) => {
  const child = spawn("node", command, {
    env: { ...process.env, ...more },
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.push(child);
  const lines: string[] = [];
  const keep = (chunk: Buffer) => {
    for (const line of chunk.toString("utf8").split("\n")) if (line) lines.push(line);
    if (lines.length > 400) lines.splice(0, lines.length - 400);
  };
  child.stdout?.on("data", keep);
  child.stderr?.on("data", keep);
  return { child, lines, name };
};

const GITHUB = "http://127.0.0.1:8400";
const PERSON = { id: 72000001, login: "ada" };

const main = async () => {
  step("the fake GitHub");
  started(["src/test/fake-github-server.ts"], { PORT: "8400" }, "github");
  let key = "";
  await until("the fake GitHub", async () => {
    key = await fetch(`${GITHUB}/_fake/key`)
      .then((answer) => answer.text())
      .catch(() => "");
    return key.includes("PRIVATE KEY");
  });
  const keyFile = join(dir, "app.pem");
  writeFileSync(keyFile, key, { mode: 0o600 });
  const user = `${PERSON.id}.${PERSON.login}`;
  const { installation } = (await (
    await fetch(`${GITHUB}/_fake/install?user=${user}`, { method: "POST" })
  ).json()) as { installation: number };

  step("a project saved here, with its history and large files");
  const database = createDatabase(
    {
      host: env.DATABASE_HOST,
      port: Number(env.DATABASE_PORT),
      name: env.DATABASE_NAME,
      user: env.DATABASE_USER,
      password: env.DATABASE_PASSWORD,
    },
    quiet,
    "move-smoke",
  );
  await database.migrate();
  const db = database.db;
  const [person] = await db
    .insert(users)
    .values({ githubId: PERSON.id, login: PERSON.login })
    .returning({ id: users.id });
  await db.insert(installations).values({
    id: installation,
    accountId: PERSON.id,
    accountLogin: PERSON.login,
    accountType: "User",
    repositorySelection: "selected",
  });
  const local = new LocalGitRepoHost({ dataDir, log: quiet });
  await local.prepare();
  const w = { db, userId: person!.id, time: clock(new Date()) } as unknown as World;
  const project = await newProject(w, new Editor("搬家"));
  const repoId = await db.transaction((tx) =>
    linkLocal(tx, { projectId: project.id, userId: w.userId, at: new Date() }),
  );
  const exporter = new ProjectExporter({ heapMb: 256 });
  const archiver = new Archiver({
    db,
    hosts: new RepoHosts({ local }),
    exporter,
    log: quiet,
    merging: async () => false,
    enqueueMerge: async () => {},
  });
  const archive = async (kind: "first" | "auto") => {
    const outcome = await archiver.run(project.id, kind);
    if (outcome.kind !== "archived") fail(`not archived: ${JSON.stringify(outcome)}`);
  };
  await archive("first");
  const [link] = await db.select().from(projectRepos).where(eq(projectRepos.projectId, project.id));
  const gitdir = local.pathOf({ dir: link!.localDir! });
  const files = [0, 1, 2, 3, 4].map(() =>
    randomBytes(1024 * 1024 + Math.floor(Math.random() * 1000)),
  );
  for (const [index, data] of files.entries()) {
    const oid = createHash("sha256").update(data).digest("hex");
    const target = lfsPathOf(gitdir, oid);
    mkdirSync(join(target, ".."), { recursive: true });
    writeFileSync(target, data);
    await db.insert(lfsObjects).values({ provider: "local", repoId, oid, size: data.length });
    const hash = `sha256-${createHash("sha256").update(data).digest("base64url")}=`;
    await edit(w, project, {
      type: "asset.add",
      params: {
        id: `a${index}`,
        asset: { kind: "video", path: `media/${index}.mp4`, hash, size: data.length },
      },
    });
    await edit(
      w,
      project,
      {
        type: "asset.setStorage",
        params: { asset: `a${index}`, storage: "lfs", hash, repo: `local:${repoId}` },
      },
      STORAGE,
    );
  }
  for (let n = 0; n < 30; n += 1) {
    await edit(w, project, write(`code/n${n % 4}.js`, `export const n = ${n};\n`));
    await archive("auto");
  }
  const head = git(gitdir, "rev-parse", "main").trim();
  console.log(
    `   ${git(gitdir, "rev-list", "--count", "main").trim()} commits, ${files.length} large files`,
  );

  step("the move into a new repository on GitHub, the large files slow");
  const made = (await (
    await fetch(`${GITHUB}/_fake/repo?user=${user}&name=moved`, { method: "POST" })
  ).json()) as { id: number };
  await db.insert(repoMoves).values({
    projectId: project.id,
    fromRepoId: repoId,
    fromDir: link!.localDir!,
    installationId: installation,
    repoId: made.id,
    ownerId: PERSON.id,
    ownerLogin: PERSON.login,
    name: "moved",
    branch: "main",
    private: true,
    createdHere: true,
    byUser: w.userId,
    phase: "pushing",
  });
  await fetch(`${GITHUB}/_fake/faults?lfsDelayMs=1500`, { method: "POST" });
  const workerEnv = {
    ...env,
    AQ_DATA_DIR: dataDir,
    AQ_LOCAL_REPOS: "on",
    LFS_STAGING_DIR: join(dir, "staging"),
    GITHUB_APP_ID: "1000001",
    GITHUB_APP_SLUG: "animaquill",
    GITHUB_CLIENT_ID: "Iv1.a1b2c3d4e5f60718",
    GITHUB_APP_PRIVATE_KEY_FILE: keyFile,
    GITHUB_URL: GITHUB,
    GITHUB_API_URL: `${GITHUB}/api`,
  };
  mkdirSync(workerEnv.LFS_STAGING_DIR);
  const first = started(["src/worker-main.ts"], workerEnv, "worker");
  const done = async () =>
    (
      await db
        .select({ oid: repoMoveObjects.oid })
        .from(repoMoveObjects)
        .where(eq(repoMoveObjects.state, "done"))
    ).length;
  await until("a large file put on GitHub", async () => (await done()) >= 1, 120_000);
  const before = await done();
  first.child.kill("SIGKILL");
  await new Promise((resolve) => first.child.once("exit", resolve));
  const [halfway] = await db.select().from(repoMoves).where(eq(repoMoves.projectId, project.id));
  const [still] = await db
    .select()
    .from(projectRepos)
    .where(eq(projectRepos.projectId, project.id));
  console.log(`   killed with ${before} of ${files.length} large files there, ${halfway!.phase}`);
  if (halfway!.phase === "done" || still!.provider !== "local")
    fail("it was done before it was killed");

  step("the worker started again goes on, and switches once");
  const second = started(["src/worker-main.ts"], workerEnv, "worker again");
  await until(
    "the move done",
    async () =>
      (await db.select().from(repoMoves).where(eq(repoMoves.projectId, project.id)))[0]?.phase ===
      "done",
    180_000,
  );
  const [after] = await db
    .select()
    .from(projectRepos)
    .where(eq(projectRepos.projectId, project.id));
  if (after!.provider !== "github" || after!.repoId !== made.id) fail("not switched");
  if (after!.headSha !== head) fail("not on the same commit");
  if (after!.movedFrom?.repoId !== repoId) fail("not said where it came from");
  second.child.kill("SIGTERM");

  step("Git reads what GitHub has whole");
  const pack = await fetch(`${GITHUB}/_fake/pack?repo=${made.id}`);
  if (pack.headers.get("x-fake-tip") !== head) fail("GitHub's branch is not on the head");
  const copy = join(dir, "copy.git");
  git(dir, "init", "-q", "--bare", copy);
  const indexed = spawnSync("git", ["index-pack", "--strict", "--stdin"], {
    cwd: copy,
    input: Buffer.from(await pack.arrayBuffer()),
    encoding: "utf8",
  });
  if (indexed.status !== 0) fail(`index-pack: ${indexed.stderr}`);
  git(copy, "update-ref", "refs/heads/main", head);
  git(copy, "fsck", "--strict", "--no-dangling");
  if (git(copy, "rev-list", "main") !== git(gitdir, "rev-list", "main")) fail("another history");
  const lfs = (await (await fetch(`${GITHUB}/_fake/lfs?repo=${made.id}`)).json()) as Record<
    string,
    { size: number; same: boolean }
  >;
  for (const data of files) {
    const oid = createHash("sha256").update(data).digest("hex");
    if (!lfs[oid]?.same || lfs[oid].size !== data.length) fail(`GitHub lacks ${oid}`);
  }
  const calls = (await (await fetch(`${GITHUB}/_fake/calls`)).json()) as string[];
  const verified = calls.filter((call) => call === "POST lfs/verify").length;
  if (verified !== files.length) fail(`${verified} large files put for ${files.length}`);
  console.log(
    `   ${git(copy, "rev-list", "--count", "main").trim()} commits, ${files.length} large files, each put once`,
  );
  await database.close();
};

main().then(
  () => {
    for (const child of children) child.kill("SIGKILL");
    console.log("move smoke: all went");
    process.exit(0);
  },
  (error: unknown) => {
    console.error(error);
    for (const child of children) {
      child.kill("SIGKILL");
    }
    process.exit(1);
  },
);
