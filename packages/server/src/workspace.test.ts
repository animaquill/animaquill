import { randomBytes } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { OWNER_ONLY, readersOf } from "./access.ts";
import { buildApp } from "./app.ts";
import { PLAIN_HTTP_CREDENTIALS } from "./auth/credentials.ts";
import { REQUEST_HEADER } from "./auth/guard.ts";
import { setUpAccounts } from "./auth/setup.ts";
import { whenSignedOutEverywhere } from "./auth/tokens.ts";
import { loadConfig } from "./config.ts";
import { loginsOnGitHub } from "./github/logins.ts";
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
const SAME_SITE = { site: "example.net", origins: ["https://scene-0.example.net"] };
const CALLBACK = "https://editor.example.net/api/auth/github/callback";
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

  test("at random: someone is of it exactly where the list names them by the number of their account", async () => {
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
      // Only by the number of the account: an entry nobody signed in with yet makes nobody one.
      const member = (person: (typeof people)[number]) =>
        [...model.values()].some((entry) => entry.githubId === person.id);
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

  test("everyone of it hears of every project, as it is made, renamed or taken away; nobody else", async () => {
    const [local] = await t.db
      .insert(users)
      .values({ kind: "local", githubId: null, login: "本机" })
      .returning({ id: users.id });
    const made = async (id: number, login: string) =>
      (await t.db.insert(users).values({ githubId: id, login }).returning({ id: users.id }))[0]!.id;
    const ada = await made(5001, "ada");
    const bob = await made(5002, "bob");
    const eve = await made(5003, "eve");
    await Workspace.fix(t.db, ["ada"]);
    await new Workspace(() => t.db).add("bob", local!.id);
    // As they sign in: on it by the numbers of their accounts from then on.
    for (const [id, login, userId] of [
      [5001, "ada", ada],
      [5002, "bob", bob],
    ] as const)
      await t.db.transaction((tx) => WORKSPACE_PEOPLE.stays!(tx, { id, login }, userId));
    const told = await readersOf(WORKSPACE, t.db, { id: "p", ownerId: ada });
    expect(told.toSorted()).toEqual([ada, ada, bob, local!.id].toSorted());
    expect(told).not.toContain(eve);
    // The platform's policy: the owner alone, as before.
    expect(await readersOf(OWNER_ONLY, t.db, { id: "p", ownerId: eve })).toEqual([eve]);
  });

  test("a login put on the list makes no account a member until someone signs in with it", async () => {
    const workspace = new Workspace(() => t.db);
    // An account that had "bob" at its last sign-in, and a session: renamed since on GitHub.
    const [old] = await t.db
      .insert(users)
      .values({ githubId: 3003, login: "bob" })
      .returning({ id: users.id });
    expect(await isMember(t.db, old!.id)).toBe(false);
    const [local] = await t.db
      .insert(users)
      .values({ kind: "local", githubId: null, login: "本机" })
      .returning({ id: users.id });
    await workspace.add("bob", local!.id);
    // "bob" is for whoever has the name now: not the old account.
    expect(await isMember(t.db, old!.id)).toBe(false);
    const [row] = (
      await t.db.execute<{ visible: boolean }>(sql`select ${WORKSPACE.visible(old!.id)} as visible`)
    ).rows;
    expect(row?.visible).toBe(false);
    // The new bob signs in: it is his, and the old account stays out even as it signs in as "bob".
    expect(
      await t.db.transaction((tx) =>
        WORKSPACE_PEOPLE.admit!(tx, { id: 4004, login: "bob" }, new Date()),
      ),
    ).toBeDefined();
    expect(
      await t.db.transaction((tx) =>
        WORKSPACE_PEOPLE.stays!(tx, { id: 3003, login: "bob" }, old!.id),
      ),
    ).toBe(false);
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
    // By the number of her account once she signed in: not by a login an account had before.
    expect(await workspace.manages({ kind: "github", githubId: 1, login: "ADA" })).toBe(false);
    expect(await workspace.manages({ kind: "local", githubId: null, login: "本机" })).toBe(true);
    await t.db.transaction((tx) =>
      WORKSPACE_PEOPLE.admit!(tx, { id: 1, login: "Ada" }, new Date()),
    );
    expect(await workspace.manages({ kind: "github", githubId: 1, login: "ADA" })).toBe(true);
    expect(await workspace.manages({ kind: "github", githubId: 2, login: "bob" })).toBe(false);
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
        waitHere: {
          ask: () => WORKSPACE_PEOPLE.waitHere!.ask(t.db),
          ended: WORKSPACE_PEOPLE.waitHere!.ended!,
        },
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
          listen: {
            workspace,
            http: true,
            sameSite: SAME_SITE,
            callback: CALLBACK,
            logins: loginsOnGitHub({ apiUrl: `${GITHUB}/api`, fetch: github.fetch }),
          },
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
    // Whoever runs it is told what the App needs, and everyone of the sites on the editor's.
    expect(before.workspace).toMatchObject({
      manage: true,
      http: true,
      sameSite: SAME_SITE,
      callback: CALLBACK,
    });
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
      workspace: expect.objectContaining({ manage: false, http: true, sameSite: SAME_SITE }),
    });
    expect((his["workspace"] as Record<string, unknown>)["callback"]).toBeUndefined();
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
    // His page hears why, and who to ask; every page of his browser does, as the cookie stays.
    expect(await bob.session()).toEqual({
      status: "signedOut",
      ended: { why: "offList", ask: "Ada" },
    });
    expect(bob.cookies.has("aq_session")).toBe(true);
    expect(await bob.session()).toMatchObject({ ended: { why: "offList" } });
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

  test("someone is put on the list once GitHub says it has that person; where GitHub cannot say, as asked", async () => {
    await Workspace.fix(t.db, ["ada"]);
    const app = server();
    const ada = new Browser(app, github, ADA);
    await ada.signIn();
    const add = async (login: string) => {
      const response = await ada.site("POST", "/api/local/server/workspace", { login });
      return { status: response.statusCode, body: response.json() as unknown };
    };
    const listed = async () =>
      (
        (await ada.site("GET", "/api/local/server")).json() as {
          workspace: { people: WorkspacePerson[] };
        }
      ).workspace.people.map((each) => each.login);

    // A name GitHub does not have, as mistyped: not on the list.
    expect(await add("carl")).toEqual({ status: 422, body: { done: "missing" } });
    // An organization never signs in.
    github.accounts.set("acme", { id: 71_000_090, login: "Acme", type: "Organization" });
    expect(await add("acme")).toEqual({ status: 422, body: { done: "notPerson" } });
    expect(await listed()).toEqual(["Ada"]);

    // A person: as GitHub writes the name, whatever was typed.
    github.accounts.set("dora", { id: 71_000_004, login: "Dora", type: "User" });
    expect(await add(" @DORA ")).toEqual({ status: 201, body: { done: "added" } });
    expect(await listed()).toEqual(["Ada", "Dora"]);
    // On it already: GitHub is not asked.
    const calls = github.calls.length;
    expect(await add("dora")).toEqual({ status: 200, body: { done: "there" } });
    expect(github.calls.length).toBe(calls);

    // GitHub limits how often, or is away: put on as typed, saying it was not checked.
    github.faults.limited = 1;
    expect(await add("Erin")).toEqual({ status: 201, body: { done: "unchecked" } });
    github.faults.down = 1;
    expect(await add("frank")).toEqual({ status: 201, body: { done: "unchecked" } });
    github.faults.unreachable = true;
    try {
      expect(await add("gus")).toEqual({ status: 201, body: { done: "unchecked" } });
    } finally {
      github.faults.unreachable = false;
    }
    expect(await listed()).toEqual(["Ada", "Dora", "Erin", "frank", "gus"]);
  });

  test("signing in can ask GitHub which of its accounts, to come back as another one", async () => {
    await Workspace.fix(t.db, ["ada"]);
    const app = server();
    const carol = new Browser(app, github, CAROL);
    const leave = async (query: string) =>
      new URL(
        (await carol.site("GET", `/api/auth/github/start?returnTo=%2F${query}`)).headers
          .location as string,
      ).searchParams.get("prompt");
    expect(await leave("&account=choose")).toBe("select_account");
    expect(await leave("")).toBeNull();
  });

  test("a session ended by the list says so; one ended by signing out does not", async () => {
    await Workspace.fix(t.db, ["ada", "bob"]);
    const app = server();
    const bob = new Browser(app, github, BOB);
    await bob.signIn();
    const ada = new Browser(app, github, ADA);
    await ada.signIn();
    // Signing out: only signed out.
    expect((await ada.site("POST", "/api/auth/logout", {})).statusCode).toBe(204);
    expect(await ada.session()).toEqual({ status: "signedOut" });
    // Started again without him on the list: his page hears why.
    await Workspace.fix(t.db, ["ada"]);
    expect(await bob.session()).toEqual({
      status: "signedOut",
      ended: { why: "offList", ask: "Ada" },
    });
    // Once he signs in again, it is gone with the old cookie.
    await Workspace.fix(t.db, ["ada", "bob"]);
    expect(await bob.signIn()).toBe("/p/one?signIn=ok");
    expect(await bob.session()).toMatchObject({ status: "signedIn" });
  });

  test("the admin routes answer only this computer, never the network", async () => {
    const app = server();
    const ask = (remoteAddress: string) =>
      app.inject({
        method: "GET",
        url: "/api/local/admin/ping",
        remoteAddress,
        headers: { host: HOST, authorization: `Bearer ${"k".repeat(43)}` },
      });
    for (const here of ["127.0.0.1", "127.0.0.2", "::1", "::ffff:127.0.0.1"])
      expect((await ask(here)).statusCode, here).toBe(200);
    for (const there of ["192.168.1.20", "10.0.0.5", "::ffff:192.168.1.20", "fe80::1"])
      expect((await ask(there)).statusCode, there).toBe(404);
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
    // The list shows them, as of it whatever it says.
    expect((at.workspace as { machine?: unknown }).machine).toEqual({ login: "carol" });
    expect(at.dataDir).toBe("/data");
  });
});
