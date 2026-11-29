import { randomBytes } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { buildApp } from "./app.ts";
import { PLAIN_HTTP_CREDENTIALS } from "./auth/credentials.ts";
import { REQUEST_HEADER } from "./auth/guard.ts";
import { setUpAccounts } from "./auth/setup.ts";
import { whenSignedOutEverywhere } from "./auth/tokens.ts";
import { loadConfig } from "./config.ts";
import { localRoutes } from "./local/routes.ts";
import { OneTimeTokens } from "./local/tokens.ts";
import { sessions, signups, users } from "./schema.ts";
import { FakeGitHub, type FakeUser } from "./test/fake-github.ts";
import { createTestDatabase, TEST_DATABASE, type TestDatabase } from "./test/database.ts";
import { seeded } from "./test/limits-support.ts";
import {
  isMember,
  loginKeyOf,
  Workspace,
  WORKSPACE,
  WORKSPACE_PEOPLE,
  type WorkspacePerson,
} from "./workspace.ts";

/**
 * A server of one team (workspace.ts): who is of it, by the list as it is at every check, against a
 * model of the rules at random; and end to end through the routes, with the fake GitHub, as people
 * sign in, wait for whoever runs it to put them on, get in, and are taken off again, their sessions
 * with them. On a real PostgreSQL. Needs AQ_TEST_DATABASE, see vitest.config.ts.
 */

const EDITOR = "http://animaquill.localhost:7651";
const HOST = "animaquill.localhost:7651";
const GITHUB = "https://github.test";
const MASTER_KEY = `1:${randomBytes(32).toString("base64")}`;

describe("the logins of the list", () => {
  test("are GitHub's, in any case, with or without an @", () => {
    expect(loginKeyOf("Ada")).toBe("ada");
    expect(loginKeyOf(" @Bob-2 ")).toBe("bob-2");
    expect(loginKeyOf("-ada")).toBeUndefined();
    expect(loginKeyOf("ada lovelace")).toBeUndefined();
    expect(loginKeyOf("a".repeat(40))).toBeUndefined();
    expect(loginKeyOf("")).toBeUndefined();
  });
});

describe("the cookies of a team's server over plain HTTP", () => {
  test("have neither the __Host- prefix nor Secure, and are found by their own names only", () => {
    expect(PLAIN_HTTP_CREDENTIALS.setCookie("session", "abcdefghijklmnop", 60)).toBe(
      "aq_session=abcdefghijklmnop; Path=/; Max-Age=60; HttpOnly; SameSite=Lax",
    );
    expect(PLAIN_HTTP_CREDENTIALS.clearCookie("login")).toBe(
      "aq_login=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax",
    );
    const session = "a-session-0123456789";
    expect(PLAIN_HTTP_CREDENTIALS.sessionOf({ headers: { cookie: `aq_session=${session}` } })).toBe(
      session,
    );
    expect(
      PLAIN_HTTP_CREDENTIALS.sessionOf({ headers: { cookie: `__Host-aq_session=${session}` } }),
    ).toBeUndefined();
    expect(
      PLAIN_HTTP_CREDENTIALS.sessionOf({ headers: { cookie: `aq_local=${session}` } }),
    ).toBeUndefined();
  });
});

describe.skipIf(!TEST_DATABASE)("who is of a team's server, on a database", () => {
  let t: TestDatabase;
  beforeAll(async () => {
    t = await createTestDatabase();
  });
  afterAll(async () => {
    await t?.drop();
  });
  beforeEach(async () => {
    await t.query("truncate users, sessions, github_tokens, login_attempts, signups cascade");
    await t.query("truncate workspace_people");
  });

  /** Whether `userId` is of it, as a check (`may`) and as a list (`visible`) say it. */
  const asked = async (userId: string) => {
    const may = await WORKSPACE.may(t.db, userId, { id: "p", ownerId: userId }, "edit");
    const [row] = (
      await t.db.execute<{ visible: boolean }>(sql`select ${WORKSPACE.visible(userId)} as visible`)
    ).rows;
    expect(row?.visible, "a list says what a check says").toBe(may);
    expect(await isMember(t.db, userId)).toBe(may);
    return may;
  };

  test("at random: someone is of it exactly where the list names them, by number once seen, else by login", async () => {
    for (const seed of [20261129, 7, 4242]) {
      await t.query("truncate users, sessions, github_tokens, login_attempts, signups cascade");
      await t.query("truncate workspace_people");
      const random = seeded(seed);
      const pick = <T>(of: readonly T[]): T => of[Math.floor(random() * of.length)]!;
      const LOGINS = ["ada", "Bob", "carol", "dave", "eve", "frank"];
      // People of GitHub: each a number, and a login that changes as they rename the account.
      const people = Array.from({ length: 5 }, (_, index) => ({
        id: 9_000_000 + index,
        login: LOGINS[index]!,
        userId: undefined as string | undefined,
      }));
      const [local] = await t.db
        .insert(users)
        .values({ kind: "local", githubId: null, login: "本机" })
        .returning({ id: users.id });
      // The model of the list: by key, the login shown, the number once seen, fixed or not.
      const model = new Map<string, { login: string; githubId: number | null; fixed: boolean }>();
      const workspace = new Workspace(() => t.db);
      const enters = (person: { id: number; login: string }) => {
        for (const entry of model.values())
          if (entry.githubId === person.id) {
            entry.login = person.login;
            return true;
          }
        const entry = model.get(person.login.toLowerCase());
        if (!entry || entry.githubId !== null) return false;
        entry.githubId = person.id;
        entry.login = person.login;
        return true;
      };
      const member = (person: (typeof people)[number]) =>
        [...model.entries()].some(
          ([key, entry]) =>
            entry.githubId === person.id ||
            (entry.githubId === null && key === person.login.toLowerCase()),
        );
      for (let step = 0; step < 120; step++) {
        const what = random();
        const person = pick(people);
        const context = `seed ${seed}, step ${step}`;
        if (what < 0.2) {
          const login = pick(LOGINS);
          const done = await workspace.add(login, local!.id);
          expect(done, context).toBe(model.has(login.toLowerCase()) ? "there" : "added");
          if (done === "added")
            model.set(login.toLowerCase(), { login, githubId: null, fixed: false });
        } else if (what < 0.35) {
          const key = pick([...model.keys(), "nobody"]);
          const done = await workspace.remove(key);
          const entry = model.get(key);
          expect(done, context).toBe(!entry ? "notFound" : entry.fixed ? "fixed" : "removed");
          if (entry && !entry.fixed) model.delete(key);
        } else if (what < 0.42) {
          const fixed = LOGINS.filter(() => random() < 0.3);
          await Workspace.fix(t.db, fixed);
          for (const [key, entry] of model)
            if (entry.fixed && !fixed.some((login) => login.toLowerCase() === key))
              model.delete(key);
          for (const entry of model.values()) entry.fixed = false;
          for (const login of fixed) {
            const entry = model.get(login.toLowerCase());
            if (entry) entry.fixed = true;
            else model.set(login.toLowerCase(), { login, githubId: null, fixed: true });
          }
        } else if (what < 0.5) {
          // A rename on GitHub, which the server hears of as they next sign in.
          const free = LOGINS.filter((login) => !people.some((each) => each.login === login));
          person.login = pick([...free, person.login]);
        } else {
          // Signing in through GitHub, as `finishLogin` asks: an account there or not.
          const comes = { id: person.id, login: person.login };
          const expected = enters(comes);
          const got = await t.db.transaction(async (tx) => {
            if (person.userId === undefined) {
              const admitted = await WORKSPACE_PEOPLE.admit!(tx, comes, new Date());
              if (!admitted) return false;
              const [made] = await tx
                .insert(users)
                .values({ githubId: person.id, login: person.login })
                .returning({ id: users.id });
              person.userId = made!.id;
              return true;
            }
            await tx.update(users).set({ login: person.login }).where(eq(users.id, person.userId));
            return WORKSPACE_PEOPLE.stays!(tx, comes, person.userId);
          });
          expect(got, context).toBe(expected);
        }
        // Everyone with an account, as the list is now; the person of this machine always.
        for (const each of people)
          if (each.userId !== undefined) {
            const [row] = await t.db.select().from(users).where(eq(users.id, each.userId));
            expect(await asked(each.userId), `${context}: ${row!.login}`).toBe(
              member({ ...each, login: row!.login }),
            );
          }
        expect(await asked(local!.id)).toBe(true);
        // The list as it shows, against the model.
        const shown = await workspace.list();
        expect(shown.map((each) => [each.key, each.fixed, each.seen]).toSorted(), context).toEqual(
          [...model.entries()]
            .map(([key, entry]) => [key, entry.fixed, entry.githubId !== null])
            .toSorted(),
        );
      }
    }
  });

  test("someone who takes over a login after a rename is not the one on the list", async () => {
    const workspace = new Workspace(() => t.db);
    const [local] = await t.db
      .insert(users)
      .values({ kind: "local", githubId: null, login: "本机" })
      .returning({ id: users.id });
    await workspace.add("bob", local!.id);
    const ok = await t.db.transaction((tx) =>
      WORKSPACE_PEOPLE.admit!(tx, { id: 1001, login: "Bob" }, new Date()),
    );
    expect(ok).toBeDefined();
    // Bob renames his account; someone else takes "bob".
    const other = await t.db.transaction((tx) =>
      WORKSPACE_PEOPLE.admit!(tx, { id: 2002, login: "bob" }, new Date()),
    );
    expect(other).toBeUndefined();
    // Bob, as "robert" now, is still on it: by his number. The list shows him as he is now.
    const again = await t.db.transaction((tx) =>
      WORKSPACE_PEOPLE.admit!(tx, { id: 1001, login: "robert" }, new Date()),
    );
    expect(again).toBeDefined();
    expect((await workspace.list()).map((each) => [each.key, each.login, each.seen])).toEqual([
      ["bob", "robert", true],
    ]);
  });

  test("the fixed part: in its order, the first runs it, those left out are off and out", async () => {
    const workspace = new Workspace(() => t.db);
    await Workspace.fix(t.db, ["Ada", "bob", "ada"]);
    expect((await workspace.list()).map((each) => [each.login, each.fixed, each.deployer])).toEqual(
      [
        ["Ada", true, true],
        ["bob", true, false],
      ],
    );
    expect(await workspace.manages({ kind: "github", githubId: 1, login: "ADA" })).toBe(true);
    expect(await workspace.manages({ kind: "github", githubId: 2, login: "bob" })).toBe(false);
    expect(await workspace.manages({ kind: "local", githubId: null, login: "本机" })).toBe(true);
    // Once Ada signed in, by her number: someone else of her login after a rename is not her.
    await t.db.transaction((tx) =>
      WORKSPACE_PEOPLE.admit!(tx, { id: 1, login: "Ada" }, new Date()),
    );
    expect(await workspace.manages({ kind: "github", githubId: 3, login: "ada" })).toBe(false);
    // Bob, with a session, left out the next time it starts: off the list, and signed out.
    const [bob] = await t.db
      .insert(users)
      .values({ githubId: 2, login: "bob" })
      .returning({ id: users.id });
    await t.db.insert(sessions).values({
      idHash: randomBytes(32),
      userId: bob!.id,
      expiresAt: new Date(Date.now() + 86_400_000),
    });
    const heard: string[] = [];
    const stop = whenSignedOutEverywhere((userId) => heard.push(userId));
    try {
      expect(await Workspace.fix(t.db, ["ada", "carol"])).toBe(1);
    } finally {
      stop();
    }
    expect(heard).toEqual([bob!.id]);
    expect(await t.db.select().from(sessions).where(eq(sessions.userId, bob!.id))).toEqual([]);
    expect((await workspace.list()).map((each) => each.key)).toEqual(["ada", "carol"]);
    expect(await workspace.remove("ada")).toBe("fixed");
    await expect(Workspace.fix(t.db, ["not a login"])).rejects.toThrow();
  });
});

/** A browser: its cookies, and the way through the site and GitHub, following redirects. */
class Browser {
  readonly cookies = new Map<string, string>();
  readonly app: ReturnType<typeof buildApp>;
  readonly github: FakeGitHub;
  user: FakeUser;
  constructor(app: ReturnType<typeof buildApp>, github: FakeGitHub, user: FakeUser) {
    this.app = app;
    this.github = github;
    this.user = user;
  }

  async site(method: "GET" | "POST" | "DELETE", path: string, payload?: unknown) {
    const response = await this.app.inject({
      method,
      url: path,
      headers: {
        host: HOST,
        ...(this.cookies.size > 0 && {
          cookie: [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; "),
        }),
        ...(method !== "GET" && {
          origin: EDITOR,
          [REQUEST_HEADER]: "1",
          ...(payload !== undefined && { "content-type": "application/json" }),
        }),
      },
      ...(payload !== undefined && { payload: JSON.stringify(payload) }),
    });
    const set = response.headers["set-cookie"];
    for (const cookie of set === undefined ? [] : Array.isArray(set) ? set : [String(set)]) {
      const [pair = ""] = cookie.split(";");
      const at = pair.indexOf("=");
      if (/Max-Age=0\b/.test(cookie)) this.cookies.delete(pair.slice(0, at));
      else this.cookies.set(pair.slice(0, at), pair.slice(at + 1));
    }
    return response;
  }

  /** Signs in from `from`, through GitHub and back: the page of the editor it ends on. */
  async signIn(from = "/p/one"): Promise<string> {
    let url = new URL(`/api/auth/github/start?returnTo=${encodeURIComponent(from)}`, EDITOR);
    for (let hop = 0; hop < 12; hop++) {
      let location: string | null;
      if (url.origin === EDITOR) {
        if (!url.pathname.startsWith("/api/")) return url.pathname + url.search;
        location = (await this.site("GET", url.pathname + url.search)).headers.location as string;
      } else {
        location = (await this.github.handle(new Request(url), this.user)).headers.get("location");
      }
      if (!location) throw new Error(`${url.href} sent nowhere`);
      url = new URL(location, url);
    }
    throw new Error("too many redirects");
  }

  async session() {
    return (await this.site("GET", "/api/auth/session")).json() as {
      status: string;
      waiting?: { login: string; ask: string | null };
      user?: { login: string };
    };
  }
}

describe.skipIf(!TEST_DATABASE)("a team's server, through its routes", () => {
  let t: TestDatabase;
  let github: FakeGitHub;
  const ADA: FakeUser = { id: 71_000_001, login: "Ada" };
  const BOB: FakeUser = { id: 71_000_002, login: "bob" };
  const CAROL: FakeUser = { id: 71_000_003, login: "carol" };
  beforeAll(async () => {
    t = await createTestDatabase();
  });
  afterAll(async () => {
    await t?.drop();
  });
  beforeEach(async () => {
    await t.query("truncate users, sessions, github_tokens, login_attempts, signups cascade");
    await t.query("truncate workspace_people");
    github = new FakeGitHub({ callbackUrl: `${EDITOR}/api/auth/github/callback` });
  });

  const server = () => {
    const config = loadConfig(
      {
        PUBLIC_ORIGIN: EDITOR,
        GITHUB_APP_ID: "1000001",
        GITHUB_APP_SLUG: "the-app",
        GITHUB_CLIENT_ID: "Iv1.a1b2c3d4e5f60718",
        GITHUB_CLIENT_SECRET: "client-secret-value",
        GITHUB_URL: GITHUB,
        GITHUB_API_URL: `${GITHUB}/api`,
        PLATFORM_MASTER_KEY: MASTER_KEY,
      },
      () => undefined,
    );
    const setup = setUpAccounts(config, t.db, { fetch: github.fetch, people: WORKSPACE_PEOPLE });
    const workspace = new Workspace(() => t.db);
    return buildApp(
      config,
      {
        checkDatabase: async () => true,
        ready: () => true,
        accounts: () => setup.accounts,
        installUrl: () => setup.installUrl,
        onGitHubEvent: (event, payload, delivery) => setup.onGitHubEvent(event, payload, delivery),
        db: () => t.db,
        credentials: PLAIN_HTTP_CREDENTIALS,
        access: WORKSPACE,
        waitHere: { ask: () => WORKSPACE_PEOPLE.waitHere!.ask(t.db) },
        extend: localRoutes({
          editor: EDITOR,
          tokens: new OneTimeTokens(),
          bindingSecret: randomBytes(32),
          adminKey: "k".repeat(43),
          instance: "i",
          version: "test",
          server: {
            state: async () => ({
              version: "test",
              dataDir: "/data",
              database: { kind: "own", major: 18 },
              old: [],
            }),
            keySaved: async () => true,
            masterKey: async () => undefined,
            removeOld: async () => "notFound",
          },
          listen: { workspace, http: true },
        }),
      },
      false,
    );
  };

  test("those on the list get in; others wait where they set out, told who to ask, and get in once added; those taken off are out at once", async () => {
    await Workspace.fix(t.db, ["ada"]);
    const app = server();
    const ada = new Browser(app, github, ADA);
    expect(await ada.signIn()).toBe("/p/one?signIn=ok");
    expect(await ada.session()).toMatchObject({ status: "signedIn", user: { login: "Ada" } });

    // Bob is not on it: he comes back to where he set out from, no account is made, and the session
    // says who he is and who to ask.
    const bob = new Browser(app, github, BOB);
    expect(await bob.signIn()).toBe("/p/one");
    expect(bob.cookies.has("aq_signup")).toBe(true);
    expect(bob.cookies.has("aq_session")).toBe(false);
    // Who to ask is shown as GitHub had Ada's login when she last signed in.
    expect(await bob.session()).toEqual({
      status: "signedOut",
      waiting: { login: "bob", avatarUrl: expect.stringContaining("avatars"), ask: "Ada" },
    });
    expect(await t.db.select().from(users).where(eq(users.githubId, BOB.id))).toEqual([]);
    // Trying again before he is on it: not yet, whatever code.
    expect((await bob.site("POST", "/api/auth/signup", { code: "" })).statusCode).toBe(400);
    expect((await bob.site("POST", "/api/auth/signup", { code: "ABCD" })).statusCode).toBe(400);

    // Bob may not put himself on it; Ada may, from "设置 › 服务器".
    const before = (await ada.site("GET", "/api/local/server")).json() as {
      workspace: { people: WorkspacePerson[]; manage: boolean; http: boolean };
    };
    expect(before.workspace).toMatchObject({ manage: true, http: true });
    expect(before.workspace.people.map((each) => each.login)).toEqual(["Ada"]);
    expect(
      (await bob.site("POST", "/api/local/server/workspace", { login: "bob" })).statusCode,
    ).toBe(401);
    expect(
      (await ada.site("POST", "/api/local/server/workspace", { login: "-x" })).statusCode,
    ).toBe(400);
    expect(
      (await ada.site("POST", "/api/local/server/workspace", { login: "Bob" })).statusCode,
    ).toBe(201);
    expect(
      (await ada.site("POST", "/api/local/server/workspace", { login: "bob" })).json(),
    ).toEqual({ done: "there" });

    // Now he gets in by trying again, without going through GitHub.
    const tried = await bob.site("POST", "/api/auth/signup", { code: "" });
    expect(tried.statusCode).toBe(200);
    expect(tried.json()).toEqual({ returnTo: "/p/one?signIn=ok" });
    expect(await bob.session()).toMatchObject({ status: "signedIn", user: { login: "bob" } });
    expect(await t.db.select().from(signups)).toEqual([]);

    // He sees the list, but does not change it, nor see the rest of the server.
    const his = (await bob.site("GET", "/api/local/server")).json() as Record<string, unknown>;
    expect(his).toEqual({
      member: true,
      version: "test",
      workspace: expect.objectContaining({ manage: false, http: true }),
    });
    expect(
      (await bob.site("POST", "/api/local/server/workspace", { login: "carol" })).statusCode,
    ).toBe(403);
    expect((await bob.site("DELETE", "/api/local/server/workspace/ada")).statusCode).toBe(403);

    // Ada takes him off: his session ends at once, and signing in again waits.
    expect((await ada.site("DELETE", "/api/local/server/workspace/ada")).statusCode).toBe(409);
    const heard: string[] = [];
    const stop = whenSignedOutEverywhere((userId) => heard.push(userId));
    try {
      expect((await ada.site("DELETE", "/api/local/server/workspace/bob")).statusCode).toBe(204);
    } finally {
      stop();
    }
    const [account] = await t.db.select().from(users).where(eq(users.githubId, BOB.id));
    expect(heard).toEqual([account!.id]);
    expect(await bob.session()).toMatchObject({ status: "signedOut" });
    expect((await bob.site("GET", "/api/local/server")).statusCode).toBe(401);
    expect(await bob.signIn()).toBe("/p/one");
    expect(await bob.session()).toMatchObject({
      status: "signedOut",
      waiting: { login: "bob", ask: "Ada" },
    });
    // Still nothing of a session where he tries again; his account stays, as do his projects.
    expect((await bob.site("POST", "/api/auth/signup", { code: "" })).statusCode).toBe(400);
    expect(await t.db.select().from(users).where(eq(users.githubId, BOB.id))).toHaveLength(1);

    // Carol gives up waiting: as anybody who is not signed in.
    const carol = new Browser(app, github, CAROL);
    expect(await carol.signIn()).toBe("/p/one");
    expect((await carol.site("POST", "/api/auth/signup/cancel", {})).statusCode).toBe(200);
    expect(await carol.session()).toEqual({ status: "signedOut" });
    // Nothing of a token's session here: people come through GitHub.
    expect(
      (await carol.site("POST", "/api/local/session", { token: "x".repeat(43) })).statusCode,
    ).toBe(404);
  });

  test("the person of the machine signs in through the account of GitHub they connected, list or not", async () => {
    await Workspace.fix(t.db, ["ada"]);
    await t.db.insert(users).values({ kind: "local", githubId: CAROL.id, login: "carol" });
    const app = server();
    const carol = new Browser(app, github, CAROL);
    expect(await carol.signIn()).toBe("/p/one?signIn=ok");
    const at = (await carol.site("GET", "/api/local/server")).json() as {
      workspace: { manage: boolean };
      dataDir: string;
    };
    expect(at.workspace.manage).toBe(true);
    expect(at.dataDir).toBe("/data");
  });
});
