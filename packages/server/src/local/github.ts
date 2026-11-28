import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { GitHubUnavailable } from "../github/client.ts";
import { privateKeyProblem } from "../config.ts";
import { BACK_PATHS } from "./github-paths.ts";

export { BACK_PATHS };

/**
 * The GitHub App of the backend of `npx animaquill` (design O4 of AnimaQuill Cloud, 4), which
 * people make for themselves from "设置 › 服务器", by GitHub's flow of an App from a manifest
 * (https://docs.github.com/en/apps/sharing-github-apps/registering-a-github-app-from-a-manifest):
 * the page posts the manifest to GitHub (`settings/apps/new`, or an organization's), people create
 * it there, and GitHub comes back to `redirect_url` with a code, which the server turns into the
 * App's credentials (`POST /app-manifests/{code}/conversions`, within an hour) and keeps in the data
 * folder. The App is private, has no webhook (GitHub cannot reach a computer of people's own: the
 * server asks instead, see github/poll.ts), comes back after installing (`setup_url`) without asking
 * people to authorize it then, and has what saving projects to GitHub needs: making repositories
 * (administration), their files (contents), and reading them (metadata).
 *
 * Where GitHub comes back to: the editor's site itself (`http://animaquill.localhost:<port>`), or,
 * as GitHub's documentation names `http://127.0.0.1` for callbacks of programs on a computer and
 * says nothing of names under `localhost`, `http://127.0.0.1:<port>` at `BACK_PATHS`, which the
 * server of the sites only sends on, with its query as it came, to the route of the editor's site
 * (local/src/server.ts of the `animaquill` package): the API answers nothing there itself.
 */

/** Where GitHub comes back to: the editor's site, or 127.0.0.1, see the comment at the top. */
export type GitHubBack = "editor" | "loopback";

/** The addresses GitHub comes back to, for the manifest and for signing in. */
export const backAddresses = (editor: string, back: GitHubBack) => {
  const port = new URL(editor).port;
  const loopback = `http://127.0.0.1${port ? `:${port}` : ""}`;
  return back === "editor"
    ? {
        manifest: `${editor}${BACK_PATHS.manifest.to}`,
        callback: `${editor}${BACK_PATHS.callback.to}`,
      }
    : {
        manifest: `${loopback}${BACK_PATHS.manifest.at}`,
        callback: `${loopback}${BACK_PATHS.callback.at}`,
      };
};

/** A name of an organization on GitHub, as GitHub allows it. */
export const ORGANIZATION = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;

/**
 * The manifest of the App, and where the page posts it. GitHub's names of Apps are of everyone:
 * one of its own, with a few letters of chance, which people can change on the page.
 */
export const manifestOf = (options: {
  readonly editor: string;
  readonly back: GitHubBack;
  readonly webUrl: string;
  readonly organization?: string | undefined;
  readonly state: string;
}) => {
  const { editor, back, webUrl, organization, state } = options;
  const addresses = backAddresses(editor, back);
  const action = new URL(
    organization === undefined
      ? `${webUrl}/settings/apps/new`
      : `${webUrl}/organizations/${encodeURIComponent(organization)}/settings/apps/new`,
  );
  action.searchParams.set("state", state);
  return {
    action: action.href,
    manifest: {
      name: `AnimaQuill ${randomBytes(3).toString("hex")}`,
      url: "https://github.com/animaquill/animaquill",
      description: "AnimaQuill on my computer: saves my projects to GitHub.",
      // No webhook: nothing on GitHub reaches this computer. GitHub wants an address all the same.
      hook_attributes: { url: `${editor}/api/github/webhook`, active: false },
      redirect_url: addresses.manifest,
      callback_urls: [addresses.callback],
      setup_url: addresses.callback,
      setup_on_update: true,
      request_oauth_on_install: false,
      public: false,
      default_permissions: { administration: "write", contents: "write", metadata: "read" },
      default_events: [],
    },
  };
};

/** What the browser posts to GitHub: where, and the manifest as JSON. */
export interface ManifestForm {
  readonly action: string;
  readonly manifest: string;
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

/**
 * The page that posts the manifest to GitHub, as GitHub takes it, by itself (its own script, by a
 * nonce), or with its button where scripts do not run. A page of its own: the editor's policy lets
 * no form leave its site, and this one lets one go to GitHub's address alone.
 */
const formTargets = (form: ManifestForm, editor: string): string[] => {
  const targets = [new URL(form.action).origin, new URL(editor).origin];
  const back = (JSON.parse(form.manifest) as { redirect_url?: unknown }).redirect_url;
  if (typeof back === "string") targets.push(new URL(back).origin);
  return [...new Set(targets)];
};

export const manifestPage = (form: ManifestForm, nonce: string, editor: string) => ({
  policy: [
    "default-src 'none'",
    `script-src 'nonce-${nonce}'`,
    // GitHub, and the way back from it to the editor's site: browsers hold each redirect after a
    // form to this too.
    `form-action ${formTargets(form, editor).join(" ")}`,
    "style-src 'unsafe-inline'",
    // No icon to ask the server for: an empty one of its own.
    "img-src data:",
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join("; "),
  html: `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer">
<meta name="color-scheme" content="light dark"><link rel="icon" href="data:,"><title>去 GitHub 创建 App</title></head>
<body style="font: 14px system-ui, sans-serif; margin: 40px">
<form method="post" action="${escapeHtml(form.action)}">
<input type="hidden" name="manifest" value="${escapeHtml(form.manifest)}">
<p>正在去 GitHub…</p><button type="submit">去 GitHub 创建</button>
</form>
<script nonce="${nonce}">document.forms[0].submit()</script>
</body></html>
`,
});

/** How long people have from leaving for GitHub to coming back: GitHub gives an hour for it all. */
export const MANIFEST_MS = 60 * 60 * 1000;
const MOST_WAITING = 8;

const digest = (text: string) => createHash("sha256").update(text).digest();

/**
 * The states of the manifests that went to GitHub: each works once, for an hour, in the browser
 * whose cookie has it (the route checks that), and only the newest few wait. Only their digests are
 * kept, in memory: a restart of the backend ends them.
 */
export class ManifestStates {
  readonly #now: () => number;
  readonly #waiting = new Map<
    string,
    { readonly expiresAt: number; readonly returnTo: string; readonly form?: ManifestForm }
  >();

  constructor(now: () => number = Date.now) {
    this.#now = now;
  }

  /** A new state, for going back to `returnTo`, with the form that leaves for GitHub, if any. */
  issue(returnTo: string, form?: (state: string) => ManifestForm): string {
    const state = randomBytes(32).toString("base64url");
    for (const [key, entry] of this.#waiting)
      if (entry.expiresAt <= this.#now()) this.#waiting.delete(key);
    while (this.#waiting.size >= MOST_WAITING)
      this.#waiting.delete(this.#waiting.keys().next().value!);
    this.#waiting.set(digest(state).toString("base64url"), {
      expiresAt: this.#now() + MANIFEST_MS,
      returnTo,
      ...(form && { form: form(state) }),
    });
    return state;
  }

  /** The form of the state in this browser's cookie, while it waits: without using it up. */
  formOf(cookie: string | undefined): ManifestForm | undefined {
    if (cookie === undefined || !/^[A-Za-z0-9_-]{43}$/.test(cookie)) return undefined;
    const entry = this.#waiting.get(digest(cookie).toString("base64url"));
    return entry && entry.expiresAt > this.#now() ? entry.form : undefined;
  }

  /**
   * Takes the state that came back, where it is the cookie's and one that waits: where to go back
   * to, once. Undefined for anything else, which is used up all the same where it waited.
   */
  take(state: unknown, cookie: string | undefined): { readonly returnTo: string } | undefined {
    if (typeof state !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(state)) return undefined;
    const key = digest(state).toString("base64url");
    const entry = this.#waiting.get(key);
    this.#waiting.delete(key);
    if (!entry || cookie === undefined) return undefined;
    if (!timingSafeEqual(digest(state), digest(cookie))) return undefined;
    if (entry.expiresAt <= this.#now()) return undefined;
    return { returnTo: entry.returnTo };
  }
}

/** The credentials of a new App, as GitHub gives them for the code of its manifest. */
export interface GitHubAppCredentials {
  readonly id: number;
  readonly slug: string;
  readonly clientId: string;
  readonly clientSecret: string;
  readonly webhookSecret: string;
  readonly privateKey: string;
  readonly owner: { readonly login: string; readonly type: string };
  readonly htmlUrl: string;
}

/** GitHub said no to the code: used, too old, or not one. */
export class ManifestRefused extends Error {
  override name = "ManifestRefused";
}

const text = (value: unknown, pattern: RegExp): string | undefined =>
  typeof value === "string" && pattern.test(value) ? value : undefined;

/**
 * The code of a manifest, turned into the App's credentials. Rejects with ManifestRefused where
 * GitHub does not take the code, and GitHubUnavailable where it cannot be asked or says nonsense.
 * Nothing of what comes back goes into an error.
 */
export const convertManifest = async (
  code: string,
  options: { readonly apiUrl: string; readonly fetch?: typeof fetch },
): Promise<GitHubAppCredentials> => {
  if (!/^[A-Za-z0-9_-]{1,200}$/.test(code)) throw new ManifestRefused("not a code");
  let response: Response;
  try {
    response = await (options.fetch ?? fetch)(
      `${options.apiUrl}/app-manifests/${code}/conversions`,
      {
        method: "POST",
        headers: {
          "user-agent": "AnimaQuill",
          accept: "application/vnd.github+json",
          "x-github-api-version": "2022-11-28",
        },
        redirect: "manual",
        signal: AbortSignal.timeout(30_000),
      },
    );
  } catch (error) {
    throw new GitHubUnavailable(
      `POST /app-manifests/{code}/conversions: ${error instanceof Error ? error.name : "failed"}`,
    );
  }
  const body = (await response.json().catch(() => undefined)) as Record<string, any> | undefined;
  if (response.status === 404 || response.status === 422)
    throw new ManifestRefused(`GitHub answered ${response.status}`);
  if (response.status !== 201 && response.status !== 200)
    throw new GitHubUnavailable(`POST /app-manifests/{code}/conversions: ${response.status}`);
  const id = body?.id;
  const credentials = {
    slug: text(body?.slug, /^[a-z0-9][a-z0-9-]{0,99}$/),
    clientId: text(body?.client_id, /^[A-Za-z0-9._-]{1,100}$/),
    clientSecret: text(body?.client_secret, /^[A-Za-z0-9._-]{1,200}$/),
    webhookSecret: typeof body?.webhook_secret === "string" ? body.webhook_secret : "",
    privateKey: typeof body?.pem === "string" ? body.pem.trim() : undefined,
    owner: text(body?.owner?.login, /^[A-Za-z0-9-]{1,39}$/),
    htmlUrl: typeof body?.html_url === "string" ? body.html_url : "",
  };
  if (
    typeof id !== "number" ||
    !Number.isSafeInteger(id) ||
    id <= 0 ||
    !credentials.slug ||
    !credentials.clientId ||
    !credentials.clientSecret ||
    !credentials.privateKey ||
    privateKeyProblem(credentials.privateKey) !== undefined ||
    !credentials.owner
  )
    throw new GitHubUnavailable("POST /app-manifests/{code}/conversions: not an App");
  return {
    id,
    slug: credentials.slug,
    clientId: credentials.clientId,
    clientSecret: credentials.clientSecret,
    webhookSecret: credentials.webhookSecret,
    privateKey: credentials.privateKey,
    owner: {
      login: credentials.owner,
      type: typeof body?.owner?.type === "string" ? body.owner.type : "User",
    },
    htmlUrl: /^https?:\/\//.test(credentials.htmlUrl) ? credentials.htmlUrl : "",
  };
};
