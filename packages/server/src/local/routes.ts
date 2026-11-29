import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { ServerParts } from "../app.ts";
import { SESSION_MS } from "../auth/accounts.ts";
import { fromThisSite } from "../auth/guard.ts";
import { readCookies } from "../auth/cookies.ts";
import { bindingOf } from "../auth/local-credentials.ts";
import { clientOf, Limits } from "../auth/limits.ts";
import { signedInWith } from "../auth/signed-in.ts";
import { describeError } from "../database.ts";
import { HOME, safeReturnTo, withGitHubOutcome } from "../auth/return-to.ts";
import { installations } from "../schema.ts";
import {
  ManifestStates,
  manifestOf,
  manifestPage,
  MANIFEST_MS,
  ORGANIZATION,
  type GitHubBack,
} from "./github.ts";
import type { OneTimeTokens } from "./tokens.ts";
import type { LoginOnGitHub } from "../github/logins.ts";
import { loginKeyOf, type Workspace, type WorkspacePerson } from "../workspace.ts";

/**
 * What the backend of `npx animaquill` answers besides the server (design O4 of AnimaQuill Cloud,
 * sections 2 and 5), as `Platform.extend`:
 *
 * - every request has to be for the editor's site, by its `Host` exactly: 421 otherwise, so that a
 *   name another site leads to this machine (DNS rebinding) reaches nothing here;
 * - `POST /api/local/session`: a one-time token from the address the browser was opened with
 *   (`OneTimeTokens`) for a session of the person of this machine, the cookie, and its key of
 *   binding (auth/local-credentials.ts) in the answer;
 * - `/api/local/admin/`: for the command line of the same user, with the admin key of
 *   `backend.json`, which only that user can read: `GET ping` (which instance this is) and
 *   `POST open` (a new token, for `npx animaquill open`), `POST export` `{dir}` (the data of the
 *   server into a folder, as `npx animaquill server export` asks while it runs). Never for a
 *   browser: any request with an `Origin` is refused, whatever else it has.
 * - `/api/local/server`: how the server of this machine stands, for "设置 › 服务器", to the person
 *   of this machine only (signed in, without an account of GitHub), see `LocalServerHooks`:
 *   `GET` (`LocalServerState`); `POST master-key` (the master key as a file, to save a copy);
 *   `POST master-key/saved` `{fingerprint}` (people said they saved it); `DELETE old/:name` (a
 *   folder of a version of PostgreSQL before). What changes, and the key, only from pages of this
 *   site.
 * - on a server of one team (`listen`, see workspace.ts): no session for a token; "the person of
 *   this machine" above is whoever runs it (`Workspace.manages`); `GET /api/local/server` gives
 *   everyone else on the list the list alone (`MemberServerState`); `POST server/workspace`
 *   `{login}` puts someone on it, once GitHub said it has that person (`{done}`: "added";
 *   "unchecked", added without asking, as GitHub could not be asked; "there"; and with 422
 *   "missing" or "notPerson", not added), `DELETE server/workspace/:key` takes them off, and their
 *   sessions with them, both only for whoever runs it.
 * - `/api/local/github/`: saving to GitHub with an App of people's own (local/github.ts), to the
 *   person of this machine: `POST manifest` `{organization?, returnTo?}` (a state in a cookie of this
 *   browser, and `go`); `GET manifest/go` (the page that posts the manifest of that state to
 *   GitHub, with a policy of its own that lets the form go there alone); `GET manifest/back` (GitHub's way back,
 *   with the code and that state: the App is made, and the server starts again with it);
 *   `POST connect` `{returnTo?}` (where to authorize the App, which comes back to the callback of
 *   signing in, auth/routes.ts, and connects the account to this person); `POST installations`
 *   (asks GitHub where the App is installed now); `POST check` (asks GitHub whether it still knows
 *   the App); `POST address` (people gave the App on GitHub the addresses of now, see
 *   `LocalGitHubState.moved`); `POST disconnect` (the account of GitHub off this person again);
 *   `POST retire` (the App put away into a folder of the data folder, and the server starts again
 *   without it, to make another).
 */

/** How the server of this machine stands, as its settings show it. */
export interface LocalServerState {
  readonly version: string;
  /** The data folder. */
  readonly dataDir: string;
  /** Its own PostgreSQL and its major version, or one people gave (`--database`). */
  readonly database: { readonly kind: "own"; readonly major: number } | { readonly kind: "given" };
  /** The master key, which seals the keys of AI services: undefined where there is none. */
  readonly masterKey?: {
    readonly path: string;
    /** A short digest of it, which says which one it is, never the key. */
    readonly fingerprint: string;
    /** People said they saved a copy of this one. */
    readonly saved: boolean;
    /** It was made as this start began, though the database was there: what was sealed is lost. */
    readonly madeAgain: boolean;
  };
  /** Folders of versions of PostgreSQL before, which an upgrade left. */
  readonly old: readonly {
    readonly name: string;
    readonly major: number;
    readonly bytes: number;
  }[];
  /** The upgrade to a new version of PostgreSQL did not go as this start began: why. */
  readonly upgradeFailed?: { readonly from: number; readonly to: number; readonly reason: string };
  /** Saving projects to GitHub, with an App of people's own, see `LocalGitHubState`. */
  readonly github?: LocalGitHubState;
  /** The list of who may, where the server is one of a team (`--listen`): see `WorkspaceState`. */
  readonly workspace?: WorkspaceState;
}

/**
 * The list of who may, on a server of one team (`npx animaquill --listen`, see workspace.ts), as
 * "设置 › 服务器" shows it, to everyone on it.
 */
export interface WorkspaceState {
  readonly people: readonly WorkspacePerson[];
  /**
   * The person of the machine it runs on, who is of it whatever the list says, with the login of
   * the account of GitHub they connected (null where none): missing where there is none yet.
   */
  readonly machine?: { readonly login: string | null };
  /** Whether the person who asks changes it: whoever runs the server, see `Workspace.manages`. */
  readonly manage: boolean;
  /** The server answers over plain HTTP, as people allowed on purpose (`--allow-http`). */
  readonly http: boolean;
  /**
   * The compositor or scenes are on the site of the editor, as browsers count sites (by
   * registrable domain): what projects run may write cookies the editor is sent, and what it sends
   * the editor counts as of the same site. Which site, and which of them are on it.
   */
  readonly sameSite?: { readonly site: string; readonly origins: readonly string[] };
  /**
   * Where GitHub comes back to after signing in, which the App needs among its callback URLs: for
   * whoever runs it, who set the App up.
   */
  readonly callback?: string;
}

/** What someone on the list who does not run the server sees of it: the list, and nothing else. */
export interface MemberServerState {
  readonly member: true;
  readonly version: string;
  readonly workspace: WorkspaceState;
}

/**
 * How saving to GitHub stands on the server of this machine: the App people made for it (local/
 * github.ts), whether the server runs with it, where it is installed, and the account of GitHub of
 * the person of this machine.
 */
export interface LocalGitHubState {
  /** The App, once made; undefined until then. */
  readonly app?: {
    readonly slug: string;
    /** The account that has the App: the person's own, or an organization. */
    readonly owner: { readonly login: string; readonly type: string };
    /** Where its settings are on GitHub. */
    readonly settingsUrl: string;
  };
  /**
   * Whether the server runs with the App: "starting" just after it was made, "failed" where the
   * server did not start again with it (`problem` says why), and "on".
   */
  readonly running: "off" | "starting" | "on" | "failed";
  readonly problem?: string;
  /** The accounts it is installed on, of what the server knows. */
  readonly installations: readonly {
    readonly account: string;
    readonly type: string;
    readonly suspended: boolean;
  }[];
  /** Where people install it, and manage its installations. */
  readonly installUrl?: string;
  /** The account of GitHub of the person of this machine, once connected. */
  readonly connected?: { readonly login: string };
  /** Where GitHub comes back to, see local/github.ts. */
  readonly back: GitHubBack;
  /** GitHub did not know the App by its own key when last asked: it was deleted there. */
  readonly missing?: boolean;
  /**
   * This computer's clock is off GitHub's by more than the App's JWTs allow (about `minutes`):
   * `known`, where they could be made by GitHub's clock and GitHub knew the App by them.
   */
  readonly clock?: { readonly minutes: number; readonly known: boolean };
  /** The data folder has an App this version cannot read (`problem` says why). */
  readonly unreadable?: boolean;
  /**
   * Where GitHub comes back to is not what the App was given on GitHub (the server runs on another
   * port than when it was made): what the App has there, and what it has to have now, as its
   * callback URL and its setup URL. GitHub sends people to the old one until they change it.
   */
  readonly moved?: { readonly registered: string; readonly current: string };
}

/** What the routes of setting up GitHub do, given by the backend of `npx animaquill`. */
export interface LocalGitHubHooks {
  /** How it stands, but what the database knows (installations, the account). */
  state(): Promise<Omit<LocalGitHubState, "installations" | "connected">>;
  /** Where GitHub comes back to. */
  readonly back: GitHubBack;
  /** GitHub's web site, where the manifest goes. */
  readonly webUrl: string;
  /**
   * The App of a manifest's code, into the data folder: "taken" where there is one already,
   * "refused" where GitHub does not take the code.
   */
  make(code: string): Promise<"made" | "taken" | "refused" | "unavailable">;
  /** Starts the API and the worker again, with the App: the database goes on as it is. */
  restart(): void;
  /** Asks GitHub again whether it knows the App, see `LocalGitHubState.missing`. */
  check(): Promise<void>;
  /** People gave the App on GitHub the addresses of now: what `moved` said is how it is now. */
  moved(): Promise<void>;
  /**
   * Puts the App away, its files into a folder of their own in the data folder, kept as they were
   * (`restart` then starts without it): "none" where there is nothing to put away, "busy" while
   * the server starts again.
   */
  retire(): Promise<{ readonly folder: string } | "none" | "busy">;
}

/** What the routes of the server's state do, given by the backend of `npx animaquill`. */
export interface LocalServerHooks {
  state(): Promise<LocalServerState>;
  /** Notes that people saved the key of this digest: false where it is not the key now. */
  keySaved(fingerprint: string): Promise<boolean>;
  /** The master key as its file has it. */
  masterKey(): Promise<string | undefined>;
  /** Takes a folder of `old` away. */
  removeOld(name: string): Promise<"removed" | "notFound">;
  /** Saving to GitHub with an App of people's own: not there unless said. */
  readonly github?: LocalGitHubHooks;
}

export interface LocalRoutesOptions {
  /** The editor's site, such as http://animaquill.localhost:7651. */
  readonly editor: string;
  readonly tokens: OneTimeTokens;
  /** The secret of the keys of binding, see `bindingSecretOf`. */
  readonly bindingSecret: Buffer;
  /** The admin key of this start, as `backend.json` has it. */
  readonly adminKey: string;
  /** The instance of this start, as `backend.json` has it. */
  readonly instance: string;
  readonly version: string;
  /**
   * What `POST /api/local/admin/open` gives the command line: the address with a new token unless
   * said; the backend of `npx animaquill` adds the page in its data folder that leads there, so
   * that the token never goes into a command line (see `open-page.ts` there).
   */
  readonly open?: (() => Promise<{ readonly url: string; readonly page?: string }>) | undefined;
  /** How the server stands, for its settings: none unless said. */
  readonly server?: LocalServerHooks | undefined;
  /**
   * The data of the server into `dir`, for `POST /api/local/admin/export`: what it says, or a
   * `string` that says why not. None unless said.
   */
  readonly exportData?:
    ((dir: string) => Promise<Readonly<Record<string, unknown>> | string>) | undefined;
  /** The states of manifests on their way to GitHub, which outlast a start of the API. */
  readonly manifests?: ManifestStates | undefined;
  /** Asks GitHub where the App is installed now, see `AuthRoutesOptions.connectOnly`. */
  readonly installations?: (() => Promise<boolean>) | undefined;
  /**
   * A server of one team (`--listen`): people sign in through GitHub, as on any site, and nobody
   * without; so no session for a token (`POST /api/local/session` is not there), and what is the
   * server's own is for whoever runs it (`Workspace.manages`), with the list for everyone on it.
   */
  readonly listen?:
    | {
        readonly workspace: Workspace;
        readonly http: boolean;
        /** Where the compositor or scenes are on the editor's site, see `WorkspaceState.sameSite`. */
        readonly sameSite?: WorkspaceState["sameSite"];
        /** Where GitHub comes back to after signing in, see `WorkspaceState.callback`. */
        readonly callback?: string | undefined;
        /**
         * What GitHub says of a login someone is put on the list by (github/logins.ts): one it does
         * not have, or not a person's, is not put on it. Not asked unless given.
         */
        readonly logins?: ((login: string) => Promise<LoginOnGitHub>) | undefined;
      }
    | undefined;
}

export const ADMIN_PREFIX = "/api/local/admin";

/** Whether an address of a connection is this computer's own: 127.0.0.0/8 or ::1, as IPv4 in IPv6 too. */
export const isLoopback = (address: string | undefined): boolean => {
  if (address === undefined) return false;
  const v4 = address.startsWith("::ffff:") ? address.slice("::ffff:".length) : address;
  return address === "::1" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(v4);
};

const digest = (text: string) => createHash("sha256").update(text).digest();

export const localRoutes =
  (options: LocalRoutesOptions) =>
  (app: FastifyInstance, parts: ServerParts): void => {
    const { editor, tokens, bindingSecret, version, instance } = options;
    const host = new URL(editor).host;
    const adminKey = digest(`Bearer ${options.adminKey}`);

    app.addHook("onRequest", async (request, reply) => {
      if (request.headers.host !== host) {
        request.log.warn({ host: request.headers.host ?? null }, "a request for another site");
        return reply.code(421).send({ error: "misdirected" });
      }
    });

    /**
     * Only the command line of this user: the admin key, and nothing a browser sends. On a team's
     * server, which other computers reach, only from this computer too: the rest of the network gets
     * 404, as for a route that is not there.
     */
    const admin = async (request: FastifyRequest, reply: FastifyReply) => {
      if (options.listen && !isLoopback(request.raw.socket.remoteAddress)) {
        request.log.warn({}, "the admin of the backend asked from the network, turned away");
        return reply.code(404).send({ error: "notFound" });
      }
      if (request.headers.origin !== undefined) {
        request.log.warn({}, "the admin of the backend asked from a page, turned away");
        return reply.code(403).send({ error: "forbidden" });
      }
      const given = digest(request.headers.authorization ?? "");
      if (!timingSafeEqual(given, adminKey)) return reply.code(401).send({ error: "unauthorized" });
    };

    const listen = options.listen;
    if (!listen)
      app.post<{ Body: { token?: unknown } }>(
        "/api/local/session",
        {
          config: { access: { none: "signing in as the person of this machine" } },
          preHandler: fromThisSite(editor),
          bodyLimit: 1024,
        },
        async (request, reply) => {
          if (!tokens.take(request.body?.token)) return reply.code(401).send({ error: "token" });
          const work = parts.accounts();
          if (!work) return reply.code(503).send({ error: "unavailable" });
          let session: string;
          try {
            session = await work.localSession(request.headers["user-agent"]);
          } catch (error) {
            request.log.error({ err: describeError(error) }, "no session for this machine");
            return reply.code(503).send({ error: "unavailable" });
          }
          return reply
            .header(
              "set-cookie",
              parts.credentials.setCookie("session", session, SESSION_MS / 1000),
            )
            .send({ binding: bindingOf(bindingSecret, session) });
        },
      );

    app.get(
      `${ADMIN_PREFIX}/ping`,
      { config: { access: { none: "the command line of this machine" } }, onRequest: admin },
      async () => ({ instance, version }),
    );

    app.post(
      `${ADMIN_PREFIX}/open`,
      {
        config: { access: { none: "the command line of this machine" } },
        onRequest: admin,
        bodyLimit: 1024,
      },
      async () => options.open?.() ?? { url: `${editor}/#aq-token=${tokens.issue()}` },
    );

    app.post<{ Body: { dir?: unknown } }>(
      `${ADMIN_PREFIX}/export`,
      {
        config: { access: { none: "the command line of this machine" } },
        onRequest: admin,
        bodyLimit: 8192,
      },
      async (request, reply) => {
        const dir = request.body?.dir;
        if (typeof dir !== "string" || dir === "" || dir.length > 4096 || dir.includes("\0"))
          return reply.code(400).send({ error: "invalid" });
        if (!options.exportData) return reply.code(404).send({ error: "notFound" });
        const done = await options.exportData(dir);
        if (typeof done === "string") return reply.code(409).send({ error: "refused", why: done });
        return done;
      },
    );

    const hooks = options.server;
    if (!hooks) return;
    const signedIn = signedInWith(
      parts.credentials,
      parts.accounts,
      () => parts.db() !== undefined,
    );
    const limit = new Limits({ perClient: 600, perOwn: 300, ceiling: 3000 }, 10 * 60_000);
    /**
     * The person of this machine, and nobody else: undefined once answered. On a server of one
     * team, whoever runs it (`Workspace.manages`), which the person of this machine is too.
     */
    const ofThisMachine = async (request: FastifyRequest, reply: FastifyReply) => {
      const user = await signedIn(request, reply, limit);
      if (!user) return undefined;
      // By who they are, not by whether GitHub is connected: the person of this machine keeps
      // this once their account of GitHub is connected too.
      if (listen ? !(await listen.workspace.manages(user)) : user.kind !== "local") {
        await reply.code(403).send({ error: "forbidden" });
        return undefined;
      }
      return user;
    };
    /** The list, as the person who asks sees it. */
    const workspaceFor = async (
      user: Parameters<Workspace["manages"]>[0],
    ): Promise<WorkspaceState | undefined> => {
      if (!listen) return undefined;
      const manage = await listen.workspace.manages(user);
      return {
        people: await listen.workspace.list(),
        ...(await listen.workspace.machine().then((machine) => machine && { machine })),
        manage,
        http: listen.http,
        ...(listen.sameSite && { sameSite: listen.sameSite }),
        ...(manage && listen.callback !== undefined && { callback: listen.callback }),
      };
    };
    const route = { config: { access: { none: "the server of this machine" } } } as const;
    const fromHere = { ...route, preHandler: fromThisSite(editor) } as const;

    /** How saving to GitHub stands, with what the database knows of it. */
    const githubState = async (person: {
      readonly githubId: number | null;
      readonly login: string;
    }): Promise<LocalGitHubState | undefined> => {
      const github = hooks.github;
      if (!github) return undefined;
      const db = parts.db();
      const installed = db
        ? await db
            .select({
              account: installations.accountLogin,
              type: installations.accountType,
              suspendedAt: installations.suspendedAt,
            })
            .from(installations)
            .orderBy(installations.accountLogin)
        : [];
      return {
        ...(await github.state()),
        installations: installed.map((each) => ({
          account: each.account,
          type: each.type,
          suspended: each.suspendedAt !== null,
        })),
        ...(person.githubId !== null && { connected: { login: person.login } }),
      };
    };

    app.get("/api/local/server", route, async (request, reply) => {
      // Everyone on the list sees the list; the rest is for whoever runs the server.
      const user = listen
        ? await signedIn(request, reply, limit)
        : await ofThisMachine(request, reply);
      if (!user) return reply;
      reply.header("cache-control", "no-store");
      const workspace = await workspaceFor(user);
      if (workspace && !workspace.manage)
        return { member: true, version, workspace } satisfies MemberServerState;
      const github = await githubState(user);
      return {
        ...(await hooks.state()),
        ...(github && { github }),
        ...(workspace && { workspace }),
      };
    });

    if (listen) {
      app.post<{ Body: { login?: unknown } | undefined }>(
        "/api/local/server/workspace",
        { ...fromHere, bodyLimit: 1024 },
        async (request, reply) => {
          const user = await ofThisMachine(request, reply);
          if (!user) return reply;
          const login = request.body?.login;
          const key = typeof login === "string" && login.length <= 64 && loginKeyOf(login);
          if (typeof login !== "string" || !key) return reply.code(400).send({ error: "invalid" });
          if (await listen.workspace.has(key)) return reply.code(200).send({ done: "there" });
          // A name GitHub does not have, as mistyped, would wait on the list for nobody.
          const found = (await listen.logins?.(login.trim().replace(/^@/, ""))) ?? {
            kind: "unknown",
          };
          if (found.kind === "missing" || found.kind === "notPerson")
            return reply.code(422).send({ done: found.kind });
          // As GitHub writes it, for showing; the same login whatever the case.
          const shown =
            found.kind === "person" && loginKeyOf(found.login) === key ? found.login : login;
          const done = await listen.workspace.add(shown, user.userId);
          if (done === "invalid") return reply.code(400).send({ error: "invalid" });
          if (done === "there") return reply.code(200).send({ done });
          request.log.info({ checked: found.kind === "person" }, "someone was put on the list");
          return reply.code(201).send({ done: found.kind === "person" ? "added" : "unchecked" });
        },
      );
      app.delete<{ Params: { key: string } }>(
        "/api/local/server/workspace/:key",
        fromHere,
        async (request, reply) => {
          if (!(await ofThisMachine(request, reply))) return reply;
          const done = await listen.workspace.remove(request.params.key);
          if (done === "notFound") return reply.code(404).send({ error: "notFound" });
          if (done === "fixed") return reply.code(409).send({ error: "fixed" });
          request.log.info({}, "someone was taken off the list, and their sessions ended");
          return reply.code(204).send();
        },
      );
    }

    app.post("/api/local/server/master-key", fromHere, async (request, reply) => {
      if (!(await ofThisMachine(request, reply))) return reply;
      const key = await hooks.masterKey();
      if (key === undefined) return reply.code(404).send({ error: "notFound" });
      request.log.info({}, "the master key was given to the person of this machine to save");
      return reply
        .header("cache-control", "no-store")
        .header("content-type", "text/plain; charset=utf-8")
        .header("x-content-type-options", "nosniff")
        .send(key);
    });

    app.post<{ Body: { fingerprint?: unknown } }>(
      "/api/local/server/master-key/saved",
      { ...fromHere, bodyLimit: 1024 },
      async (request, reply) => {
        if (!(await ofThisMachine(request, reply))) return reply;
        const fingerprint = request.body?.fingerprint;
        if (typeof fingerprint !== "string" || !/^[0-9a-f]{16}$/.test(fingerprint))
          return reply.code(400).send({ error: "invalid" });
        if (!(await hooks.keySaved(fingerprint)))
          return reply.code(409).send({ error: "otherKey" });
        return reply.code(204).send();
      },
    );

    app.delete<{ Params: { name: string } }>(
      "/api/local/server/old/:name",
      fromHere,
      async (request, reply) => {
        if (!(await ofThisMachine(request, reply))) return reply;
        const done = await hooks.removeOld(request.params.name);
        if (done === "notFound") return reply.code(404).send({ error: "notFound" });
        return reply.code(204).send();
      },
    );

    const github = hooks.github;
    const manifests = options.manifests;
    if (!github || !manifests) return;
    /** The cookie that ties a manifest's state to this browser: GitHub's way back has to bring it. */
    const MANIFEST_COOKIE = "aq_local_github";
    const manifestCookie = (value: string, seconds: number) =>
      `${MANIFEST_COOKIE}=${value}; Path=/api/local/github/; Max-Age=${seconds}; HttpOnly; SameSite=Lax`;
    const navigation = new Limits({ perClient: 30, perOwn: 30, ceiling: 300 }, 10 * 60_000);
    /**
     * Back to the editor with how it went. The cookie of the state goes only with the way back
     * that was its own: anything else (another site can send this browser here) leaves a wizard
     * that is on its way as it was.
     */
    const back = (
      reply: FastifyReply,
      returnTo: string,
      outcome: Parameters<typeof withGitHubOutcome>[1],
      ended = false,
    ) => {
      if (ended) reply.header("set-cookie", manifestCookie("", 0));
      return reply
        .header("cache-control", "no-store")
        .redirect(withGitHubOutcome(returnTo, outcome, editor), 303);
    };

    app.post<{ Body: { organization?: unknown; returnTo?: unknown } | undefined }>(
      "/api/local/github/manifest",
      { ...fromHere, bodyLimit: 4096 },
      async (request, reply) => {
        if (!(await ofThisMachine(request, reply))) return reply;
        const organization = request.body?.organization;
        if (
          organization !== undefined &&
          organization !== "" &&
          (typeof organization !== "string" || !ORGANIZATION.test(organization))
        )
          return reply.code(400).send({ error: "invalid" });
        if ((await github.state()).app) return reply.code(409).send({ error: "made" });
        const state = manifests.issue(safeReturnTo(request.body?.returnTo, editor), (issued) => {
          const made = manifestOf({
            editor,
            back: github.back,
            webUrl: github.webUrl,
            organization: organization === "" ? undefined : (organization as string | undefined),
            state: issued,
          });
          return { action: made.action, manifest: JSON.stringify(made.manifest) };
        });
        return reply
          .header("set-cookie", manifestCookie(state, MANIFEST_MS / 1000))
          .header("cache-control", "no-store")
          .send({ go: "/api/local/github/manifest/go" });
      },
    );

    // The page that posts the manifest to GitHub, for the browser whose cookie has its state.
    app.get(
      "/api/local/github/manifest/go",
      { config: { access: { none: "leaving to make the GitHub App" } } },
      async (request, reply) => {
        const form = manifests.formOf(readCookies(request.headers.cookie)[MANIFEST_COOKIE]);
        if (!form) return back(reply, HOME, "expired");
        const page = manifestPage(form, randomBytes(18).toString("base64url"), editor);
        return reply
          .header("content-type", "text/html; charset=utf-8")
          .header("content-security-policy", page.policy)
          .header("referrer-policy", "no-referrer")
          .header("x-content-type-options", "nosniff")
          .header("cache-control", "no-store")
          .send(page.html);
      },
    );

    // GitHub's way back, with the code of the manifest: a navigation of this browser, which brings
    // the cookie of its state (Lax), not its session (Strict), nor its key. The state is what says
    // it is the way back of what this person began here, once.
    app.get<{ Querystring: Record<string, unknown> }>(
      "/api/local/github/manifest/back",
      { config: { access: { none: "the way back from making the GitHub App" } } },
      async (request, reply) => {
        if (!navigation.take(clientOf(request.ip), undefined)) return back(reply, HOME, "busy");
        const cookie = readCookies(request.headers.cookie)[MANIFEST_COOKIE];
        const taken = manifests.take(request.query["state"], cookie);
        if (!taken) {
          request.log.warn({}, "a way back from making the GitHub App that is not one of ours");
          return back(reply, HOME, "expired");
        }
        const code = request.query["code"];
        if (typeof code !== "string") return back(reply, taken.returnTo, "failed", true);
        const made = await github.make(code).catch((error: unknown) => {
          request.log.error({ err: describeError(error) }, "the GitHub App was not made");
          return "unavailable" as const;
        });
        request.log.info({ made }, "back from making the GitHub App");
        // Once the browser has its answer: the API it came through stops for a moment.
        if (made === "made") {
          let once = false;
          const restart = () => {
            if (once) return;
            once = true;
            github.restart();
          };
          reply.raw.once("finish", restart);
          reply.raw.once("close", restart);
        }
        return back(
          reply,
          taken.returnTo,
          made === "made"
            ? "created"
            : made === "refused"
              ? "failed"
              : made === "taken"
                ? "taken"
                : "unavailable",
          true,
        );
      },
    );

    app.post<{ Body: { returnTo?: unknown } | undefined }>(
      "/api/local/github/connect",
      { ...fromHere, bodyLimit: 4096 },
      async (request, reply) => {
        const user = await ofThisMachine(request, reply);
        if (!user) return reply;
        const work = parts.accounts();
        if (!work?.withGitHub) return reply.code(409).send({ error: "noApp" });
        let started: Awaited<ReturnType<typeof work.startConnect>>;
        try {
          started = await work.startConnect(
            user.userId,
            safeReturnTo(request.body?.returnTo, editor),
          );
        } catch (error) {
          request.log.error({ err: describeError(error) }, "connecting GitHub could not start");
          return reply.code(503).send({ error: "unavailable" });
        }
        return reply
          .header(
            "set-cookie",
            parts.credentials.setCookie("login", started.state, started.maxAgeSeconds),
          )
          .header("cache-control", "no-store")
          .send({ url: started.url });
      },
    );

    app.post(
      "/api/local/github/disconnect",
      { ...fromHere, bodyLimit: 1024 },
      async (request, reply) => {
        const user = await ofThisMachine(request, reply);
        if (!user) return reply;
        const work = parts.accounts();
        if (!work) return reply.code(503).send({ error: "unavailable" });
        try {
          await work.disconnect(user.userId);
        } catch (error) {
          request.log.error({ err: describeError(error) }, "GitHub could not be disconnected");
          return reply.code(503).send({ error: "unavailable" });
        }
        request.log.info(
          {},
          "the account of GitHub was disconnected from the person of this machine",
        );
        return reply.code(204).send();
      },
    );

    app.post(
      "/api/local/github/check",
      { ...fromHere, bodyLimit: 1024 },
      async (request, reply) => {
        if (!(await ofThisMachine(request, reply))) return reply;
        await github.check();
        return reply.code(204).send();
      },
    );

    app.post(
      "/api/local/github/address",
      { ...fromHere, bodyLimit: 1024 },
      async (request, reply) => {
        if (!(await ofThisMachine(request, reply))) return reply;
        try {
          await github.moved();
        } catch (error) {
          request.log.error({ err: describeError(error) }, "the App's address was not noted");
          return reply.code(503).send({ error: "unavailable" });
        }
        return reply.code(204).send();
      },
    );

    // Another App in place of this one: its files are put away, kept; only once they are, what
    // only this App can use goes (the tokens of the person, what is known of its installations),
    // and the server starts again without it once the page has its answer. Where the files are not
    // put away, nothing else changes.
    app.post(
      "/api/local/github/retire",
      { ...fromHere, bodyLimit: 1024 },
      async (request, reply) => {
        const user = await ofThisMachine(request, reply);
        if (!user) return reply;
        const now = await github.state();
        if (now.running === "starting") return reply.code(409).send({ error: "busy" });
        if (!now.app && !now.unreadable) return reply.code(404).send({ error: "notFound" });
        const work = parts.accounts();
        if (!work) return reply.code(503).send({ error: "unavailable" });
        let retired: Awaited<ReturnType<LocalGitHubHooks["retire"]>>;
        try {
          retired = await github.retire();
        } catch (error) {
          request.log.error({ err: describeError(error) }, "the App was not put away");
          return reply.code(500).send({ error: "failed" });
        }
        if (retired === "busy") return reply.code(409).send({ error: "busy" });
        if (retired === "none") return reply.code(404).send({ error: "notFound" });
        request.log.info({ folder: retired.folder }, "the GitHub App was put away");
        // The server starts again without the App all the same: its files are gone. What is left
        // here of it then is what connecting again and installing the new App write over.
        await work.disconnect(user.userId, { installations: true }).catch((error: unknown) => {
          request.log.error({ err: describeError(error) }, "the App's connections were not let go");
        });
        let once = false;
        const restart = () => {
          if (once) return;
          once = true;
          github.restart();
        };
        reply.raw.once("finish", restart);
        reply.raw.once("close", restart);
        return reply.header("cache-control", "no-store").send({ folder: retired.folder });
      },
    );

    app.post(
      "/api/local/github/installations",
      { ...fromHere, bodyLimit: 1024 },
      async (request, reply) => {
        if (!(await ofThisMachine(request, reply))) return reply;
        const known = (await options.installations?.()) ?? false;
        if (!known) return reply.code(503).send({ error: "unavailable" });
        return reply.code(204).send();
      },
    );
  };
