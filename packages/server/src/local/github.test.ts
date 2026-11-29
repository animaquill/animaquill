import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { OWNER_ONLY } from "../access.ts";
import { buildApp } from "../app.ts";
import { BINDING_HEADER, bindingSecretOf, localCredentials } from "../auth/local-credentials.ts";
import { syncAppInstallations } from "../auth/installations.ts";
import { setUpAccounts } from "../auth/setup.ts";
import { loadConfig } from "../config.ts";
import { GitHubApp } from "../github/app.ts";
import { BranchPoller } from "../github/poll.ts";
import type { ArchiveJob } from "../archive/schedule.ts";
import { githubTokens, installations, projectRepos, projects, users } from "../schema.ts";
import type { SyncHub } from "../sync/hub.ts";
import { createTestDatabase, TEST_DATABASE, type TestDatabase } from "../test/database.ts";
import { FakeGitHub } from "../test/fake-github.ts";
import {
  backAddresses,
  convertManifest,
  ManifestRefused,
  ManifestStates,
  manifestOf,
  MANIFEST_MS,
} from "./github.ts";
import { localRoutes, type LocalGitHubHooks } from "./routes.ts";
import { OneTimeTokens } from "./tokens.ts";

/**
 * The GitHub App of the backend of `npx animaquill`: its
 * manifest, the state that ties GitHub's way back to the browser that set out (once, for an hour,
 * with its cookie), the code turned into credentials, connecting the account of GitHub to the
 * person of this machine (who stays that person, and keeps what only they may), coming back from
 * installing, and asking GitHub about branches in place of webhooks.
 */

const EDITOR = "http://animaquill.localhost:7651";
const HOST = "animaquill.localhost:7651";
const SECRET = bindingSecretOf(randomBytes(32));
const WEB = "https://github.example";
const API = "https://github.example/api";

describe("the manifest of the App", () => {
  test("has no webhook, comes back to 127.0.0.1 unless said, and asks for what saving needs", () => {
    const made = manifestOf({
      editor: EDITOR,
      back: "loopback",
      webUrl: WEB,
      state: "s".repeat(43),
    });
    expect(made.action).toBe(`${WEB}/settings/apps/new?state=${"s".repeat(43)}`);
    expect(made.manifest).toMatchObject({
      hook_attributes: { active: false },
      redirect_url: "http://127.0.0.1:7651/aq-github/manifest",
      callback_urls: ["http://127.0.0.1:7651/aq-github/callback"],
      setup_url: "http://127.0.0.1:7651/aq-github/callback",
      request_oauth_on_install: false,
      setup_on_update: true,
      public: false,
      default_permissions: { administration: "write", contents: "write", metadata: "read" },
      default_events: [],
    });
    expect(made.manifest.name.length).toBeLessThanOrEqual(34);
    const org = manifestOf({
      editor: EDITOR,
      back: "editor",
      webUrl: WEB,
      organization: "my-studio",
      state: "s",
    });
    expect(org.action).toBe(`${WEB}/organizations/my-studio/settings/apps/new?state=s`);
    expect(org.manifest.redirect_url).toBe(`${EDITOR}/api/local/github/manifest/back`);
    expect(backAddresses(EDITOR, "editor").callback).toBe(`${EDITOR}/api/auth/github/callback`);
  });

  test("GitHub says whether it still knows the App by its own key: deleted there, it does not", async () => {
    const fake = new FakeGitHub();
    const app = new GitHubApp({
      apiUrl: API,
      issuer: fake.clientId,
      privateKey: fake.privateKey,
      fetch: fake.fetch,
    });
    expect(await app.exists()).toBe(true);
    fake.appDeleted = true;
    expect(await app.exists()).toBe(false);
    fake.appDeleted = false;
    fake.faults.down = 1;
    await expect(app.exists()).rejects.toThrow(/GET \/app/);
    expect(await app.exists()).toBe(true);
    expect(app.clockSkewMs).toBe(0);
  });

  test("a clock off GitHub's by more than a JWT allows: found by GitHub's Date, and its JWTs made by GitHub's clock", async () => {
    for (const ahead of [10 * 60_000, -10 * 60_000]) {
      const fake = new FakeGitHub();
      fake.clockOffsetMs = ahead;
      const app = new GitHubApp({
        apiUrl: API,
        issuer: fake.clientId,
        privateKey: fake.privateKey,
        fetch: fake.fetch,
      });
      // Refused first, then asked again by GitHub's clock: it knows the App.
      expect(await app.exists()).toBe(true);
      expect(Math.abs(app.clockSkewMs - ahead)).toBeLessThan(5000);
      const calls = fake.calls.length;
      // From then on at once, and for tokens of installations too.
      expect(await app.exists()).toBe(true);
      expect(fake.calls.length).toBe(calls + 1);
      const installation = fake.install(fake.user);
      const repo = fake.addRepo(fake.user, { name: "clock", select: true });
      await expect(app.token(installation, repo.id)).resolves.toMatch(/^ghs/);
      // Deleted all the same: not known, and the clock still said.
      fake.appDeleted = true;
      expect(
        await new GitHubApp({
          apiUrl: API,
          issuer: fake.clientId,
          privateKey: fake.privateKey,
          fetch: fake.fetch,
        }).exists(),
      ).toBe(false);
    }
    // Within a minute: nothing to make up for.
    const near = new FakeGitHub();
    near.clockOffsetMs = 30_000;
    const app = new GitHubApp({
      apiUrl: API,
      issuer: near.clientId,
      privateKey: near.privateKey,
      fetch: near.fetch,
    });
    expect(await app.exists()).toBe(true);
    expect(app.clockSkewMs).toBe(0);
  });

  test("its states work once, for an hour, and only with the cookie of the browser that left", () => {
    let now = 1000;
    const states = new ManifestStates(() => now);
    const one = states.issue("/p/x");
    expect(states.take(one, undefined)).toBeUndefined();
    // Used up by that, as by any try.
    expect(states.take(one, one)).toBeUndefined();
    const two = states.issue("/");
    expect(states.take(two, "x".repeat(43))).toBeUndefined();
    const three = states.issue("/p/y");
    expect(states.take(three, three)).toEqual({ returnTo: "/p/y" });
    expect(states.take(three, three)).toBeUndefined();
    const four = states.issue("/");
    now += MANIFEST_MS;
    expect(states.take(four, four)).toBeUndefined();
    expect(states.take(undefined, undefined)).toBeUndefined();
    expect(states.take(["a"], "a")).toBeUndefined();
  });

  test("a code becomes the App's credentials once; a code GitHub does not know is refused", async () => {
    const fake = new FakeGitHub();
    const form = new URLSearchParams({
      manifest: JSON.stringify(
        manifestOf({ editor: EDITOR, back: "loopback", webUrl: WEB, state: "s" }).manifest,
      ),
    });
    const page = await fake.handle(
      new Request(`${WEB}/settings/apps/new?state=s`, { method: "POST", body: form }),
    );
    const back = new URL(page.headers.get("location")!);
    expect(back.origin + back.pathname).toBe("http://127.0.0.1:7651/aq-github/manifest");
    expect(back.searchParams.get("state")).toBe("s");
    const code = back.searchParams.get("code")!;
    const app = await convertManifest(code, { apiUrl: API, fetch: fake.fetch });
    expect(app).toMatchObject({
      id: fake.appId,
      slug: fake.appSlug,
      clientId: fake.clientId,
      clientSecret: fake.clientSecret,
      owner: { login: "octo", type: "User" },
    });
    expect(app.privateKey).toContain("PRIVATE KEY");
    await expect(convertManifest(code, { apiUrl: API, fetch: fake.fetch })).rejects.toBeInstanceOf(
      ManifestRefused,
    );
    await expect(
      convertManifest("../../user", { apiUrl: API, fetch: fake.fetch }),
    ).rejects.toBeInstanceOf(ManifestRefused);
    // What GitHub was told, it does from now on: the callback and the way back from installing.
    expect(fake.callbackUrl).toBe("http://127.0.0.1:7651/aq-github/callback");
    expect(fake.setupUrl).toBe("http://127.0.0.1:7651/aq-github/callback");
  });
});

describe.skipIf(!TEST_DATABASE)("setting up GitHub on the backend of this machine", () => {
  let t: TestDatabase;
  let app: ReturnType<typeof buildApp>;
  const fake = new FakeGitHub({ callbackUrl: `${EDITOR}/api/auth/github/callback` });
  const tokens = new OneTimeTokens();
  const manifests = new ManifestStates();
  let appMade = false;
  const made: string[] = [];
  let restarts = 0;
  let checks = 0;
  let addressesNoted = 0;
  let retired = 0;
  /** Putting the App's files away fails, as on a disk that does not let them be moved. */
  let retireFails = false;
  /** The server starts again just now: the App is not put away meanwhile. */
  let starting = false;
  const githubApp = new GitHubApp({
    apiUrl: API,
    issuer: fake.clientId,
    privateKey: fake.privateKey,
    fetch: fake.fetch,
  });
  const installed = async () => {
    await syncAppInstallations(t.db, await githubApp.installations());
    return true;
  };

  beforeAll(async () => {
    t = await createTestDatabase();
    const config = {
      ...loadConfig(
        {
          AQ_VERSION: "test",
          PUBLIC_ORIGIN: EDITOR,
          PLATFORM_MASTER_KEY: `1:${randomBytes(32).toString("base64")}`,
          GITHUB_APP_ID: String(fake.appId),
          GITHUB_APP_SLUG: fake.appSlug,
          GITHUB_CLIENT_ID: fake.clientId,
          GITHUB_CLIENT_SECRET: fake.clientSecret,
          GITHUB_APP_PRIVATE_KEY: fake.privateKey,
          GITHUB_URL: WEB,
          GITHUB_API_URL: API,
        },
        () => undefined,
      ),
      trustedProxies: [],
    };
    const setup = setUpAccounts(config, t.db, { withoutGitHub: true, fetch: fake.fetch });
    const hub = {
      access: OWNER_ONLY,
      open: () => ({ receive() {}, closed() {} }),
      stop() {},
      closeSession() {},
      closeUser() {},
    } as unknown as SyncHub;
    const github: LocalGitHubHooks = {
      back: "editor",
      webUrl: WEB,
      state: async () => ({
        ...(appMade && {
          app: {
            slug: fake.appSlug,
            owner: { login: "octo", type: "User" },
            settingsUrl: `${WEB}/settings/apps/${fake.appSlug}`,
          },
        }),
        running: starting ? "starting" : appMade ? "on" : "off",
        back: "editor",
      }),
      make: async (code) => {
        made.push(code);
        if (appMade) return "taken";
        try {
          await convertManifest(code, { apiUrl: API, fetch: fake.fetch });
        } catch (error) {
          return error instanceof ManifestRefused ? "refused" : "unavailable";
        }
        appMade = true;
        return "made";
      },
      restart: () => {
        restarts += 1;
      },
      check: async () => {
        checks += 1;
      },
      moved: async () => {
        addressesNoted += 1;
      },
      retire: async () => {
        if (retireFails) throw new Error("EPERM");
        if (!appMade) return "none";
        appMade = false;
        retired += 1;
        return { folder: "put-away-2026-11-29T10-20-30Z" };
      },
    };
    app = buildApp(
      config,
      {
        checkDatabase: async () => true,
        ready: () => true,
        accounts: () => setup.accounts,
        installUrl: () => setup.installUrl,
        credentials: localCredentials(SECRET),
        sync: () => hub,
        db: () => t.db,
        connectOnly: { installed },
        extend: localRoutes({
          editor: EDITOR,
          tokens,
          bindingSecret: SECRET,
          adminKey: randomBytes(32).toString("base64url"),
          instance: "the-instance",
          version: "test",
          server: {
            state: async () => ({
              version: "test",
              dataDir: "/d",
              database: { kind: "given" },
              old: [],
            }),
            keySaved: async () => true,
            masterKey: async () => "1:key\n",
            removeOld: async () => "notFound",
            github,
          },
          manifests,
          installations: installed,
        }),
      },
      false,
    );
  });
  afterAll(async () => {
    await app?.close();
    await t?.drop();
  });

  const fromPage = { host: HOST, origin: EDITOR, "x-animaquill": "1" };
  const signIn = async () => {
    const answer = await app.inject({
      method: "POST",
      url: "/api/local/session",
      headers: { ...fromPage, "content-type": "application/json" },
      payload: JSON.stringify({ token: tokens.issue() }),
    });
    expect(answer.statusCode).toBe(200);
    const cookie = String(answer.headers["set-cookie"]).split(";")[0]!;
    return { cookie, [BINDING_HEADER]: (answer.json() as { binding: string }).binding };
  };
  const post = (url: string, headers: Record<string, string>, body: unknown = {}) =>
    app.inject({
      method: "POST",
      url,
      headers: { ...fromPage, ...headers, "content-type": "application/json" },
      payload: JSON.stringify(body),
    });
  const cookieOf = (answer: { headers: Record<string, unknown> }, name: string) => {
    const all = [answer.headers["set-cookie"]].flat().map(String);
    return all.find((each) => each.startsWith(`${name}=`))?.split(";")[0];
  };
  /**
   * The browser on the page that leaves for GitHub, then on GitHub's page of a manifest: it says
   * yes, and comes back with a code.
   */
  const createOnGitHub = async (start: { json(): unknown; headers: Record<string, unknown> }) => {
    expect(start.json()).toEqual({ go: "/api/local/github/manifest/go" });
    const cookie = cookieOf(start, "aq_local_github")!;
    const go = await app.inject({
      url: "/api/local/github/manifest/go",
      headers: { host: HOST, cookie },
    });
    expect(go.statusCode).toBe(200);
    expect(go.headers["content-security-policy"]).toContain(`form-action ${WEB}`);
    expect(go.headers["content-security-policy"]).toContain("default-src 'none'");
    const unescape = (text: string) =>
      text.replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)));
    const action = unescape(/action="([^"]+)"/.exec(go.body)![1]!);
    const manifest = unescape(/name="manifest" value="([^"]+)"/.exec(go.body)![1]!);
    expect(JSON.parse(manifest)).toMatchObject({ hook_attributes: { active: false } });
    const page = await fake.handle(
      new Request(action, { method: "POST", body: new URLSearchParams({ manifest }) }),
    );
    return new URL(page.headers.get("location")!);
  };
  const back = (url: URL, cookie?: string) =>
    app.inject({
      url: url.pathname + url.search,
      headers: { host: HOST, ...(cookie && { cookie }) },
    });

  test("making the App: only the person of this machine, from a page of this site", async () => {
    const person = await signIn();
    expect((await post("/api/local/github/manifest", {})).statusCode).toBe(401);
    expect(
      (await post("/api/local/github/manifest", { ...person, origin: "https://evil.example" }))
        .statusCode,
    ).toBe(403);
    expect(
      (await post("/api/local/github/manifest", person, { organization: "no/slash" })).statusCode,
    ).toBe(400);
    const org = await post("/api/local/github/manifest", person, { organization: "studio" });
    const go = await app.inject({
      url: "/api/local/github/manifest/go",
      headers: { host: HOST, cookie: cookieOf(org, "aq_local_github")! },
    });
    expect(go.body).toContain(`${WEB}/organizations/studio/settings/apps/new?state=`);
    // Without the cookie of its state: nothing to post.
    const none = await app.inject({
      url: "/api/local/github/manifest/go",
      headers: { host: HOST },
    });
    expect(none.headers.location).toBe("/?aq-github=expired");
  });

  test("GitHub's way back takes the state of this browser once: another's, an old one, or none is refused", async () => {
    const person = await signIn();
    const start = await post("/api/local/github/manifest", person, { returnTo: "/p/abc" });
    expect(start.statusCode).toBe(200);
    const state = cookieOf(start, "aq_local_github")!;
    expect(String(start.headers["set-cookie"])).toMatch(
      /Path=\/api\/local\/github\/; Max-Age=3600; HttpOnly; SameSite=Lax/,
    );
    const url = await createOnGitHub(start);
    expect(url.pathname).toBe("/api/local/github/manifest/back");

    // Another browser, with the same address: no cookie, or another.
    const none = await back(url);
    expect(none.statusCode).toBe(303);
    expect(none.headers.location).toBe("/?aq-github=expired");
    expect(made).toEqual([]);

    // The state was used up by that: this browser has to set out again.
    const again = await back(url, state);
    expect(again.headers.location).toBe("/?aq-github=expired");

    const second = await post("/api/local/github/manifest", person, { returnTo: "/p/abc" });
    const url2 = await createOnGitHub(second);
    const wrong = await back(url2, `aq_local_github=${"x".repeat(43)}`);
    expect(wrong.headers.location).toBe("/?aq-github=expired");
    expect(made).toEqual([]);
    expect(restarts).toBe(0);
  });

  test("the App made: back where it began, and the server starts again with it, once", async () => {
    const person = await signIn();
    const start = await post("/api/local/github/manifest", person, { returnTo: "/p/abc" });
    const state = cookieOf(start, "aq_local_github")!;
    const url = await createOnGitHub(start);
    // Another site sends this browser to the way back, with what it likes: the wizard on its way
    // keeps its cookie, and goes on.
    for (const query of [
      "?x",
      "?code=theirs&state=" + "y".repeat(43),
      "?state=" + state.split("=")[1]!.slice(0, 10),
    ]) {
      const sent = await back(new URL(`${EDITOR}/api/local/github/manifest/back${query}`), state);
      expect(sent.headers.location).toBe("/?aq-github=expired");
      expect(sent.headers["set-cookie"]).toBeUndefined();
    }
    expect(made).toHaveLength(0);
    const done = await back(url, state);
    expect(done.statusCode).toBe(303);
    expect(done.headers.location).toBe("/p/abc?aq-github=created");
    expect(String(done.headers["set-cookie"])).toContain(
      "aq_local_github=; Path=/api/local/github/; Max-Age=0",
    );
    expect(made).toHaveLength(1);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(restarts).toBe(1);
    // Replayed: nothing more.
    expect((await back(url, state)).headers.location).toBe("/?aq-github=expired");
    expect(made).toHaveLength(1);
    // There is one now: no second.
    expect((await post("/api/local/github/manifest", person)).statusCode).toBe(409);
  });

  test("signing in through GitHub is refused here; installing comes back and asks GitHub where it is", async () => {
    const start = await app.inject({
      url: "/api/auth/github/start?returnTo=%2F",
      headers: { host: HOST },
    });
    expect(start.headers.location).toBe("/?aq-github=unavailable");
    const leave = await app.inject({
      url: "/api/auth/github/install?returnTo=%2Fp%2Fabc",
      headers: { host: HOST },
    });
    expect(leave.statusCode).toBe(303);
    const install = cookieOf(leave, "aq_local_install")!;
    const page = await fake.handle(new Request(String(leave.headers.location)));
    const came = new URL(page.headers.get("location")!);
    // The App of the manifest comes back to the callback, without a code.
    expect(came.searchParams.has("code")).toBe(false);
    const done = await back(came, install);
    expect(done.headers.location).toBe("/p/abc?aq-github=installed");
    const rows = await t.db.select().from(installations);
    expect(rows.map((row) => row.accountLogin)).toEqual(["octo"]);
    // A number in the address that is no installation changes nothing.
    const spoofed = await back(
      new URL(`${EDITOR}/api/auth/github/callback?installation_id=1&setup_action=install`),
    );
    expect(spoofed.headers.location).toBe("/?aq-github=installed");
    expect((await t.db.select().from(installations)).map((row) => row.id)).toEqual(
      rows.map((row) => row.id),
    );
  });

  test("connecting the account: the person of this machine stays that, with the account's number, and keeps the server's settings", async () => {
    const person = await signIn();
    expect((await post("/api/local/github/connect", {})).statusCode).toBe(401);
    const start = await post("/api/local/github/connect", person, { returnTo: "/p/abc" });
    expect(start.statusCode).toBe(200);
    const login = cookieOf(start, "aq_local_login")!;
    const authorize = await fake.handle(new Request((start.json() as { url: string }).url));
    const came = new URL(authorize.headers.get("location")!);
    // Back without the session (Strict) nor its key: the state of this browser is what counts.
    const done = await back(came, login);
    expect(done.statusCode).toBe(303);
    expect(done.headers.location).toBe("/p/abc?aq-github=connected");
    const [local] = await t.db.select().from(users).where(eq(users.kind, "local"));
    expect(local).toMatchObject({ kind: "local", githubId: fake.user.id, login: fake.user.login });
    expect(await t.db.select().from(users)).toHaveLength(1);
    const [kept] = await t.db.select().from(githubTokens).where(eq(githubTokens.userId, local!.id));
    expect(kept).toBeDefined();
    // The same session, now with the account and its installation.
    const session = await app.inject({
      url: "/api/auth/session",
      headers: { host: HOST, ...person },
    });
    expect(session.json()).toMatchObject({
      status: "signedIn",
      user: { id: local!.id, login: "octo" },
      app: { installed: true },
    });
    // Still the person of this machine: the settings of the server, and its master key.
    const state = await app.inject({
      url: "/api/local/server",
      headers: { host: HOST, ...person },
    });
    expect(state.statusCode).toBe(200);
    expect(state.json()).toMatchObject({
      github: { connected: { login: "octo" }, installations: [{ account: "octo" }] },
    });
    expect((await post("/api/local/server/master-key", person)).statusCode).toBe(200);
    // The state works once.
    expect((await back(came, login)).headers.location).toBe("/?aq-github=expired");
  });

  test("the person of this machine keeps the account of GitHub past their last session, and its tidying up", async () => {
    const person = await signIn();
    const [local] = await t.db.select().from(users).where(eq(users.kind, "local"));
    const out = await post("/api/auth/logout", person);
    expect(out.statusCode).toBe(204);
    await app.inject({ url: "/api/auth/session", headers: { host: HOST } });
    const [kept] = await t.db.select().from(githubTokens).where(eq(githubTokens.userId, local!.id));
    expect(kept).toBeDefined();
  });

  test("an account of GitHub that is someone else's here is never taken over", async () => {
    const other = { id: 70_000_777, login: "someone" };
    await t.db.insert(users).values({ kind: "github", githubId: other.id, login: other.login });
    const person = await signIn();
    const start = await post("/api/local/github/connect", person);
    const login = cookieOf(start, "aq_local_login")!;
    const authorize = await fake.handle(new Request((start.json() as { url: string }).url), other);
    const done = await back(new URL(authorize.headers.get("location")!), login);
    expect(done.headers.location).toBe("/?aq-github=taken");
    const [local] = await t.db.select().from(users).where(eq(users.kind, "local"));
    expect(local).toMatchObject({ githubId: fake.user.id, login: "octo" });
    // What GitHub gave for it is taken back.
    expect(fake.revoked.length).toBeGreaterThan(0);
  });

  test("saying no on GitHub's page is said as that", async () => {
    const person = await signIn();
    const start = await post("/api/local/github/connect", person, { returnTo: "/" });
    const login = cookieOf(start, "aq_local_login")!;
    const authorize = await fake.handle(
      new Request((start.json() as { url: string }).url),
      fake.user,
      true,
    );
    const done = await back(new URL(authorize.headers.get("location")!), login);
    expect(done.headers.location).toBe("/?aq-github=cancelled");
  });

  test("the branch of an open project is asked about with its ETag; a commit of someone else's queues a check", async () => {
    const [local] = await t.db.select().from(users).where(eq(users.kind, "local"));
    const repo = fake.addRepo(fake.user, {
      name: "film",
      select: true,
      files: { "project.json": "{}" },
    });
    const installation = fake.installed.get(fake.user.id)!;
    await t.db.insert(projects).values({
      id: "p-film",
      ownerId: local!.id,
      projectId: "m-film",
      name: "片子",
    });
    await t.db.insert(projectRepos).values({
      projectId: "p-film",
      provider: "github",
      installationId: installation.id,
      repoId: repo.id,
      ownerId: fake.user.id,
      ownerLogin: fake.user.login,
      name: "film",
      branch: "main",
      private: true,
      createdHere: true,
      headSha: repo.refs.get("main")!,
    });
    const queued: ArchiveJob[] = [];
    let now = 1_000_000;
    let open = ["p-film"];
    const poller = new BranchPoller({
      db: t.db,
      app: githubApp,
      apiUrl: API,
      fetch: fake.fetch,
      log: { info() {}, warn() {}, error() {} },
      watched: () => open,
      enqueue: async (job) => void queued.push(job),
      now: () => now,
    });
    await poller.tick();
    // The commit the server left there: nothing to do.
    expect(queued).toEqual([]);
    now += 60_000;
    await poller.tick();
    expect(fake.notModified).toBe(1);
    expect(queued).toEqual([]);
    fake.commitAs(repo.id, { id: 70_000_123, login: "friend" }, { "notes.txt": "hi" });
    now += 60_000;
    await poller.tick();
    expect(queued).toEqual([{ project: "p-film", kind: "check" }]);
    // Closed: asked about a quarter of an hour later, not every minute.
    open = [];
    const asked = () => fake.calls.filter((call) => call.includes("/git/ref/")).length;
    const before = asked();
    now += 60_000;
    await poller.tick();
    expect(asked()).toBe(before);
    now += 15 * 60_000;
    await poller.tick();
    expect(asked()).toBe(before + 1);
  });

  test("disconnecting the account: the person of this machine as before, their session and projects as they are", async () => {
    const person = await signIn();
    const [local] = await t.db.select().from(users).where(eq(users.kind, "local"));
    expect(local!.githubId).toBe(fake.user.id);
    const linkBefore = await t.db.select().from(projectRepos);
    expect(linkBefore).toHaveLength(1);
    expect((await post("/api/local/github/disconnect", {})).statusCode).toBe(401);
    expect(
      (await post("/api/local/github/disconnect", { ...person, origin: "https://evil.example" }))
        .statusCode,
    ).toBe(403);
    const revokedBefore = fake.revoked.length;
    expect((await post("/api/local/github/disconnect", person)).statusCode).toBe(204);
    const [after] = await t.db.select().from(users).where(eq(users.id, local!.id));
    expect(after).toMatchObject({ kind: "local", githubId: null, login: "本机", avatarUrl: null });
    expect(
      await t.db.select().from(githubTokens).where(eq(githubTokens.userId, local!.id)),
    ).toEqual([]);
    // Taken back on GitHub too.
    expect(fake.revoked.length).toBe(revokedBefore + 1);
    // What is saved to GitHub goes on as it was: by the App's installation, which stays.
    expect(await t.db.select().from(projectRepos)).toEqual(linkBefore);
    expect(await t.db.select().from(installations)).not.toEqual([]);
    // The same session, still the person of this machine, without an account of GitHub now.
    const state = await app.inject({
      url: "/api/local/server",
      headers: { host: HOST, ...person },
    });
    expect(state.statusCode).toBe(200);
    expect((state.json() as { github: object }).github).not.toHaveProperty("connected");
    const session = await app.inject({
      url: "/api/auth/session",
      headers: { host: HOST, ...person },
    });
    expect(session.json()).toMatchObject({
      user: { id: local!.id, login: "本机" },
      app: { installed: false },
    });
    // Twice is as once.
    expect((await post("/api/local/github/disconnect", person)).statusCode).toBe(204);

    // Connected again, as the first time.
    const start = await post("/api/local/github/connect", person, { returnTo: "/" });
    const login = cookieOf(start, "aq_local_login")!;
    const authorize = await fake.handle(new Request((start.json() as { url: string }).url));
    const done = await back(new URL(authorize.headers.get("location")!), login);
    expect(done.headers.location).toBe("/?aq-github=connected");
    const [again] = await t.db.select().from(users).where(eq(users.id, local!.id));
    expect(again).toMatchObject({ githubId: fake.user.id, login: "octo" });
  });

  test("asking GitHub about the App again, and noting the address people gave it there", async () => {
    const person = await signIn();
    expect((await post("/api/local/github/check", {})).statusCode).toBe(401);
    expect((await post("/api/local/github/address", {})).statusCode).toBe(401);
    expect(
      (await post("/api/local/github/address", { ...person, origin: "https://evil.example" }))
        .statusCode,
    ).toBe(403);
    expect([checks, addressesNoted]).toEqual([0, 0]);
    expect((await post("/api/local/github/check", person)).statusCode).toBe(204);
    expect((await post("/api/local/github/address", person)).statusCode).toBe(204);
    expect([checks, addressesNoted]).toEqual([1, 1]);
  });

  test("another App: the account and what is known of the installations go, the App is put away, and the server starts again, once", async () => {
    const person = await signIn();
    const [local] = await t.db.select().from(users).where(eq(users.kind, "local"));
    expect(local!.githubId).not.toBeNull();
    expect((await post("/api/local/github/retire", {})).statusCode).toBe(401);
    expect(
      (await post("/api/local/github/retire", { ...person, origin: "https://evil.example" }))
        .statusCode,
    ).toBe(403);
    // Not while the server starts again: nothing changes.
    starting = true;
    expect((await post("/api/local/github/retire", person)).statusCode).toBe(409);
    starting = false;
    expect(retired).toBe(0);
    expect(
      (await t.db.select().from(users).where(eq(users.id, local!.id)))[0]!.githubId,
    ).not.toBeNull();

    // Its files not put away: nothing else changes either.
    const restartsBefore = restarts;
    const installedBefore = await t.db.select().from(installations);
    expect(installedBefore).not.toEqual([]);
    retireFails = true;
    expect((await post("/api/local/github/retire", person)).statusCode).toBe(500);
    retireFails = false;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(restarts).toBe(restartsBefore);
    expect((await t.db.select().from(users).where(eq(users.id, local!.id)))[0]).toMatchObject({
      githubId: fake.user.id,
      login: "octo",
    });
    expect(
      await t.db.select().from(githubTokens).where(eq(githubTokens.userId, local!.id)),
    ).not.toEqual([]);
    expect(await t.db.select().from(installations)).toEqual(installedBefore);

    const linkBefore = await t.db.select().from(projectRepos);
    const answer = await post("/api/local/github/retire", person);
    expect(answer.statusCode).toBe(200);
    expect(answer.json()).toEqual({ folder: "put-away-2026-11-29T10-20-30Z" });
    expect(retired).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(restarts).toBe(restartsBefore + 1);
    const [after] = await t.db.select().from(users).where(eq(users.id, local!.id));
    expect(after).toMatchObject({ kind: "local", githubId: null, login: "本机" });
    expect(
      await t.db.select().from(githubTokens).where(eq(githubTokens.userId, local!.id)),
    ).toEqual([]);
    expect(await t.db.select().from(installations)).toEqual([]);
    // The links of projects stay: a new App installed on the same accounts takes them on.
    expect(await t.db.select().from(projectRepos)).toEqual(linkBefore);
    // Nothing more to put away.
    expect((await post("/api/local/github/retire", person)).statusCode).toBe(404);
    expect(restarts).toBe(restartsBefore + 1);
  });
});
