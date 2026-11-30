import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { buildApp } from "@animaquill/server/app.ts";
import { bindingSecretOf, localCredentials } from "@animaquill/server/auth/local-credentials.ts";
import { HOSTED_CREDENTIALS, PLAIN_HTTP_CREDENTIALS } from "@animaquill/server/auth/credentials.ts";
import { loginsOnGitHub } from "@animaquill/server/github/logins.ts";
import { Workspace, WORKSPACE, WORKSPACE_PEOPLE } from "@animaquill/server/workspace.ts";
import type { Config } from "@animaquill/server/config.ts";
import { createDatabase, MIGRATIONS, migrationsDue } from "@animaquill/server/database.ts";
import { localRoutes } from "@animaquill/server/local/routes.ts";
import { OneTimeTokens, TOKEN_MS } from "@animaquill/server/local/tokens.ts";
import { startServer } from "@animaquill/server/server.ts";
import { FileExecutor } from "@animaquill/server/ai/file-executor.ts";
import { upgradeOf } from "@animaquill/server/sync/socket.ts";
import { startWorker } from "@animaquill/server/worker.ts";
import { startLocalServer, type LocalApi, type LocalServer } from "../server.ts";
import { ADMIN_PREFIX, type LocalServerState } from "@animaquill/server/local/routes.ts";
import { masterKeyOf, passwordOf, prepareDataDir } from "./data-dir.ts";
import { exportServer, type Connection } from "./data.ts";
import {
  adminRequest,
  LOST_AFTER_MS,
  newAdminKey,
  takeLock,
  type HeldLock,
  type LockLost,
} from "./lock.ts";
import { ListenRefused, type ListenOptions } from "./listen.ts";
import { fileLogger, openLogs, type LogFiles } from "./logs.ts";
import { checkedOpening, OpenPages, type Opening } from "./open-page.ts";
import {
  findPrograms,
  folderOf,
  MAJOR,
  NoPostgres,
  Postgres,
  PostgresFailed,
  type Programs,
} from "./postgres.ts";
import { serverState } from "./server-state.ts";
import { backendSettings } from "./settings.ts";
import { Restarts, StillStopping, Stopping } from "./restarts.ts";
import {
  AppMaker,
  KEY_FILE,
  movedOf,
  noteCallback,
  readGitHubApp,
  retireGitHubApp,
  type KeptGitHubApp,
} from "./github-app.ts";
import { CLOCK_SLACK_MS, GitHubApp } from "@animaquill/server/github/app.ts";
import {
  backAddresses,
  convertManifest,
  ManifestStates,
  type GitHubBack,
} from "@animaquill/server/local/github.ts";
import type { LocalGitHubHooks } from "@animaquill/server/local/routes.ts";
import {
  madeFolders,
  settleFolders,
  upgradePostgres,
  upgradingOf,
  type UpgradeFault,
} from "./upgrade.ts";

/**
 * The backend of `npx animaquill` (design O4 of AnimaQuill Cloud): in one process the server of
 * the site (server.ts of this package), the API (`startServer`) and the worker (`startWorker`) of
 * `@animaquill/server`, and PostgreSQL as a program of its own (postgres.ts), for the person who
 * started it alone, without signing in: see `@animaquill/server`'s local/ and
 * auth/local-credentials.ts. Or, with `listen`, for a team, who sign in through GitHub, those on its
 * list (workspace.ts of `@animaquill/server`), with nothing of the way in from the terminal.
 * Projects are saved to repositories in the data folder until people
 * make a GitHub App of their own in "设置 › 服务器" (github-app.ts), with which the API and the
 * worker start again, and connect their account of GitHub: then to GitHub. What the terminal says,
 * `say` says; the rest goes to the log.
 */

export interface BackendOptions {
  readonly dataDir: string;
  readonly port: number;
  readonly version: string;
  /** The built site and the scene page, as the server of this package takes them. */
  readonly site: string;
  readonly scenePage: string;
  /** A PostgreSQL of people's own, as `postgres://user:password@host:port/database`. */
  readonly database?: string | undefined;
  readonly say: (line: string) => void;
  /**
   * For a team, which other computers reach (`--listen`, see listen.ts): people sign in through
   * GitHub, those on the list; nobody from the terminal. For the person of this computer alone
   * unless said.
   */
  readonly listen?: ListenOptions | undefined;
  /**
   * The worker runs as a process of its own (`animaquill server worker`, as a deployment in Docker
   * has it), not in this one: in this one unless said.
   */
  readonly workerApart?: boolean | undefined;
  /** What the server logs goes to the standard output, not to the data folder (Docker). */
  readonly logToStdout?: boolean | undefined;
  /** Only tests: the step after which an upgrade of PostgreSQL fails, see upgrade.ts. */
  readonly upgradeFault?: UpgradeFault | undefined;
  /**
   * GitHub, for its App: github.com unless said (a GitHub of a company, or of tests); where it comes
   * back to (127.0.0.1 unless said, see local/github.ts of `@animaquill/server`); how often the
   * branches of open projects are asked about.
   */
  readonly github?: {
    readonly webUrl?: string | undefined;
    readonly apiUrl?: string | undefined;
    readonly back?: GitHubBack | undefined;
    readonly pollMs?: number | undefined;
    /** Only tests: how GitHub is reached for the code of a manifest. */
    readonly fetch?: typeof fetch;
  };
}

/** The data folder has the database of a newer PostgreSQL than this version brings. */
export class NewerPostgres extends Error {
  override name = "NewerPostgres";
  readonly major: number;
  constructor(major: number) {
    super(`the data folder has PostgreSQL ${major}, this version brings ${MAJOR}`);
    this.major = major;
  }
}

/**
 * The data folder has only the database of a PostgreSQL before this version's, and this version has
 * not that one's programs to upgrade it with.
 */
export class OlderPostgres extends Error {
  override name = "OlderPostgres";
  readonly major: number;
  constructor(major: number) {
    super(`the data folder has PostgreSQL ${major}, which this version cannot upgrade`);
    this.major = major;
  }
}

export interface StartedBackend {
  readonly kind: "started";
  readonly server: LocalServer;
  /** A team's server: the callback URL the GitHub App has to have, where it may not have it yet. */
  readonly callback?: string | undefined;
  /** The log of this start. */
  readonly log: string;
  /**
   * What signs the browser in, once, for ten minutes: the address, and the page of the data folder
   * that leads there, which is what the browser is given (open-page.ts).
   */
  addressToOpen(): Promise<Opening>;
  /** Stops it all, within about four seconds: see `stop`. */
  stop(): Promise<void>;
  /** Stops PostgreSQL at once, as after a second Ctrl+C: it recovers as it starts again. */
  stopNow(): Promise<void>;
  /** The data of the server into `dir`, as `server export` asks through the admin routes. */
  exportData(dir: string): Promise<Readonly<Record<string, unknown>> | string>;
  /** Starts the API and the worker again, as after the GitHub App was made. */
  restartApi(): Promise<void>;
  /**
   * Once the lock of the data folder is lost (another start took it, see `LockLost`): after it
   * stopped all of it, without writing anything more, what people are to be told. Never otherwise.
   */
  readonly lost: Promise<string>;
}

/** What is said where the lock of the data folder is lost, see `StartedBackend.lost`. */
export const lostWords = (lost: LockLost): string =>
  lost.kind === "taken"
    ? `数据目录的锁被另一台电脑或容器${lost.host === undefined ? "" : `（${lost.host}）`}接走了，这个后端已经停下，没有再写数据。`
    : `数据目录的锁 ${LOST_AFTER_MS / 1000} 秒没能更新（${lost.error}），另一台电脑或容器随时可能接走它：这个后端已经停下，没有再写数据。`;

/** Between the lock and the backend it holds the folder for: what to do once it is lost. */
interface LostSignal {
  lost?: LockLost;
  handler?: (lost: LockLost) => void;
}

/** Another start of the same data folder answers: what to open of it, signed in, where it said. */
export interface RunningBackend {
  readonly kind: "running";
  /** The editor's site of that start. */
  readonly editor: string;
  /** Undefined where its answer was not one to open, see `checkedOpening`. */
  readonly opening: Opening | undefined;
}

/** The address of `--database`, as the server's settings take it. */
export function databaseFrom(address: string): Record<string, string> {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    throw new Error("--database has to be an address like postgres://user:password@host:5432/name");
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:")
    throw new Error("--database has to be an address like postgres://user:password@host:5432/name");
  const name = decodeURIComponent(url.pathname.replace(/^\//, ""));
  return {
    DATABASE_HOST: url.hostname.replace(/^\[|\]$/g, ""),
    DATABASE_PORT: url.port || "5432",
    DATABASE_NAME: name || "animaquill",
    DATABASE_USER: decodeURIComponent(url.username) || "animaquill",
    ...(url.password && { DATABASE_PASSWORD: decodeURIComponent(url.password) }),
  };
}

const MIGRATION_COUNT = (): number =>
  (
    JSON.parse(readFileSync(join(MIGRATIONS, "meta", "_journal.json"), "utf8")) as {
      entries: unknown[];
    }
  ).entries.length;

/** A page of whatever was started so far goes again, the latest first. */
type Undo = () => Promise<void>;

export async function startBackend(
  options: BackendOptions,
): Promise<StartedBackend | RunningBackend> {
  const { dataDir } = options;
  // What this process makes is its user's alone: the repositories, the files of assets, the logs.
  if (process.platform !== "win32") process.umask(0o077);
  for (const warning of (await prepareDataDir(dataDir)).warnings) options.say(warning);
  const signal: LostSignal = {};
  const lock = await takeLock(dataDir, {
    waiting: (pid) => options.say(`AnimaQuill 好像正在启动（进程 ${pid}），等它启动好…`),
    onLost: (lost) => {
      signal.lost = lost;
      signal.handler?.(lost);
    },
  });
  if ("kind" in lock) {
    const opened = await adminRequest(lock.backend, "POST", "open");
    return {
      kind: "running",
      editor: lock.backend.origin,
      opening:
        opened !== "refused" && opened.status === 200
          ? await checkedOpening(lock.backend, opened.body, dataDir)
          : undefined,
    };
  }
  const undo: Undo[] = [() => lock.release()];
  const unwind = async () => {
    for (const step of undo.toReversed()) await step().catch(() => {});
  };
  try {
    return await start(options, lock, undo, signal);
  } catch (error) {
    await unwind();
    throw error;
  }
}

async function start(
  options: BackendOptions,
  lock: HeldLock,
  undo: Undo[],
  signal: LostSignal,
): Promise<StartedBackend> {
  const { dataDir, say, version } = options;
  const logs: LogFiles = await openLogs(dataDir, { toStdout: options.logToStdout === true });
  undo.push(() => logs.close());
  const log = fileLogger(logs.stream, "animaquill");
  let api: LocalApi | undefined;
  const server = await startLocalServer({
    site: options.site,
    scenePage: options.scenePage,
    port: options.port,
    backend: () => api,
    listen: options.listen?.address,
    sites: options.listen?.sites,
  });
  undo.push(() => server.close());
  const editor = server.sites.editor;

  // The database: ours, or the one people gave.
  let postgres: Postgres | undefined;
  let database: Record<string, string>;
  let upgradeFailed: LocalServerState["upgradeFailed"];
  if (options.database === undefined) {
    const ours = await ownPostgres(options, logs.postgres, log);
    postgres = ours.postgres;
    upgradeFailed = ours.upgradeFailed;
    const left = await postgres.stopLeftOver();
    if (left !== "none") log.warn({ found: left }, "a PostgreSQL of a start before");
    if (!(await postgres.isMade())) {
      say("第一次准备数据库（几秒）…");
      await postgres.init();
    } else if ((await postgres.version()) !== postgres.major) {
      throw new PostgresFailed(
        "PG_VERSION",
        null,
        `${folderOf(postgres.major)}/ has PostgreSQL ${await postgres.version()}`,
      );
    }
    say("启动数据库…");
    const started = postgres;
    undo.push(() => started.stop(4000));
    await postgres.start();
    const { host, port, user, password, database: name } = postgres.connection();
    database = {
      DATABASE_HOST: host,
      DATABASE_PORT: String(port),
      DATABASE_NAME: name,
      DATABASE_USER: user,
      DATABASE_PASSWORD: password,
    };
  } else {
    database = databaseFrom(options.database);
    say("连接数据库…");
  }

  // What the database has, before anything writes to it: a newer version's is refused.
  const reach = {
    host: database["DATABASE_HOST"]!,
    port: Number(database["DATABASE_PORT"]),
    name: database["DATABASE_NAME"]!,
    user: database["DATABASE_USER"]!,
    password: database["DATABASE_PASSWORD"],
  };
  const check = createDatabase(reach, log, "animaquill-local");
  let due: number;
  let madeAgain = false;
  try {
    due = await migrationsDue(check.db);
    const key = await masterKeyOf(dataDir, due < MIGRATION_COUNT());
    madeAgain = key.lost;
    if (key.lost) {
      say("主密钥 master.key 不见了，已生成新的：之前存的 AI key 解不开了，之后要在设置里重新填。");
      log.warn(
        { file: key.path },
        "the master key was made again: what was sealed before cannot be opened",
      );
    }
    if (due > 0) {
      say("更新数据库结构…");
      await check.migrate();
    }
  } finally {
    await check.close().catch(() => {});
  }

  /** The settings of the server: with the App of the data folder, where people made one. */
  const settingsWith = (app: KeptGitHubApp | undefined): Config =>
    backendSettings({
      database,
      editor,
      version,
      dataDir,
      github: options.github,
      app,
      envApp: options.listen?.githubApp,
      trustedProxies: options.listen?.trustedProxies,
    });
  let githubApp: KeptGitHubApp | undefined;
  let githubProblem: string | undefined;
  /** Why `github-app.json` is there but not read: people put it away to make another. */
  let githubUnreadable: string | undefined;
  /** The App of the data folder, and why there is none where its file is not one to read. */
  const readApp = async (): Promise<KeptGitHubApp | undefined> => {
    try {
      const app = await readGitHubApp(dataDir);
      githubUnreadable = undefined;
      return app;
    } catch (error) {
      githubUnreadable = (error as Error).message;
      log.warn({ err: githubUnreadable }, "the GitHub App of the data folder is not read");
      return undefined;
    }
  };
  githubApp = await readApp();
  let config = settingsWith(githubApp);
  for (const problem of config.problems) log.info({}, `settings: ${problem}`);
  const masterKey = config.masterKeys?.[0];
  const listen = options.listen;
  if (listen) {
    // Everything a team's server needs is there, or it does not start: see listen.ts.
    const missing: string[] = [];
    if (!masterKey) missing.push(`主密钥：${join(dataDir, "master.key")} 不是主密钥。`);
    const { github } = config;
    if (
      !github.appId ||
      !github.clientId ||
      !github.clientSecret ||
      !github.privateKey ||
      github.problems.length > 0
    )
      missing.push(
        `GitHub App 用不了${github.problems.length > 0 ? `：${github.problems.join("；")}` : ""}。`,
      );
    if (missing.length > 0) throw new ListenRefused(missing);
    // The fixed part of the list, as given this time: those no longer in it are out at once.
    const fixing = createDatabase(reach, log, "animaquill-local");
    try {
      const out = await Workspace.fix(fixing.db, listen.allow);
      if (out > 0) log.info({ out }, "people no longer on the list were signed out");
    } finally {
      await fixing.close().catch(() => {});
    }
  }
  if (!masterKey) throw new Error(`${join(dataDir, "master.key")} is not a master key`);
  const bindingSecret = bindingSecretOf(masterKey.key);
  const tokens = new OneTimeTokens();
  // What a start before left of pages with tokens goes; this one's go as their tokens do.
  const pages = new OpenPages(dataDir);
  await pages.removeAll();
  undo.push(() => pages.removeAll());
  const issue = async (): Promise<{ url: string; page: string }> => {
    let page: string | undefined;
    let gone = false;
    const token = tokens.issue(() => {
      gone = true;
      if (page) void pages.remove(page);
    });
    const url = `${editor}/#aq-token=${token}`;
    page = await pages.write(url);
    const written = page;
    if (gone) await pages.remove(written);
    // Its token is too old by then, whether anybody asked for one since or not.
    setTimeout(() => void pages.remove(written), TOKEN_MS + 1000).unref();
    return { url, page: written };
  };
  const adminKey = newAdminKey();

  /** While the data is exported: no requests but the admin's, and no syncing. */
  let paused = false;
  let exporting = false;
  const connection: Connection = {
    host: database["DATABASE_HOST"]!,
    port: Number(database["DATABASE_PORT"]),
    user: database["DATABASE_USER"]!,
    password: database["DATABASE_PASSWORD"],
    database: database["DATABASE_NAME"]!,
  };
  const exportWhileRunning = async (dir: string) => {
    if (exporting) return "an export runs already";
    const run = async () => {
      exporting = true;
      paused = true;
      try {
        restarts.running?.server.closeSyncing();
        // What was on its way as it began lands first; the export is of one moment anyway.
        await new Promise((done) => setTimeout(done, 500));
        const summary = await exportServer(connection, dir, { dataDir, version });
        log.info({ tables: summary.tables, rows: summary.rows }, "the data was exported");
        return { ...summary };
      } catch (error) {
        log.warn({ err: (error as Error).message }, "the data was not exported");
        return (error as Error).message;
      } finally {
        paused = false;
        exporting = false;
      }
    };
    // Not while the API starts again: what is exported has to be of one moment.
    return restarts.export(run) ?? "the server starts again just now: try again in a moment";
  };

  // A team's server on sites of its own: GitHub comes back to the editor's site, as to any site.
  const back: GitHubBack =
    options.listen && !options.listen.local ? "editor" : (options.github?.back ?? "loopback");
  const githubBack = backAddresses(editor, back);
  /**
   * A team's server: where GitHub comes back to after signing in, which the App has to have among
   * its callback URLs, said as it starts and in "设置 › 服务器": unless the App made here has it.
   */
  const callbackToSay =
    listen && (githubApp === undefined || movedOf(githubApp, back, githubBack.callback))
      ? githubBack.callback
      : undefined;
  if (listen?.sameSite)
    log.warn(
      { site: listen.sameSite.site, origins: listen.sameSite.origins },
      "the compositor or scenes are on the site of the editor",
    );
  const manifests = new ManifestStates();
  /** "starting" while the API starts again with the App, "failed" where it did not. */
  let githubRunning: "starting" | "failed" | undefined;

  /**
   * Whether GitHub knew the App by its own key when it was last asked, and when: an App deleted on
   * GitHub, or whose key is not one of it any more, is said in its settings. Asked as their settings
   * are read, at most as often as the branches of open projects are; GitHub away leaves what it
   * said before.
   */
  let appKnown:
    { readonly at: number; readonly known: boolean; readonly skewMs: number } | undefined;
  let askingAboutApp: Promise<void> | undefined;
  const APP_CHECK_MS = options.github?.pollMs ?? 60_000;
  const askAboutApp = (): Promise<void> =>
    (askingAboutApp ??= (async () => {
      const { apiUrl, clientId, privateKey } = config.github;
      const app = githubApp;
      try {
        if (!app || clientId === undefined || privateKey === undefined) {
          appKnown = undefined;
          return;
        }
        const asking = new GitHubApp({
          apiUrl,
          issuer: clientId,
          privateKey,
          timeoutMs: 10_000,
          ...(options.github?.fetch && { fetch: options.github.fetch }),
        });
        const known = await asking.exists();
        appKnown = { at: Date.now(), known, skewMs: asking.clockSkewMs };
        if (asking.clockSkewMs !== 0)
          log.warn({ skewMs: asking.clockSkewMs }, "the clock of this computer is off GitHub's");
        if (!known) log.warn({ app: app.slug }, "GitHub does not know the App any more");
      } catch (error) {
        appKnown = {
          at: Date.now(),
          known: appKnown?.known ?? true,
          skewMs: appKnown?.skewMs ?? 0,
        };
        log.info({ err: (error as Error).message }, "GitHub was not asked about the App");
      } finally {
        askingAboutApp = undefined;
      }
    })());
  /** Waits for what GitHub says of the App, but not longer than `ms`. */
  const askAboutAppWithin = (ms: number) =>
    Promise.race([askAboutApp(), new Promise((done) => setTimeout(done, ms).unref())]);

  const maker = new AppMaker({
    dataDir,
    origin: editor,
    callbackUrl: githubBack.callback,
    convert: (code) =>
      convertManifest(code, {
        apiUrl: config.github.apiUrl,
        ...(options.github?.fetch && { fetch: options.github.fetch }),
      }),
    log,
  });
  /** What "设置 › 服务器" shows and does of the App. */
  const githubHooks: LocalGitHubHooks = {
    back,
    webUrl: config.github.webUrl,
    async state() {
      const on = config.github.privateKey !== undefined && config.github.clientId !== undefined;
      if (
        githubApp &&
        on &&
        githubRunning === undefined &&
        (appKnown === undefined || Date.now() - appKnown.at >= APP_CHECK_MS)
      )
        await askAboutAppWithin(3000);
      const app = githubApp;
      const moved = app && movedOf(app, back, githubBack.callback);
      const asked = app && on && githubRunning === undefined ? appKnown : undefined;
      // This computer's clock off GitHub's by more than the App's JWTs allow: that, not the App,
      // is what to fix, whether its JWTs could be made by GitHub's clock (`known`) or not.
      const clock =
        asked && Math.abs(asked.skewMs) > CLOCK_SLACK_MS
          ? {
              minutes: Math.max(1, Math.round(Math.abs(asked.skewMs) / 60_000)),
              known: asked.known,
            }
          : undefined;
      return {
        ...(app && {
          app: {
            slug: app.slug,
            owner: app.owner,
            settingsUrl:
              app.owner.type === "Organization"
                ? `${config.github.webUrl}/organizations/${encodeURIComponent(app.owner.login)}/settings/apps/${app.slug}`
                : `${config.github.webUrl}/settings/apps/${app.slug}`,
          },
        }),
        running: githubRunning ?? (app ? (on ? "on" : "failed") : "off"),
        ...(githubProblem !== undefined && { problem: githubProblem }),
        // An App the server does not run with, as its settings found it: why.
        ...(githubProblem === undefined &&
          app &&
          !on && {
            problem:
              config.github.problems.length > 0
                ? config.github.problems.join("; ")
                : `${KEY_FILE} is not in the data folder, or is not the App's key`,
          }),
        ...(githubUnreadable !== undefined && { unreadable: true, problem: githubUnreadable }),
        ...(app && { installUrl: `${config.github.webUrl}/apps/${app.slug}/installations/new` }),
        ...(asked?.known === false && !clock && { missing: true }),
        ...(clock && { clock }),
        ...(moved && { moved }),
        back,
      };
    },
    check: async () => {
      appKnown = undefined;
      await askAboutAppWithin(15_000);
    },
    moved: async () => {
      if (githubApp) githubApp = await noteCallback(dataDir, githubBack.callback);
    },
    retire: async () => {
      if (restarts.restarting || githubRunning === "starting") return "busy";
      const folder = await retireGitHubApp(dataDir);
      if (folder === undefined) return "none";
      githubApp = undefined;
      githubUnreadable = undefined;
      githubProblem = undefined;
      appKnown = undefined;
      githubRunning = "starting";
      log.info({ folder }, "the GitHub App was put away");
      say(`GitHub App 已撤下，原来的文件留在数据目录的 ${folder} 里。`);
      return { folder };
    },
    // One at a time: two ways back at once (two wizards) make one App, and the second hears that
    // there is one, never a key of one App beside the settings of another.
    make: async (code) => {
      const made = await maker.make(code);
      if (made === "made") {
        githubApp = await readGitHubApp(dataDir);
        githubRunning = "starting";
      }
      return made;
    },
    restart: () => void restart(),
  };
  const aiForTests =
    process.env["AQ_TEST_AI"] === "1"
      ? new FileExecutor(join(dataDir, "ai", "workrooms"), log)
      : undefined;
  // Never for a server other computers reach: its grants lie in the data folder.
  if (aiForTests && options.listen && !isLoopback(options.listen.address))
    throw new Error(
      "AQ_TEST_AI=1 is only for the browser tests on this computer, not with --listen",
    );
  if (aiForTests)
    log.warn(
      {},
      "AQ_TEST_AI=1: cloud AI for the browser tests, whose grants lie in the data folder",
    );
  /** The API and the worker, with the settings as they are now: what a restart makes again. */
  const launch = () => {
    const withGitHub =
      config.github.privateKey !== undefined && config.github.clientId !== undefined;
    const started = startServer(config, {
      // Everyone of the workspace sees every project; alone, that is the person of this machine.
      access: WORKSPACE,
      // A team signs in through GitHub, those on the list; alone, nobody does.
      ...(listen ? { people: WORKSPACE_PEOPLE } : { withoutGitHub: true, connectOnly: true }),
      githubCallbackUrl: githubBack.callback,
      ...(withGitHub && {
        withoutWebhooks: { everyMs: options.github?.pollMs },
      }),
      chatImagesIn: dataDir,
      // Only the browser tests: cloud AI whose keeper and tools the tests play themselves, with
      // the grant and the tokens as files in the data folder, see FileExecutor.
      ...(aiForTests && { aiExecutor: aiForTests }),
      build: (settings, platform) =>
        buildApp(
          settings,
          {
            ...platform,
            credentials: listen
              ? listen.http
                ? PLAIN_HTTP_CREDENTIALS
                : HOSTED_CREDENTIALS
              : localCredentials(bindingSecret),
            extend: localRoutes({
              editor,
              tokens,
              bindingSecret,
              adminKey,
              instance: lock.note.instance,
              version,
              // A team's server opens without signing in: people come through GitHub.
              open: listen ? async () => ({ url: `${editor}/` }) : issue,
              server: {
                ...serverState({
                  dataDir,
                  version,
                  major: postgres?.major,
                  madeAgain,
                  ...(upgradeFailed && { upgradeFailed }),
                  // The folder it runs on is never one of those before; this keeps it so.
                  running: (name) => postgres !== undefined && name === folderOf(postgres.major),
                }),
                // A team's server takes its App as it was made, or as the environment gives it.
                ...(!listen && { github: githubHooks }),
              },
              ...(listen && {
                listen: {
                  workspace: new Workspace(() => platform.db?.()),
                  http: listen.http,
                  ...(listen.sameSite && { sameSite: listen.sameSite }),
                  ...(callbackToSay !== undefined && { callback: callbackToSay }),
                  logins: loginsOnGitHub({
                    apiUrl: config.github.apiUrl,
                    ...(options.github?.fetch && { fetch: options.github.fetch }),
                  }),
                },
              }),
              exportData: (dir) => exportWhileRunning(dir),
              manifests,
              ...(platform.connectOnly && { installations: platform.connectOnly.installed }),
            }),
          },
          { level: "info", stream: logs.stream },
        ),
      serve: async (app) => {
        await app.ready();
        const upgrade = upgradeOf(app);
        api = {
          request: (request, response) => {
            if (paused && !request.url?.startsWith(`${ADMIN_PREFIX}/`)) {
              response.writeHead(503, {
                "content-type": "application/json; charset=utf-8",
                "retry-after": "2",
                "cache-control": "no-store",
              });
              response.end(JSON.stringify({ error: "unavailable" }));
              return;
            }
            app.routing(request, response);
          },
          upgrade: (request, socket, head) => {
            if (upgrade && !paused) upgrade(request, socket, head);
            else socket.destroy();
          },
        };
      },
    });
    const work = options.workerApart
      ? undefined
      : startWorker(config, { log: fileLogger(logs.stream, "worker") });
    return {
      server: started,
      work,
      // Both, all the way: the work they were doing finishes first (the worker's, within 10 s).
      stop: async () => {
        await Promise.allSettled([started.stop(), work?.stop()]);
      },
    };
  };
  const first = launch();
  /** What a start that did not get through stops: as when the backend stops, within 2.5 s. */
  undo.push(async () => {
    api = undefined;
    await Promise.race([first.stop(), new Promise((done) => setTimeout(done, 2500))]);
  });
  await first.server.listen();
  await lock.announce({ version, port: options.port, origin: editor, adminKey });
  await first.server.whenReady();

  /**
   * The API and the worker again, with the App the data folder has now: PostgreSQL, the sites and
   * the sessions go on. Windows find the API gone for a moment (503), and come back by themselves.
   * One at a time, never side by side with the ones before, see restarts.ts.
   */
  const restarts = new Restarts({
    first,
    launch: async () => {
      const next = launch();
      await next.server.listen();
      return next;
    },
  });
  const restart = async () => {
    githubRunning = "starting";
    try {
      const app = await readApp();
      githubApp = app;
      appKnown = undefined;
      githubProblem = undefined;
      api = undefined;
      config = settingsWith(app);
      for (const problem of config.github.problems) log.warn({}, `GitHub App: ${problem}`);
      await restarts.restart();
      await Promise.race([
        restarts.running?.server.whenReady(),
        new Promise((_, fail) =>
          setTimeout(() => fail(new Error("the API did not get ready again")), 60_000).unref(),
        ),
      ]);
      githubRunning = config.github.problems.length > 0 ? "failed" : undefined;
      if (githubRunning) githubProblem = config.github.problems.join("; ");
      log.info({ app: app?.slug ?? null }, "started again with the GitHub App");
      say(app ? `已接上 GitHub App ${app.slug}。` : "服务已重新启动。");
    } catch (error) {
      if (error instanceof Stopping) return;
      githubRunning = "failed";
      githubProblem =
        error instanceof StillStopping
          ? "the service before did not stop in time"
          : (error as Error).message;
      log.error({ err: (error as Error).message }, "the API did not start again");
    }
  };

  let stopping: Promise<void> | undefined;
  let saidLost: (words: string) => void = () => {};
  const lost = new Promise<string>((done) => {
    saidLost = done;
  });
  const started: StartedBackend = {
    kind: "started",
    lost,
    server,
    callback: callbackToSay,
    log: logs.path,
    addressToOpen: async () => {
      if (listen) return { url: `${editor}/` };
      const { url, page } = await issue();
      return { url, page: pathToFileURL(page).href };
    },
    stop() {
      stopping ??= (async () => {
        const until = Date.now() + 4000;
        // No new requests; then the WebSockets, the work behind, and PostgreSQL last.
        server.stopTaking();
        api = undefined;
        // A restart that runs starts nothing more; what runs then stops.
        await restarts.stop(2500);
        await server.close();
        if (postgres) await postgres.stop(Math.max(1000, until - Date.now()));
        await pages.removeAll().catch(() => {});
        await lock.release().catch(() => {});
        await logs.close().catch(() => {});
      })();
      return stopping;
    },
    stopNow: async () => {
      await postgres?.stopNow();
      await pages.removeAll().catch(() => {});
      await lock.release().catch(() => {});
    },
    exportData: exportWhileRunning,
    restartApi: restart,
  };
  // The lock is another start's now: nothing more is written, at once, then all of it stops.
  signal.handler = (why) => {
    api = undefined;
    paused = true;
    restarts.running?.server.closeSyncing();
    const words = lostWords(why);
    log.error(
      { lost: why },
      "the lock of the data folder was lost: stopping, writing nothing more",
    );
    void started.stop().finally(() => saidLost(words));
  };
  if (signal.lost) signal.handler(signal.lost);
  return started;
}

/**
 * The PostgreSQL of the data folder: this version's, where its folder is there or none is yet;
 * else an upgrade from the one before (upgrade.ts), and where that does not go, the one before, as
 * it was, and why.
 */
async function ownPostgres(
  options: BackendOptions,
  logFile: string,
  log: ReturnType<typeof fileLogger>,
): Promise<{ postgres: Postgres; upgradeFailed?: LocalServerState["upgradeFailed"] }> {
  const { dataDir, say } = options;
  const programs = await findPrograms();
  const ours = async (major = MAJOR, at?: Programs) =>
    new Postgres({
      programs: at ?? programs,
      dataDir,
      major,
      password: await passwordOf(dataDir, major),
      logFile,
    });
  const made = await madeFolders(dataDir);
  if (made.includes(MAJOR)) {
    const staging = new Postgres({
      programs,
      dataDir,
      folderName: upgradingOf(MAJOR),
      password: await passwordOf(dataDir),
      logFile,
    });
    const { named, kept } = await settleFolders(dataDir, staging, log);
    if (named)
      say(`旧版本的数据库留在数据目录的 ${named} 里，确认一切正常后可以在“设置 › 服务器”里删掉。`);
    for (const major of kept)
      say(
        `数据目录里除了 ${folderOf(MAJOR)}/ 还有 ${folderOf(major)}/（PostgreSQL ${major}），它不是这一版升级过来的，AnimaQuill 没有动它，用的是 ${folderOf(MAJOR)}/。要用 ${folderOf(major)}/ 里的数据，先把 ${folderOf(MAJOR)}/ 挪走再启动，会从它升级。`,
      );
    return { postgres: await ours() };
  }
  const newer = made.filter((major) => major > MAJOR);
  if (newer.length > 0) throw new NewerPostgres(newer.at(-1)!);
  const from = made.filter((major) => major < MAJOR).at(-1);
  if (from === undefined) return { postgres: await ours() };
  const before = await findPrograms(undefined, undefined, from).catch((error: unknown) => {
    if (error instanceof NoPostgres) return undefined;
    throw error;
  });
  if (!before) throw new OlderPostgres(from);
  say(`数据库要从 PostgreSQL ${from} 升级到 ${MAJOR}（只做这一次，数据多时要几分钟）…`);
  const outcome = await upgradePostgres({
    dataDir,
    from: { major: from, programs: before },
    to: { programs },
    logFile,
    version: options.version,
    log,
    ...(options.upgradeFault && { fault: options.upgradeFault }),
  });
  if (outcome.kind === "upgraded") {
    say(
      `数据库已升级到 PostgreSQL ${MAJOR}（${outcome.tables} 张表、${outcome.rows} 行，逐表核对过）。原来的留在数据目录的 ${outcome.old} 里，确认一切正常后可以在“设置 › 服务器”里删掉。`,
    );
    return { postgres: await ours() };
  }
  say(
    `数据库没能升级到 PostgreSQL ${MAJOR}，这次照旧用 ${from}，数据没有动；下次启动会再试。原因：${outcome.reason}`,
  );
  return {
    postgres: await ours(from, before),
    upgradeFailed: { from, to: MAJOR, reason: outcome.reason },
  };
}

/** Whether an address to listen at is this computer's alone. */
export const isLoopback = (address: string): boolean =>
  address === "localhost" || address === "::1" || address.startsWith("127.");
