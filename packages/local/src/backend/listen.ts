import { existsSync } from "node:fs";
import { isIP } from "node:net";
import { join } from "node:path";
import { sameSiteAsEditor, type SameSite } from "@animaquill/web/same-site";
import { siteNamed } from "@animaquill/web/serve";
import {
  checkSites,
  localSites,
  sceneSites,
  SCENE_NUMBER,
  type Sites,
} from "@animaquill/web/sites";
import { loginKeyOf } from "@animaquill/server/workspace.ts";
import { KEY_FILE, readGitHubApp } from "./github-app.ts";

/**
 * `npx animaquill --listen <address>`: the backend for a team, which other computers reach
 * (`@animaquill/server`'s workspace.ts). Where people sign in through GitHub, and nobody without:
 * there is no way in from the terminal, as anyone on the network could take it. So it does not
 * start without each of what keeps it safe (`listenProblems`), and says all that is missing at once:
 *
 * - the list of who may (`--allow`, or `AQ_ALLOW`), the first of whom runs it;
 * - a GitHub App to sign in with: the one made in "设置 › 服务器" without `--listen`, or one the
 *   environment gives (`GITHUB_APP_ID` and the rest, as the server takes them);
 * - the address people open (`--public-origin`, or `AQ_SITE_EDITOR`), over HTTPS, unless people
 *   say plain HTTP is what they want (`--allow-http`), which is then said as it starts and in
 *   "设置 › 服务器";
 * - the master key, which the data folder has (`master.key`).
 *
 * The editor, its compositor and each scene need a site of their own. The editor's site on this
 * computer (`http://animaquill.localhost:<port>`) has them on this computer, for a team that only
 * tries it here; any other address needs the others given too: `AQ_SITE_COMPOSITOR` and
 * `AQ_SITE_SCENE` (with `{n}` in its name, see `sceneSites`), which people reach through a proxy of
 * their own (TLS, see deploy/ of this repository) or straight at the port. Where the compositor or
 * a scene is on the editor's site (`sameSiteAsEditor`), it starts, and says so wherever it can.
 * GitHub comes back to the editor's site itself then (`<site>/api/auth/github/callback`), which
 * the App has to have among its callback URLs, as it is told.
 */

export interface ListenOptions {
  /** Where to listen: an address of this computer, `0.0.0.0` for all of them. */
  readonly address: string;
  /** The address people open: the editor's site. */
  readonly publicOrigin: string;
  /** Every site, the editor's first: those of this computer, or those given. */
  readonly sites: Sites;
  /** The sites are this computer's (`localSites`), at the port it listens at. */
  readonly local: boolean;
  /** The compositor or scenes on the editor's site, as browsers count sites: said, not refused. */
  readonly sameSite?: SameSite | undefined;
  /** The proxies in front of it, whose `X-Forwarded-For` counts (`TRUSTED_PROXIES`): none unless said. */
  readonly trustedProxies?: string | undefined;
  /** Plain HTTP, which people allowed on purpose. */
  readonly http: boolean;
  /** Who may, by their logins on GitHub, in order: the first runs it. */
  readonly allow: readonly string[];
  /** The GitHub App as the environment gives it, where the data folder has none. */
  readonly githubApp?: Readonly<Record<string, string>> | undefined;
}

/** `--listen` without what it needs: each, as people are told. */
export class ListenRefused extends Error {
  override name = "ListenRefused";
  readonly missing: readonly string[];
  constructor(missing: readonly string[]) {
    super(`--listen needs more: ${missing.join("; ")}`);
    this.missing = missing;
  }
}

/** What of the environment is a GitHub App, as the server's settings take one. */
const APP_SETTINGS = [
  "GITHUB_APP_ID",
  "GITHUB_APP_SLUG",
  "GITHUB_CLIENT_ID",
  "GITHUB_CLIENT_SECRET",
  "GITHUB_WEBHOOK_SECRET",
  "GITHUB_APP_PRIVATE_KEY",
  "GITHUB_APP_PRIVATE_KEY_FILE",
] as const;

/** The GitHub App of the environment, where it gives one whole: undefined where it gives none. */
export function githubAppOfEnvironment(env: Readonly<Record<string, string | undefined>>): {
  readonly settings?: Record<string, string>;
  readonly missing: readonly string[];
} {
  const settings: Record<string, string> = {};
  for (const name of APP_SETTINGS) {
    const value = env[name];
    if (value !== undefined && value !== "") settings[name] = value;
  }
  if (Object.keys(settings).length === 0) return { missing: [] };
  const missing = ["GITHUB_APP_ID", "GITHUB_APP_SLUG", "GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET"]
    .filter((name) => settings[name] === undefined)
    .concat(
      settings["GITHUB_APP_PRIVATE_KEY"] === undefined &&
        settings["GITHUB_APP_PRIVATE_KEY_FILE"] === undefined
        ? ["GITHUB_APP_PRIVATE_KEY_FILE"]
        : [],
    );
  return missing.length > 0 ? { missing } : { settings, missing };
}

/** The logins of `--allow` (or `AQ_ALLOW`): separated by commas or spaces. */
export const loginsOf = (text: string | undefined): string[] =>
  (text ?? "")
    .split(/[\s,]+/)
    .map((each) => each.trim())
    .filter((each) => each !== "");

export interface GivenListen {
  readonly address: string;
  readonly publicOrigin: string | undefined;
  readonly allowHttp: boolean;
  /** `--allow`, each as given (several, or separated by commas). */
  readonly allow: readonly string[];
}

/**
 * What `--listen` is given, checked: the options, or every problem, in words for people. `env`:
 * `AQ_ALLOW` where `--allow` is not given, `AQ_SITE_EDITOR` where `--public-origin` is not, the
 * other sites (`AQ_SITE_COMPOSITOR`, `AQ_SITE_SCENE`), `TRUSTED_PROXIES`, and a GitHub App.
 * `dataDir`: where the App of the settings is.
 */
export async function listenProblems(
  given: GivenListen,
  {
    env,
    port,
    dataDir,
  }: {
    readonly env: Readonly<Record<string, string | undefined>>;
    readonly port: number;
    readonly dataDir: string;
  },
): Promise<{ readonly options: ListenOptions } | { readonly problems: readonly string[] }> {
  const problems: string[] = [];
  const address = given.address.trim();
  if (isIP(address) === 0)
    problems.push(
      `--listen 要是这台电脑的一个 IP 地址，比如 0.0.0.0（所有网卡）或 192.168.1.20，收到的是：${given.address}`,
    );

  const allow = given.allow.length > 0 ? given.allow.flatMap(loginsOf) : loginsOf(env["AQ_ALLOW"]);
  if (allow.length === 0)
    problems.push(
      "名单：用 --allow <GitHub 用户名>,<GitHub 用户名>… 给出能登录的人（第一个是部署的人，只有他能在“设置 › 服务器”里加人、删人），也可以用环境变量 AQ_ALLOW。",
    );
  for (const login of allow)
    if (!loginKeyOf(login)) problems.push(`名单里的“${login}”不是 GitHub 用户名。`);

  const editor = localSites(port).editor;
  const publicOrigin = given.publicOrigin ?? (env["AQ_SITE_EDITOR"] || undefined);
  let origin: URL | undefined;
  if (publicOrigin === undefined)
    problems.push(
      `对外网址：用 --public-origin <网址>（或环境变量 AQ_SITE_EDITOR）给出大家打开的网址，比如 https://animaquill.example.com。只在这台电脑上试用时可以是 ${editor}。`,
    );
  else
    origin = originOf(
      publicOrigin,
      given.publicOrigin !== undefined ? "--public-origin" : "AQ_SITE_EDITOR",
      problems,
    );
  if (
    given.publicOrigin !== undefined &&
    env["AQ_SITE_EDITOR"] &&
    origin &&
    originOf(env["AQ_SITE_EDITOR"], "AQ_SITE_EDITOR", [])?.origin !== origin.origin
  )
    problems.push(
      `--public-origin（${given.publicOrigin}）和环境变量 AQ_SITE_EDITOR（${env["AQ_SITE_EDITOR"]}）不一样：只给一个，或者给成一样的。`,
    );
  if (origin && origin.protocol === "http:" && !given.allowHttp)
    problems.push(
      "用 http 要明确确认：http 没有加密，网络上的其他人能看到登录用的 cookie 和项目内容。确认就加上 --allow-http；给别的电脑用请用 https 的网址。",
    );

  // The other sites: this computer's with its own, else as given.
  let sites: Sites | undefined;
  const local = origin?.origin === editor;
  const compositorGiven = env["AQ_SITE_COMPOSITOR"] || undefined;
  const sceneGiven = env["AQ_SITE_SCENE"] || undefined;
  if (origin && local) {
    if (compositorGiven !== undefined || sceneGiven !== undefined)
      problems.push(
        `对外网址是这台电脑上的 ${editor} 时，合成器和场景也用这台电脑上的网址：去掉环境变量 AQ_SITE_COMPOSITOR、AQ_SITE_SCENE。`,
      );
    else sites = localSites(port);
  } else if (origin) {
    const scheme = origin.protocol;
    const example = (name: string) => `${scheme}//${name}.example.net`;
    let compositor: string | undefined;
    if (compositorGiven === undefined)
      problems.push(
        `合成器的网址：用环境变量 AQ_SITE_COMPOSITOR 给出，比如 ${example("animaquill-sandbox")}。它要是一个单独的网址，最好用和编辑器不同的域名（项目里的代码在那里运行）。`,
      );
    else compositor = originOf(compositorGiven, "AQ_SITE_COMPOSITOR", problems)?.origin;
    let scenes: string[] | undefined;
    if (sceneGiven === undefined)
      problems.push(
        `场景的网址：用环境变量 AQ_SITE_SCENE 给出，名字里带 ${SCENE_NUMBER}，比如 ${example(`scene-${SCENE_NUMBER}`)}：会用 0 到 7 这 8 个网址，每个场景各在一个网址上运行。`,
      );
    else {
      try {
        scenes = sceneSites(sceneGiven.replace(/\/$/, ""));
      } catch {
        problems.push(
          `AQ_SITE_SCENE 要是一个网址，只在名字里有一个 ${SCENE_NUMBER}，比如 ${example(`scene-${SCENE_NUMBER}`)}，收到的是：${sceneGiven}`,
        );
      }
    }
    if (compositor !== undefined && scenes !== undefined) {
      const all = { editor: origin.origin, compositor, scenes };
      const wrongScheme = [compositor, ...scenes].some((site) => new URL(site).protocol !== scheme);
      if (wrongScheme)
        problems.push(
          `合成器和场景的网址要和对外网址一样用 ${scheme.replace(":", "")}（https 的页面里放不了 http 的网页）。`,
        );
      else if (!separate(all))
        problems.push(
          "编辑器、合成器和每个场景要各有一个网址（名字或者端口不同），现在有重复的：项目里的代码会碰到编辑器存的东西。",
        );
      else sites = all;
    }
  }
  let githubApp: Record<string, string> | undefined;
  const ofSettings = await readGitHubApp(dataDir).then(
    (app) => (app && existsSync(join(dataDir, KEY_FILE)) ? app : undefined),
    () => undefined,
  );
  if (!ofSettings) {
    const fromEnv = githubAppOfEnvironment(env);
    if (fromEnv.settings) githubApp = fromEnv.settings;
    else
      problems.push(
        fromEnv.missing.length > 0
          ? `GitHub App：环境变量里少了 ${fromEnv.missing.join("、")}。`
          : "GitHub App：大家要用 GitHub 登录。先不带 --listen 启动一次，在“设置 › 服务器”里建好 GitHub App；或者用环境变量 GITHUB_APP_ID、GITHUB_APP_SLUG、GITHUB_CLIENT_ID、GITHUB_CLIENT_SECRET、GITHUB_APP_PRIVATE_KEY_FILE 给出一个。",
      );
  }

  if (problems.length > 0 || !sites) return { problems };
  const trustedProxies = env["TRUSTED_PROXIES"] || undefined;
  return {
    options: {
      address,
      publicOrigin: sites.editor,
      sites,
      local,
      ...(!local && { sameSite: sameSiteAsEditor(sites) }),
      http: origin!.protocol === "http:",
      allow,
      ...(githubApp && { githubApp }),
      ...(trustedProxies !== undefined && { trustedProxies }),
    },
  };
}

/** A site as people give it: an origin, with a `/` at the end or not; problems said in words. */
function originOf(text: string, name: string, problems: string[]): URL | undefined {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    problems.push(`${name} 不是一个网址：${text}`);
    return undefined;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    problems.push(`${name} 要是 https:// 或 http:// 开头的网址，收到的是：${text}`);
    return undefined;
  }
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/" ||
    /[?#]/.test(text)
  ) {
    problems.push(
      `${name} 只要协议和域名（和端口），不带路径，比如 https://animaquill.example.com，收到的是：${text}`,
    );
    return undefined;
  }
  return url;
}

/** Sites that are each one of their own, as the server tells them apart (`siteNamed`). */
function separate(sites: Sites): boolean {
  try {
    checkSites(sites);
  } catch {
    return false;
  }
  const all = [sites.editor, sites.compositor, ...sites.scenes];
  return all.every((site, index) => {
    const named = siteNamed(new URL(site).host, sites);
    return named === (index === 0 ? "editor" : index === 1 ? "compositor" : "scene");
  });
}
