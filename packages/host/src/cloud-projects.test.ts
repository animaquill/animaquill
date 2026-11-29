import { describe, expect, test } from "vitest";
import { NoAnswer } from "./answers.ts";
import { browserCloudProjects, platformSpaceOf, projectSummaryOf } from "./cloud-projects.ts";
import { CloudSignedOut } from "./index.ts";

/** The projects of a platform over its HTTP API, as a browser reaches it. */

interface Sent {
  readonly url: string;
  readonly method: string;
  readonly headers: Record<string, string>;
}

const platform = (
  answer: (sent: Sent, signal: AbortSignal | undefined) => Response | Promise<Response>,
  timeoutMs?: number,
) => {
  const sent: Sent[] = [];
  const projects = browserCloudProjects({
    api: (path) => `https://platform.example/api${path}`,
    changeHeaders: { "x-animaquill": "1" },
    fetch: async (input, init) => {
      const request = {
        url: String(input),
        method: init?.method ?? "GET",
        headers: { ...(init?.headers as Record<string, string> | undefined) },
      };
      sent.push(request);
      return answer(request, init?.signal ?? undefined);
    },
    ...(timeoutMs !== undefined && { timeoutMs }),
  });
  return { projects, sent };
};

/** An answer that never comes, as on a line that hangs: only giving up ends it. */
const hanging = (_sent: Sent, signal: AbortSignal | undefined) =>
  new Promise<Response>((_resolve, reject) => {
    signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
  });

const FULL = {
  id: "p1",
  name: "原子是什么",
  description: "一个讲原子的短片",
  createdAt: 100,
  updatedAt: 200,
  openedAt: 190,
  releaseAt: 190 + 7 * 86_400_000,
  copy: "live",
  size: { documents: 4096, assets: { count: 3, bytes: 900, elsewhere: 1 } },
  repository: {
    id: 7,
    owner: "ada",
    name: "atom",
    fullName: "ada/atom",
    private: true,
    url: "https://github.com/ada/atom",
    state: "paused",
    reason: "gone",
    checkedAt: 150,
    unusable: { reason: "gone", since: 150, deleteAt: 150 + 7 * 86_400_000 },
  },
  archive: { at: 180, seq: 9, behind: true },
  attention: "unusable",
};

describe("the list of projects of the platform", () => {
  test("reads every field the platform says about a project", () => {
    expect(projectSummaryOf({ ...FULL, somethingNew: true })).toEqual(FULL);
  });

  test("reads a repository moved here from one of the server's own, and one on its way", () => {
    const moved = { ...FULL.repository, movedFrom: "local:3" };
    expect(projectSummaryOf({ ...FULL, repository: moved })?.repository?.movedFrom).toBe("local:3");
    const going = { ...FULL.repository, place: "local", moving: true, movedFrom: "local:2" };
    expect(projectSummaryOf({ ...FULL, repository: going })?.repository).toMatchObject({
      place: "local",
      moving: true,
    });
    // Moved from nowhere: one of the server's own is no name of another.
    expect(projectSummaryOf({ ...FULL, repository: going })?.repository).not.toHaveProperty(
      "movedFrom",
    );
  });

  test("reads when the copy is let go of, and when it was", () => {
    expect(
      projectSummaryOf({ id: "p1", name: "a", updatedAt: 5, releaseAt: 99, openedAt: 7 }),
    ).toEqual({
      id: "p1",
      name: "a",
      updatedAt: 5,
      releaseAt: 99,
      openedAt: 7,
    });
    expect(
      projectSummaryOf({ id: "p1", name: "a", updatedAt: 5, copy: "released", releasedAt: 42 }),
    ).toEqual({ id: "p1", name: "a", updatedAt: 5, copy: "released", releasedAt: 42 });
  });

  test("takes a platform that says only what it always said", () => {
    expect(projectSummaryOf({ id: "p1", name: "原子", updatedAt: 5 })).toEqual({
      id: "p1",
      name: "原子",
      updatedAt: 5,
    });
  });

  test("leaves out what is not what it should be, and keeps the rest", () => {
    expect(
      projectSummaryOf({
        id: "p1",
        name: "原子",
        updatedAt: 5,
        createdAt: "yesterday",
        description: 3,
        openedAt: "today",
        releaseAt: "soon",
        releasedAt: null,
        copy: 3,
        size: { documents: "big" },
        repository: { id: "7", owner: "ada", name: "atom" },
        archive: "soon",
        attention: null,
      }),
    ).toEqual({ id: "p1", name: "原子", updatedAt: 5 });
    // That a repository cannot be used says why, since when, and until when, or nothing.
    for (const unusable of [{ reason: "gone" }, { since: 1, deleteAt: 2 }, "gone"])
      expect(
        projectSummaryOf({
          ...FULL,
          repository: { ...FULL.repository, unusable },
        })?.repository,
      ).not.toHaveProperty("unusable");
    // Without when it goes, as from a platform that takes none away.
    expect(
      projectSummaryOf({
        ...FULL,
        repository: { ...FULL.repository, unusable: { reason: "gone", since: 1, deleteAt: "x" } },
      })?.repository?.unusable,
    ).toEqual({ reason: "gone", since: 1 });
    // A repository says at least which one it is; the rest has something to fall back on.
    expect(
      projectSummaryOf({
        id: "p1",
        name: "原子",
        updatedAt: 5,
        repository: { id: 7, owner: "ada", name: "atom" },
        archive: {},
        size: { documents: 10, assets: { count: 1 } },
      }),
    ).toEqual({
      id: "p1",
      name: "原子",
      updatedAt: 5,
      repository: {
        id: 7,
        owner: "ada",
        name: "atom",
        fullName: "ada/atom",
        private: false,
        url: "",
        state: "ready",
      },
      archive: { seq: 0, behind: false },
      size: { documents: 10 },
    });
    // Words of a newer platform come through as they are: the editor decides what it knows.
    expect(
      projectSummaryOf({ id: "p", name: "n", updatedAt: 1, copy: "frozen", attention: "new" }),
    ).toMatchObject({ copy: "frozen", attention: "new" });
  });

  test("is no project without an id that names a project of a platform", () => {
    expect(projectSummaryOf({ name: "原子", updatedAt: 5 })).toBeUndefined();
    expect(projectSummaryOf({ id: "", name: "原子", updatedAt: 5 })).toBeUndefined();
    expect(projectSummaryOf({ id: 5, name: "原子", updatedAt: 5 })).toBeUndefined();
    // Nothing the sync protocol takes, so nothing that could be opened, or be a project here.
    expect(projectSummaryOf({ id: "../x y", name: "原子", updatedAt: 5 })).toBeUndefined();
    expect(projectSummaryOf({ id: "p".repeat(65), name: "原子", updatedAt: 5 })).toBeUndefined();
    expect(projectSummaryOf("p1")).toBeUndefined();
    expect(projectSummaryOf(null)).toBeUndefined();
  });

  test("keeps a project whose name or time it cannot read: the platform has it all the same", () => {
    // Whether the platform still has a project is read from the list: one that fell out of it
    // for a field would look like one that is gone.
    expect(projectSummaryOf({ id: "p1", updatedAt: 5 })).toEqual({
      id: "p1",
      name: "",
      updatedAt: 5,
    });
    expect(projectSummaryOf({ id: "p1", name: "原子", updatedAt: "2026-11-11T00:00:00Z" })).toEqual(
      { id: "p1", name: "原子", updatedAt: 0 },
    );
  });

  test("asks the platform's API, and keeps what are projects, each once", async () => {
    const { projects, sent } = platform(() =>
      Response.json({
        projects: [
          FULL,
          { id: 5 },
          { id: "p2", name: "片头", updatedAt: 9 },
          { id: "p1", name: "同一个项目又来一次", updatedAt: 300 },
          { id: "not an id", name: "不是项目", updatedAt: 1 },
        ],
      }),
    );
    expect(await projects.list()).toEqual([FULL, { id: "p2", name: "片头", updatedAt: 9 }]);
    expect(sent).toEqual([
      { url: "https://platform.example/api/projects", method: "GET", headers: {} },
    ]);
    const none = platform(() => Response.json({ projects: [] }));
    expect(await none.projects.list()).toEqual([]);
  });

  test("takes an answer that is no list for no answer, never for no projects", async () => {
    // An empty list says that the platform has none of the projects this browser has copies of.
    for (const body of ['{"projects":"none"}', "{}", '{"error":"unavailable"}', "[]", "null"]) {
      const odd = platform(
        () => new Response(body, { headers: { "content-type": "application/json" } }),
      );
      await expect(odd.projects.list(), body).rejects.toThrow("not a list");
    }
    const page = platform(
      () => new Response("<html>登录</html>", { headers: { "content-type": "text/html" } }),
    );
    await expect(page.projects.list()).rejects.toThrow();
  });

  test("says that nobody is signed in, and rejects where the platform cannot say", async () => {
    const out = platform(() => Response.json({ error: "signedOut" }, { status: 401 }));
    await expect(out.projects.list()).rejects.toBeInstanceOf(CloudSignedOut);
    const down = platform(() => new Response("Bad Gateway", { status: 502 }));
    await expect(down.projects.list()).rejects.toThrow("502");
    const offline = platform(() => {
      throw new TypeError("Failed to fetch");
    });
    await expect(offline.projects.list()).rejects.toThrow("Failed to fetch");
  });

  test("gives up on a platform that does not answer, and stops asking", async () => {
    let given: AbortSignal | undefined;
    const { projects } = platform((sent, signal) => {
      given = signal;
      return hanging(sent, signal);
    }, 20);
    await expect(projects.list()).rejects.toBeInstanceOf(NoAnswer);
    expect(given?.aborted).toBe(true);
    // Also where whatever carries the request does not hear that it should stop.
    const deaf = platform(() => new Promise<Response>(() => {}), 20);
    await expect(deaf.projects.list()).rejects.toBeInstanceOf(NoAnswer);
    // An answer whose body never ends is none either.
    const slow = platform(
      () =>
        ({
          status: 200,
          ok: true,
          json: () => new Promise(() => {}),
        }) as unknown as Response,
      20,
    );
    await expect(slow.projects.list()).rejects.toBeInstanceOf(NoAnswer);
  });
});

describe("taking a project of the platform away", () => {
  test("asks with the headers of a change, and says what came of it", async () => {
    const answers = [
      new Response(null, { status: 204 }),
      Response.json({ error: "notFound" }, { status: 404 }),
      Response.json({ error: "hasRepository" }, { status: 409 }),
    ];
    const { projects, sent } = platform(() => answers.shift() as Response);
    expect(await projects.remove("p/1")).toBe("removed");
    expect(await projects.remove("p2")).toBe("missing");
    expect(await projects.remove("p3")).toBe("hasRepository");
    expect(sent[0]).toEqual({
      url: "https://platform.example/api/projects/p%2F1",
      method: "DELETE",
      headers: { "x-animaquill": "1" },
    });
  });

  test("asks for a project with a repository to go once it is archived, or as it is", async () => {
    const answers = [
      new Response(null, { status: 204 }),
      new Response(null, { status: 204 }),
      Response.json(
        {
          error: "notArchived",
          head: 9,
          archivedSeq: 7,
          state: "paused",
          reason: "protected",
          archiving: true,
          failures: 2,
        },
        { status: 409 },
      ),
      Response.json({ error: "uploading", uploads: 3 }, { status: 409 }),
      // What says too little is no answer: the project may be there, and may go any time.
      Response.json({ error: "notArchived", archivedSeq: 7 }, { status: 409 }),
    ];
    const { projects, sent } = platform(() => answers.shift() as Response);
    expect(await projects.remove("p1", { archived: 9 })).toBe("removed");
    expect(await projects.remove("p1", { discard: true, archived: 9 })).toBe("removed");
    expect(await projects.remove("p1", { archived: 9 })).toEqual({
      kind: "notArchived",
      head: 9,
      archivedSeq: 7,
      state: "paused",
      reason: "protected",
      archiving: true,
      failures: 2,
    });
    expect(await projects.remove("p1", { archived: 9 })).toEqual({ kind: "uploading", uploads: 3 });
    await expect(projects.remove("p1", { archived: 9 })).rejects.toThrow("409");
    expect(sent.map(({ url }) => url)).toEqual([
      "https://platform.example/api/projects/p1?archived=9",
      // Letting go of what is not archived says nothing about what was.
      "https://platform.example/api/projects/p1?discard=1",
      "https://platform.example/api/projects/p1?archived=9",
      "https://platform.example/api/projects/p1?archived=9",
      "https://platform.example/api/projects/p1?archived=9",
    ]);
  });

  test("takes only the platform's own word for a project that is not there", async () => {
    // A platform that takes no projects away, or a gateway, says 404 too: the project may be there.
    const answers = [
      Response.json(
        { message: "Route DELETE:/api/projects/p1 not found", error: "Not Found" },
        { status: 404 },
      ),
      new Response("<html>not found</html>", { status: 404 }),
      Response.json({ error: "busy" }, { status: 429 }),
      Response.json({ error: "unavailable" }, { status: 503 }),
      Response.json({ error: "somethingElse" }, { status: 409 }),
    ];
    const { projects } = platform(() => answers.shift() as Response);
    await expect(projects.remove("p1")).rejects.toThrow("404");
    await expect(projects.remove("p1")).rejects.toThrow("404");
    await expect(projects.remove("p1")).rejects.toThrow("429");
    await expect(projects.remove("p1")).rejects.toThrow("503");
    await expect(projects.remove("p1")).rejects.toThrow("409");
  });

  test("takes only the platform's 204 for a project that is gone, not anything that went well", async () => {
    // A gateway, or a page that asks people to sign in, says 200 to anything: the project is
    // still there, and people would be told it is not.
    const answers = [
      new Response("<html>登录</html>", { status: 200, headers: { "content-type": "text/html" } }),
      Response.json({ ok: true }),
      new Response(null, { status: 202 }),
      new Response(null, { status: 205 }),
    ];
    const { projects } = platform(() => answers.shift() as Response);
    await expect(projects.remove("p1")).rejects.toThrow("200");
    await expect(projects.remove("p1")).rejects.toThrow("200");
    await expect(projects.remove("p1")).rejects.toThrow("202");
    await expect(projects.remove("p1")).rejects.toThrow("205");
  });

  test("says that nobody is signed in, and rejects without a network", async () => {
    const out = platform(() => Response.json({ error: "signedOut" }, { status: 401 }));
    await expect(out.projects.remove("p1")).rejects.toBeInstanceOf(CloudSignedOut);
    const offline = platform(() => {
      throw new TypeError("Failed to fetch");
    });
    await expect(offline.projects.remove("p1")).rejects.toThrow("Failed to fetch");
  });

  test("gives up on a platform that does not answer: the project may still be there", async () => {
    const { projects } = platform(hanging, 20);
    await expect(projects.remove("p1")).rejects.toBeInstanceOf(NoAnswer);
  });
});

describe("renaming a project of the platform", () => {
  test("asks with the headers of a change, and goes only by what the platform says", async () => {
    const answers = [
      Response.json({ name: "宣传片", batch: "b1", seq: 3 }),
      Response.json({ name: "宣传片" }),
      Response.json({ error: "locked" }, { status: 409 }),
      Response.json({ error: "unusable" }, { status: 409 }),
      Response.json({ error: "waking", copy: "restoring" }, { status: 409 }),
      Response.json({ error: "noRepository", copy: "released" }, { status: 409 }),
      Response.json({ error: "notFound" }, { status: 404 }),
      Response.json({ error: "invalid" }, { status: 400 }),
      Response.json({ error: "quota" }, { status: 413 }),
      // As from a gateway, or a page to sign in on: no answer.
      new Response("<html>", { status: 200 }),
      Response.json({ error: "signedOut" }, { status: 401 }),
    ];
    const { projects, sent } = platform(() => answers.shift() as Response);
    expect(await projects.rename("p/1", "宣传片")).toEqual({
      kind: "renamed",
      name: "宣传片",
      batch: "b1",
    });
    expect(sent[0]).toMatchObject({
      url: "https://platform.example/api/projects/p%2F1/name",
      method: "PUT",
      headers: { "x-animaquill": "1", "content-type": "application/json" },
    });
    expect(await projects.rename("p", "宣传片")).toEqual({ kind: "renamed", name: "宣传片" });
    expect(await projects.rename("p", "x")).toEqual({ kind: "refused", why: "locked" });
    expect(await projects.rename("p", "x")).toEqual({ kind: "refused", why: "unusable" });
    expect(await projects.rename("p", "x")).toEqual({ kind: "waking" });
    expect(await projects.rename("p", "x")).toEqual({ copy: "released", refused: "noRepository" });
    expect(await projects.rename("p", "x")).toEqual({ kind: "missing" });
    expect(await projects.rename("p", "x")).toEqual({ kind: "refused", why: "invalid" });
    expect(await projects.rename("p", "x")).toEqual({ kind: "refused", why: "quota" });
    await expect(projects.rename("p", "x")).rejects.toThrow(/answered 200/);
    await expect(projects.rename("p", "x")).rejects.toBeInstanceOf(CloudSignedOut);
  });
});

describe("letting go of the working copy of a project of the platform", () => {
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });

  test("asks with the headers of a change, and takes only the platform's own words", async () => {
    const { projects, sent } = platform(() => json(200, { copy: "released" }));
    expect(await projects.release("p 1")).toEqual({ kind: "released" });
    expect(sent).toEqual([
      {
        url: "https://platform.example/api/projects/p%201/release",
        method: "POST",
        headers: { "x-animaquill": "1" },
      },
    ]);
    const answers: [number, unknown, unknown][] = [
      [
        409,
        { error: "notReleasable", why: { code: "conflicts", count: 2, extra: true } },
        { kind: "refused", why: { code: "conflicts", count: 2 } },
      ],
      [
        409,
        { error: "notReleasable", why: { code: "repository", reason: "gone" } },
        { kind: "refused", why: { code: "repository", reason: "gone" } },
      ],
      [409, { error: "notLive" }, { kind: "notLive" }],
      [403, { error: "forbidden" }, { kind: "forbidden" }],
      [404, { error: "notFound" }, { kind: "missing" }],
    ];
    for (const [status, body, expected] of answers) {
      const { projects: other } = platform(() => json(status, body));
      expect(await other.release("p1")).toEqual(expected);
    }
    // A gateway's 404, a reason without a code, a 200 of something else: no answer.
    for (const [status, body] of [
      [404, { message: "Not Found" }],
      [409, { error: "notReleasable" }],
      [409, { error: "notReleasable", why: { reason: "gone" } }],
      [200, { ok: true }],
      [502, undefined],
    ] as const) {
      const { projects: other } = platform(() => json(status, body));
      await expect(other.release("p1")).rejects.toThrow(/answered/);
    }
    const { projects: signedOut } = platform(() => json(401, { error: "signedOut" }));
    await expect(signedOut.release("p1")).rejects.toBeInstanceOf(CloudSignedOut);
  });

  test("reads what a person keeps there, field by field", () => {
    expect(
      platformSpaceOf({
        limit: 5368709120,
        used: 3,
        count: { limit: 500, used: 2 },
        projects: [
          { id: "a", name: "宣传片", bytes: 2, state: "live", releasable: true },
          { id: "b", name: "旧的", bytes: 1, state: "live", why: { code: "pending" } },
          // Says both: why counts.
          { id: "c", name: "x", bytes: 0, state: "live", releasable: true, why: { code: "busy" } },
          { id: "d", name: "已释放", bytes: 0, state: "released", place: "local" },
          { id: "e", bytes: 0, state: "live" },
          { id: "f", name: "y", bytes: 0, state: "released", place: "github" },
          "nothing",
        ],
      }),
    ).toEqual({
      limit: 5368709120,
      used: 3,
      count: { limit: 500, used: 2 },
      projects: [
        { id: "a", name: "宣传片", bytes: 2, state: "live", releasable: true },
        { id: "b", name: "旧的", bytes: 1, state: "live", why: { code: "pending" } },
        { id: "c", name: "x", bytes: 0, state: "live", why: { code: "busy" } },
        // Saved to a repository of the server's own: it comes back from there.
        { id: "d", name: "已释放", bytes: 0, state: "released", place: "local" },
        { id: "f", name: "y", bytes: 0, state: "released" },
      ],
    });
    // No limit: null, as on a server of one's own.
    expect(
      platformSpaceOf({ limit: null, used: 0, count: { limit: null, used: 0 }, projects: [] }),
    ).toEqual({ limit: null, used: 0, count: { limit: null, used: 0 }, projects: [] });
    expect(platformSpaceOf(undefined)).toBeUndefined();
    expect(platformSpaceOf({ limit: "5GB", used: 0, count: {}, projects: [] })).toBeUndefined();
  });
});
