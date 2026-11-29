import { afterEach, describe, expect, it, vi } from "vitest";
import { describeSession, describeSpace, GITHUB_PICTURES, serverAccount } from "./account.ts";

/** What the server says of who is signed in and of the cloud space, as the account menu takes it. */

describe("who is signed in", () => {
  it("is the person, with their picture at the size it shows at, from GitHub only", () => {
    expect(
      describeSession({
        status: "signedIn",
        user: { id: "u1", login: "ada", avatarUrl: `${GITHUB_PICTURES}/u/1?v=4` },
        app: { installed: true },
        repositories: "github",
      }),
    ).toEqual({
      status: "signedIn",
      id: "u1",
      name: "ada",
      picture: `${GITHUB_PICTURES}/u/1?v=4&s=64`,
      appInstalled: true,
    });
    expect(
      describeSession({
        status: "signedIn",
        user: { login: "ada", avatarUrl: "https://elsewhere.example.com/a.png" },
        id: "u2",
        repositories: "local",
      }),
    ).toEqual({
      status: "signedIn",
      id: "u2",
      name: "ada",
      appInstalled: false,
      repositories: "local",
    });
    // A server that keeps repositories of its own besides GitHub says so: some projects are there.
    expect(
      describeSession({
        status: "signedIn",
        user: { login: "ada" },
        app: { installed: true },
        repositories: "github",
        localRepositories: true,
        githubConfigured: true,
      }),
    ).toEqual({
      status: "signedIn",
      name: "ada",
      appInstalled: true,
      localRepositories: true,
      githubConfigured: true,
    });
    expect(
      describeSession({ status: "signedIn", user: { login: "ada" }, localRepositories: "yes" }),
    ).not.toHaveProperty("localRepositories");
    // Pictures from where the deployment says, and nowhere else.
    expect(
      describeSession(
        { status: "signedIn", user: { login: "ada", avatarUrl: "https://pictures.example.com/a" } },
        "https://pictures.example.com",
      ),
    ).toMatchObject({ picture: "https://pictures.example.com/a?s=64" });
  });

  it("is nobody for anything else", () => {
    for (const body of [null, {}, { status: "signedOut" }, { status: "signedIn", user: {} }])
      expect(describeSession(body)).toEqual({ status: "signedOut" });
  });
});

describe("who waits to be let in", () => {
  it("is who GitHub said, with the picture from GitHub only, and who to ask where said", () => {
    expect(
      describeSession({
        status: "signedOut",
        waiting: { login: "carol", avatarUrl: `${GITHUB_PICTURES}/u/3?v=4`, ask: "Ada" },
      }),
    ).toEqual({
      status: "signedOut",
      waiting: { name: "carol", picture: `${GITHUB_PICTURES}/u/3?v=4&s=64`, ask: "Ada" },
    });
    expect(
      describeSession({
        status: "signedOut",
        waiting: { login: "carol", avatarUrl: "https://elsewhere.example.com/c", ask: null },
      }),
    ).toEqual({ status: "signedOut", waiting: { name: "carol" } });
    for (const waiting of [null, {}, { login: "" }, { login: 3 }])
      expect(describeSession({ status: "signedOut", waiting })).toEqual({ status: "signedOut" });
  });
});

describe("a session taken away", () => {
  it("says it was as its person was taken off the list, and who to ask where said", () => {
    expect(describeSession({ status: "signedOut", ended: { why: "offList", ask: "ada" } })).toEqual(
      { status: "signedOut", offList: { ask: "ada" } },
    );
    expect(describeSession({ status: "signedOut", ended: { why: "offList", ask: null } })).toEqual({
      status: "signedOut",
      offList: {},
    });
    for (const ended of [null, {}, { why: "other" }, "offList"])
      expect(describeSession({ status: "signedOut", ended })).toEqual({ status: "signedOut" });
  });
});

describe("the account on the server", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  const account = (answer: (path: string) => Response | Promise<Response>) => {
    const assigned: string[] = [];
    vi.stubGlobal("location", {
      href: "http://editor.test/p/one",
      pathname: "/p/one",
      search: "",
      assign: (to: string) => assigned.push(to),
    });
    vi.stubGlobal("history", { state: null, replaceState: () => {} });
    const asked: string[] = [];
    const access = serverAccount({
      fetch: async (input) => {
        asked.push(String(input));
        return answer(String(input));
      },
    });
    return { access, asked, assigned };
  };

  it("says how trying again went: not yet, asked too often, gone wrong there, or out of reach", async () => {
    for (const [status, outcome] of [
      [400, "notYet"],
      [500, "failed"],
      [503, "failed"],
    ] as const) {
      const { access } = account(() => Response.json({ error: "x" }, { status }));
      expect(await access.tryAgain!(), String(status)).toBe(outcome);
    }
    // Asked too often: for how long, where the server says.
    const busy = (headers: Record<string, string>) =>
      account(() => Response.json({ error: "busy" }, { status: 429, headers })).access.tryAgain!();
    expect(await busy({ "retry-after": "150" })).toEqual({ kind: "busy", retryAfterMs: 150_000 });
    expect(await busy({})).toEqual({ kind: "busy" });
    expect(await busy({ "retry-after": "soon" })).toEqual({ kind: "busy" });
    const { access } = account(() => Promise.reject(new TypeError("Failed to fetch")));
    await expect(access.tryAgain!()).rejects.toThrow("Failed to fetch");
  });

  it("asks who is signed in again at once where told, and only then within a while", async () => {
    const { access, asked } = account(() => Response.json({ status: "signedOut" }));
    await access.refresh();
    await access.refresh();
    expect(asked).toHaveLength(1);
    await access.refresh(true);
    expect(asked).toHaveLength(2);
  });

  it("signs in with GitHub asking which account, where said", () => {
    const { access, assigned } = account(() => Response.json({}));
    access.signIn(undefined, { chooseAccount: true });
    access.signIn("/");
    expect(assigned).toEqual([
      "/api/auth/github/start?returnTo=%2Fp%2Fone&account=choose",
      "/api/auth/github/start?returnTo=%2F",
    ]);
  });
});

describe("the cloud space", () => {
  it("is what the server says, or a mistake", () => {
    expect(describeSpace({ mode: "readonly", limit: 10, used: 3 })).toEqual({
      mode: "readonly",
      limit: 10,
      used: 3,
    });
    for (const body of [null, { mode: "on", limit: -1, used: 0 }, { mode: "x", limit: 1, used: 0 }])
      expect(() => describeSpace(body)).toThrow();
    // No limit, as a server of one's own says it; with what is kept on the platform itself.
    const platform = { limit: null, used: 7, count: { limit: null, used: 1 }, projects: [] };
    expect(describeSpace({ mode: "off", limit: null, used: 0, platform })).toEqual({
      mode: "off",
      limit: null,
      used: 0,
      platform,
    });
  });
});
