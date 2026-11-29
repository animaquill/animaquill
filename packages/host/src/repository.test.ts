import { describe, expect, test } from "vitest";
import { CloudSignedOut, gitHubUrlOf, hereOfRepository, RepositoryRefused } from "./index.ts";
import { browserRepository, statusOf } from "./repository.ts";

/** Saving projects to repositories through a platform's API, as a browser does it. */

interface Sent {
  readonly url: string;
  readonly method: string;
  readonly headers: Record<string, string>;
  readonly body: unknown;
}

const platform = (answer: (sent: Sent) => Response) => {
  const sent: Sent[] = [];
  const access = browserRepository({
    api: (path) => `https://platform.example/api${path}`,
    changeHeaders: { "x-animaquill": "1" },
    fetch: async (input, init) => {
      const request = {
        url: String(input),
        method: init?.method ?? "GET",
        headers: { ...(init?.headers as Record<string, string> | undefined) },
        body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
      };
      sent.push(request);
      return answer(request);
    },
  });
  return { access, sent };
};

const STATUS = {
  repository: {
    place: "github",
    id: 7,
    owner: "octo",
    name: "film",
    fullName: "octo/film",
    private: true,
    branch: "main",
    url: "https://github.com/octo/film",
    createdHere: true,
    linkedAt: 1,
  },
  state: "paused",
  reason: "diverged",
  archiving: false,
  lastArchive: {
    sha: "a".repeat(40),
    seq: 3,
    at: 2,
    kind: "auto",
    changed: 1,
    removed: 0,
    url: "u",
  },
  diverged: {
    sha: "b".repeat(40),
    files: ["code/gone.js", "timelines/main/timeline.json"],
    deleted: ["code/gone.js"],
  },
  head: 4,
  archivedSeq: 3,
  somethingNew: true,
};

describe("repositories through the platform", () => {
  test("asks the platform's API, and sends what changes something with its headers", async () => {
    const { access, sent } = platform(() => Response.json(STATUS));
    await access.status("p/1");
    await access.link("p1", { create: { name: "film" } });
    await access.archiveNow("p1", { replace: "b".repeat(40) });
    await access.archiveNow("p1");
    await access.recheck("p1");
    expect(sent.map(({ method, url }) => `${method} ${url}`)).toEqual([
      "GET https://platform.example/api/projects/p%2F1/repository",
      "POST https://platform.example/api/projects/p1/repository",
      "POST https://platform.example/api/projects/p1/archive",
      "POST https://platform.example/api/projects/p1/archive",
      "POST https://platform.example/api/projects/p1/repository/check",
    ]);
    expect(sent[4]!.headers).toMatchObject({ "x-animaquill": "1" });
    expect(sent[0]!.headers).toEqual({});
    expect(sent[1]).toMatchObject({
      headers: { "x-animaquill": "1", "content-type": "application/json" },
      body: { create: { name: "film" } },
    });
    expect(sent[2]!.body).toEqual({ replace: "b".repeat(40) });
    expect(sent[3]!.body).toEqual({});
  });

  test("reads a status field by field, leaving out what it does not know", async () => {
    const { access } = platform(() => Response.json(STATUS));
    const { somethingNew: _, ...known } = STATUS;
    expect(await access.status("p1")).toEqual(known);
    expect(statusOf({ state: "none", head: 2, archivedSeq: 0, archiving: false })).toEqual({
      state: "none",
      archiving: false,
      head: 2,
      archivedSeq: 0,
    });
    expect(statusOf({ state: "weird", repository: { id: "x" } })).toMatchObject({ state: "none" });
    // An older platform does not say which files went; a file it says went is one of them.
    expect(
      statusOf({ state: "paused", diverged: { sha: "c", files: ["a"], deleted: ["a", "b", 3] } })
        .diverged,
    ).toEqual({ sha: "c", files: ["a"], deleted: ["a"] });
    expect(statusOf({ state: "paused", diverged: { sha: "c", files: ["a"] } }).diverged).toEqual({
      sha: "c",
      files: ["a"],
      deleted: [],
    });
    expect(() => statusOf("nonsense")).toThrow();
  });

  test("reads where the repository is: on GitHub from a platform that does not say, with a page only there", () => {
    const { place: _, ...older } = STATUS.repository;
    const before = statusOf({ ...STATUS, repository: older });
    expect(before.repository).toMatchObject({ place: "github", url: older.url });
    expect(gitHubUrlOf(before.repository)).toBe(older.url);
    const { url: __, ...here } = STATUS.repository;
    const local = statusOf({ ...STATUS, repository: { ...here, place: "local" } });
    expect(local.repository).toMatchObject({ place: "local", id: 7 });
    expect(local.repository).not.toHaveProperty("url");
    expect(gitHubUrlOf(local.repository)).toBeUndefined();
    // A page said for one here is not taken for one on GitHub.
    const said = statusOf({ ...STATUS, repository: { ...STATUS.repository, place: "local" } });
    expect(gitHubUrlOf(said.repository)).toBeUndefined();
  });

  test("reads whether a repository that is gone was deleted, or is out of what the App may reach", () => {
    const paused = { state: "paused", reason: "gone", head: 1, archivedSeq: 1, archiving: false };
    expect(statusOf({ ...paused, gone: "deleted" }).gone).toBe("deleted");
    // And that it cannot be used, so the project cannot be edited, since when and until when.
    const unusable = { reason: "gone", since: 10, deleteAt: 20 };
    expect(statusOf({ ...paused, unusable }).unusable).toEqual(unusable);
    expect(statusOf({ ...paused, unusable: { reason: "gone", since: 10 } }).unusable).toEqual({
      reason: "gone",
      since: 10,
    });
    expect(statusOf({ ...paused, unusable: { reason: "gone" } })).not.toHaveProperty("unusable");
    // How it is gone, where the platform can tell: only in the words the editor knows.
    expect(statusOf({ ...paused, unusable: { ...unusable, gone: "deleted" } }).unusable).toEqual({
      ...unusable,
      gone: "deleted",
    });
    expect(statusOf({ ...paused, unusable: { ...unusable, gone: "moved" } }).unusable).toEqual(
      unusable,
    );
    expect(statusOf({ ...paused, gone: "unauthorized" }).gone).toBe("unauthorized");
    // A platform that cannot tell says nothing, and neither does one from before it could.
    expect(statusOf(paused)).not.toHaveProperty("gone");
    // What a newer platform says is not one of the two: the editor says what fits both.
    expect(statusOf({ ...paused, gone: "moved" })).not.toHaveProperty("gone");
    expect(statusOf({ ...paused, gone: true })).not.toHaveProperty("gone");
  });

  test("lists repositories to choose from", async () => {
    const { access, sent } = platform(() =>
      Response.json({
        repositories: [
          {
            id: 1,
            owner: "octo",
            name: "a",
            private: true,
            pushable: true,
            empty: true,
            linked: false,
          },
          { id: "not a number" },
        ],
        page: 2,
        more: true,
        manageUrl: "https://github.com/settings/installations/9",
      }),
    );
    expect(await access.list(2)).toEqual({
      repositories: [
        {
          id: 1,
          owner: "octo",
          name: "a",
          fullName: "octo/a",
          private: true,
          pushable: true,
          empty: true,
          archived: false,
          linked: false,
        },
      ],
      page: 2,
      more: true,
      manageUrl: "https://github.com/settings/installations/9",
    });
    expect(sent[0]!.url).toBe("https://platform.example/api/github/repositories?page=2");
  });

  test("says which project of the person a repository is saved for already", async () => {
    const { access } = platform(() =>
      Response.json({
        repositories: [
          {
            id: 1,
            owner: "octo",
            name: "a",
            linked: true,
            linkedProject: { id: "p9", name: "片头动画" },
          },
          // Somebody else's project: the platform does not say which.
          { id: 2, owner: "octo", name: "b", linked: true },
          { id: 3, owner: "octo", name: "c", linked: true, linkedProject: { name: "no id" } },
        ],
      }),
    );
    const { repositories } = await access.list();
    expect(repositories.map((each) => each.linkedProject)).toEqual([
      { id: "p9", name: "片头动画" },
      undefined,
      undefined,
    ]);
  });

  test("asks whether a repository could take a project, before anything is made", async () => {
    const answers: Response[] = [
      Response.json({ ok: true }),
      Response.json({ ok: false, reason: "nameTaken" }),
      Response.json({ ok: false, reason: "hasProject", files: ["animaquill.json", 3] }),
      Response.json({
        ok: false,
        reason: "linkedElsewhere",
        project: { id: "p9", name: "片头动画" },
      }),
      Response.json({ ok: false, reason: "somethingNew" }),
    ];
    const { access, sent } = platform(() => answers.shift() as Response);
    expect(await access.check({ create: { name: "atom" } })).toEqual({ ok: true });
    expect(await access.check({ create: { name: "atom" } })).toEqual({
      ok: false,
      reason: "nameTaken",
    });
    expect(await access.check({ existing: { id: 7 }, confirmPublic: true })).toEqual({
      ok: false,
      reason: "hasProject",
      files: ["animaquill.json"],
    });
    expect(await access.check({ existing: { id: 8 } })).toEqual({
      ok: false,
      reason: "linkedElsewhere",
      project: { id: "p9", name: "片头动画" },
    });
    // A reason of a newer platform is still a no.
    expect(await access.check({ existing: { id: 9 } })).toEqual({
      ok: false,
      reason: "somethingNew",
    });
    expect(sent[0]).toMatchObject({
      method: "POST",
      url: "https://platform.example/api/github/repositories/check",
      headers: { "x-animaquill": "1", "content-type": "application/json" },
      body: { create: { name: "atom" } },
    });
    expect(sent[2]!.body).toEqual({ existing: { id: 7 }, confirmPublic: true });
  });

  test("rejects a check where the platform could not look, as the other calls do", async () => {
    const answers: Response[] = [
      Response.json({ error: "signedOut" }, { status: 401 }),
      Response.json({ error: "busy" }, { status: 429, headers: { "retry-after": "7" } }),
      Response.json({ error: "unavailable" }, { status: 503 }),
      // A platform from before has no such route.
      Response.json({ message: "Route not found", error: "Not Found" }, { status: 404 }),
      // An answer that is no check at all says nothing either way.
      Response.json({ ok: "yes" }),
      Response.json({ ok: false }),
    ];
    const { access } = platform(() => answers.shift() as Response);
    const choice = { create: { name: "atom" } };
    await expect(access.check(choice)).rejects.toBeInstanceOf(CloudSignedOut);
    await expect(access.check(choice)).rejects.toMatchObject({ code: "busy", retryAfter: 7 });
    await expect(access.check(choice)).rejects.toMatchObject({ code: "unavailable" });
    await expect(access.check(choice)).rejects.toMatchObject({ code: "unavailable" });
    await expect(access.check(choice)).rejects.toMatchObject({ code: "unavailable" });
    await expect(access.check(choice)).rejects.toMatchObject({ code: "unavailable" });
  });

  test("links another repository in place of the one a project has, where people say so", async () => {
    const { access, sent } = platform(() => Response.json(STATUS));
    await access.link("p1", { create: { name: "film-2" }, switch: true });
    await access.link("p1", { existing: { id: 4 }, confirmPublic: true, switch: true });
    expect(sent.map(({ body }) => body)).toEqual([
      { create: { name: "film-2" }, switch: true },
      { existing: { id: 4 }, confirmPublic: true, switch: true },
    ]);
  });

  test("says what the platform refuses, with what goes with it", async () => {
    const answers: Response[] = [
      Response.json({ error: "signedOut" }, { status: 401 }),
      Response.json({ error: "hasProject", files: ["animaquill.json"] }, { status: 409 }),
      Response.json(
        { error: "diverged", diverged: { sha: "c".repeat(40), files: ["code/a.js"] } },
        { status: 409 },
      ),
      Response.json({ error: "busy" }, { status: 429, headers: { "retry-after": "42" } }),
      new Response("Bad Gateway", { status: 502 }),
      Response.json(
        { error: "linkedElsewhere", project: { id: "p9", name: "片头动画" } },
        { status: 409 },
      ),
    ];
    const { access } = platform(() => answers.shift() as Response);
    await expect(access.status("p1")).rejects.toBeInstanceOf(CloudSignedOut);
    await expect(access.link("p1", { existing: { id: 1 } })).rejects.toMatchObject({
      code: "hasProject",
      files: ["animaquill.json"],
      project: undefined,
    });
    await expect(access.archiveNow("p1")).rejects.toMatchObject({
      code: "diverged",
      diverged: { sha: "c".repeat(40), files: ["code/a.js"], deleted: [] },
    });
    await expect(access.archiveNow("p1")).rejects.toMatchObject({ code: "busy", retryAfter: 42 });
    const down = await access.status("p1").catch((error: unknown) => error);
    expect(down).toBeInstanceOf(RepositoryRefused);
    expect(down).toMatchObject({ code: "unavailable" });
    // Whose repository it is already, where that is a project of the person's own.
    await expect(access.link("p1", { existing: { id: 1 } })).rejects.toMatchObject({
      code: "linkedElsewhere",
      project: { id: "p9", name: "片头动画" },
    });
  });
  test("a network that fails, or an answer the platform did not mean, is one of the agreed refusals", async () => {
    const offline = browserRepository({
      api: (path) => path,
      fetch: async () => {
        throw new TypeError("Failed to fetch");
      },
    });
    const failed = await offline.status("p1").catch((error: unknown) => error);
    expect(failed).toBeInstanceOf(RepositoryRefused);
    expect(failed).toMatchObject({ code: "unavailable" });
    const answers: Response[] = [
      Response.json({ error: "Bad Request", message: "the body is not JSON" }, { status: 400 }),
      Response.json({ error: "internal" }, { status: 500 }),
      Response.json({ error: "Payload Too Large" }, { status: 413 }),
      new Response("<html>gateway</html>", { status: 404 }),
    ];
    const { access } = platform(() => answers.shift() as Response);
    await expect(access.link("p1", { create: { name: "x" } })).rejects.toMatchObject({
      code: "invalid",
    });
    await expect(access.status("p1")).rejects.toMatchObject({ code: "unavailable" });
    await expect(access.link("p1", { create: { name: "x" } })).rejects.toMatchObject({
      code: "invalid",
    });
    await expect(access.status("p1")).rejects.toMatchObject({ code: "unavailable" });
  });

  test("a platform that does not answer for a while is not there, and the request stops", async () => {
    const signals: (AbortSignal | undefined)[] = [];
    const hanging = browserRepository({
      api: (path) => path,
      fetch: (_input, init) => {
        signals.push(init?.signal ?? undefined);
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          );
        });
      },
      timeoutMs: 20,
      changeTimeoutMs: 40,
    });
    await expect(hanging.status("p1")).rejects.toMatchObject({ code: "unavailable" });
    await expect(hanging.list()).rejects.toMatchObject({ code: "unavailable" });
    await expect(hanging.check({ create: { name: "x" } })).rejects.toMatchObject({
      code: "unavailable",
    });
    // Making a repository takes the platform longer: it gets longer, and is given up on too.
    const before = Date.now();
    await expect(hanging.link("p1", { create: { name: "x" } })).rejects.toMatchObject({
      code: "unavailable",
    });
    expect(Date.now() - before).toBeGreaterThanOrEqual(35);
    await expect(hanging.archiveNow("p1")).rejects.toMatchObject({ code: "unavailable" });
    expect(signals).toHaveLength(5);
    expect(signals.every((signal) => signal?.aborted)).toBe(true);
  });

  test("merges of changes on GitHub: the status says them, and what people choose goes to the platform", async () => {
    const merging = {
      ...STATUS,
      reason: "unmerged",
      diverged: {
        ...STATUS.diverged,
        base: "c".repeat(40),
        pointers: ["assets/x.bin", "not/listed"],
      },
      merge: { at: 5, sha: "d".repeat(40), files: 2, url: "m" },
      conflicts: 3,
      blocked: [{ path: "a.json", reason: "invalid", detail: "第 12 行" }, { nothing: true }],
      prefer: "github",
    };
    const conflict = {
      id: "k1",
      file: "code/a.js",
      path: ["files", "code/a.js"],
      label: "code/a.js 第 1 行",
      kind: "lines",
      lines: { from: 0, to: 1 },
      ours: "a\n",
      theirs: "b\n",
      lost: "batch",
      state: "open",
      at: 9,
    };
    const { access, sent } = platform(({ url }) =>
      url.endsWith("/conflicts")
        ? Response.json({ conflicts: [conflict, { id: "broken" }] })
        : url.endsWith("/conflicts/resolve")
          ? Response.json({ resolved: 1, status: merging })
          : Response.json(merging),
    );
    const status = await access.status("p1");
    expect(status).toMatchObject({
      reason: "unmerged",
      diverged: { base: "c".repeat(40) },
      merge: { at: 5, files: 2 },
      conflicts: 3,
      blocked: [{ path: "a.json", reason: "invalid", detail: "第 12 行" }],
      prefer: "github",
    });
    // Only what is among the files.
    expect(status.diverged?.pointers).toBeUndefined();
    expect(await access.conflicts?.("p1")).toEqual([conflict]);
    expect(await access.resolve?.("p1", { ids: ["k1"], keep: "theirs", seq: 4 })).toMatchObject({
      conflicts: 3,
    });
    await access.archiveNow("p1", { replace: "b".repeat(40), drop: ["code/gone.js"] });
    await access.useEditor?.("p1", "a.json");
    await access.mergeNow?.("p1", "b".repeat(40));
    await access.prefer?.("p1", "editor");
    expect(sent.slice(1).map(({ method, url, body }) => [method, url.slice(28), body])).toEqual([
      ["GET", "/projects/p1/conflicts", undefined],
      ["POST", "/projects/p1/conflicts/resolve", { ids: ["k1"], keep: "theirs", seq: 4 }],
      ["POST", "/projects/p1/archive", { replace: "b".repeat(40), drop: ["code/gone.js"] }],
      ["POST", "/projects/p1/repository/blocked", { path: "a.json", use: "editor" }],
      ["POST", "/projects/p1/repository/merge-now", { sha: "b".repeat(40) }],
      ["POST", "/projects/p1/repository/prefer", { prefer: "editor" }],
    ]);
  });

  test("batches the platform wrote: what each is, and taking one back as a whole", async () => {
    const { access, sent } = platform(({ url, method }) => {
      if (method === "GET")
        return Response.json({
          batch: {
            id: "m1",
            kind: "repo",
            label: "GitHub 上的改动 abc1234",
            files: 2,
            at: 5,
            undone: false,
            next: { batch: "m1", direction: "undo" },
            extra: true,
          },
        });
      if (url.endsWith("/m2/undo"))
        return Response.json({ error: "notUndoable", why: "drop" }, { status: 409 });
      return Response.json({
        batch: "u1",
        seq: 9,
        direction: "undo",
        back: [["files", "code/a.js"], "not a path", []],
        kept: [["scenes", "intro"]],
        backCount: 3,
        keptCount: 1,
        obstacle: "changed",
        next: { batch: "u1", direction: "redo" },
      });
    });
    expect(await access.batch?.("p1", "m1")).toEqual({
      id: "m1",
      kind: "repo",
      label: "GitHub 上的改动 abc1234",
      files: 2,
      at: 5,
      undone: false,
      next: { batch: "m1", direction: "undo" },
    });
    expect(await access.undoBatch?.("p1", "m1")).toEqual({
      batch: "u1",
      seq: 9,
      direction: "undo",
      back: [["files", "code/a.js"]],
      kept: [["scenes", "intro"]],
      backCount: 3,
      keptCount: 1,
      obstacle: "changed",
      next: { batch: "u1", direction: "redo" },
    });
    const refused = await access.undoBatch?.("p1", "m2").catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(RepositoryRefused);
    expect(refused).toMatchObject({ code: "notUndoable", why: "drop" });
    expect(sent.map(({ method, url }) => [method, url.slice(28)])).toEqual([
      ["GET", "/projects/p1/batches/m1"],
      ["POST", "/projects/p1/batches/m1/undo"],
      ["POST", "/projects/p1/batches/m2/undo"],
    ]);
  });
});

describe("moving a repository of the server's own to GitHub", () => {
  const PLAN = {
    head: "c".repeat(40),
    commits: 326,
    gitBytes: 48_000_000,
    lfs: {
      count: 37,
      bytes: 6_200_000_000,
      missing: 1,
      tooLargeHistory: [{ oid: "d".repeat(64), size: 2_300_000_000, path: "assets/old.mov" }],
      tooLargeInUse: [],
    },
    blockers: [],
    stale: false,
  };

  test("counts, starts, pauses, goes on and cancels, and reads how it goes field by field", async () => {
    const { access, sent } = platform((request) => {
      if (request.method === "POST" && request.url.endsWith("/move"))
        return Response.json(
          {
            error: "blocked",
            blockers: [{ code: "workflows", paths: [".github/workflows/ci.yml"] }, { nope: 1 }],
          },
          { status: 409 },
        );
      if (request.url.endsWith("/move/plan"))
        return Response.json({ phase: "planned", plan: PLAN, later: "what a newer one says" });
      return Response.json({
        phase: request.method === "DELETE" ? "cancelled" : "stopped",
        reason: "tooLarge",
        plan: PLAN,
        progress: {
          pushed: true,
          gitBytes: 48_000_000,
          lfs: { count: 37, bytes: 6_200_000_000, done: 12, doneBytes: 2_100_000_000 },
        },
        percent: 37,
        target: { fullName: "ada/my-trailer", url: "https://github.com/ada/my-trailer" },
        files: [{ oid: "e".repeat(64), size: 2_300_000_000, path: "assets/end.mov" }],
      });
    });
    const moves = access.move!;
    expect(await moves.plan("p1")).toEqual({ phase: "planned", plan: PLAN });
    const status = await moves.status("p1");
    expect(status).toMatchObject({
      phase: "stopped",
      reason: "tooLarge",
      percent: 37,
      target: { fullName: "ada/my-trailer" },
      files: [{ oid: "e".repeat(64), size: 2_300_000_000, path: "assets/end.mov" }],
    });
    expect(status.progress?.lfs).toEqual({
      count: 37,
      bytes: 6_200_000_000,
      done: 12,
      doneBytes: 2_100_000_000,
      missing: 0,
      bad: 0,
    });
    const refused = await moves
      .start("p1", { create: { name: "my-trailer" } }, { acknowledged: true })
      .catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(RepositoryRefused);
    expect(refused).toMatchObject({
      code: "blocked",
      blockers: [{ code: "workflows", paths: [".github/workflows/ci.yml"] }],
    });
    await moves.pause("p1");
    await moves.resume("p1");
    expect((await moves.cancel("p1")).phase).toBe("cancelled");
    expect(sent.map(({ method, url, body }) => [method, url.slice(28), body])).toEqual([
      ["POST", "/projects/p1/repository/move/plan", {}],
      ["GET", "/projects/p1/repository/move", undefined],
      [
        "POST",
        "/projects/p1/repository/move",
        { choice: { create: { name: "my-trailer" } }, acknowledged: true },
      ],
      ["POST", "/projects/p1/repository/move/pause", {}],
      ["POST", "/projects/p1/repository/move/resume", {}],
      ["DELETE", "/projects/p1/repository/move", undefined],
    ]);
    // What changes something says so, as every request that does.
    expect(sent.at(-1)?.headers).toEqual({ "x-animaquill": "1" });
  });

  test("the status says where a repository on GitHub was moved from, and a move on its way", () => {
    const read = statusOf({
      ...STATUS,
      repository: { ...STATUS.repository, movedFrom: { repo: "local:3" } },
      move: { phase: "uploading", percent: 37, reason: 5 },
    });
    expect(read.repository?.movedFrom).toEqual({ repo: "local:3" });
    expect(read.move).toEqual({ phase: "uploading", percent: 37 });
    // One of the server's own was moved from nothing.
    expect(
      statusOf({
        ...STATUS,
        repository: { ...STATUS.repository, place: "local", movedFrom: { repo: "local:3" } },
      }).repository?.movedFrom,
    ).toBeUndefined();
  });

  test("a repository on GitHub that one here was moved to is called that too, as places go", () => {
    expect(hereOfRepository({ place: "github", id: 7, movedFrom: { repo: "local:3" } })).toEqual({
      repo: "7",
      alsoRepos: ["local:3"],
    });
    expect(hereOfRepository({ id: 7, movedFrom: "local:3" })).toEqual({
      repo: "7",
      alsoRepos: ["local:3"],
    });
    expect(hereOfRepository({ place: "github", id: 7 })).toEqual({ repo: "7" });
    expect(hereOfRepository({ place: "local", id: 3, movedFrom: "local:2" })).toEqual({
      repo: "local:3",
    });
  });
});
