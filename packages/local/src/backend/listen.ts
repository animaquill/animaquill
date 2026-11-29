import { existsSync } from "node:fs";
import { isIP } from "node:net";
import { join } from "node:path";
import { localSites } from "@animaquill/web/sites";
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
 * - the address people open (`--public-origin`), over HTTPS, unless people say plain HTTP is what
 *   they want (`--allow-http`), which is then said as it starts and in "设置 › 服务器" (for now
 *   the address can only be the one below, plain HTTP, so `--allow-http` is always needed);
 * - the master key, which the data folder has (`master.key`).
 *
 * The editor, its compositor and each scene need a site of their own, which for any address but
 * that of this computer has to be given: until that can be, the address is the editor's site on
 * this computer (`http://animaquill.localhost:<port>`).
 */

export interface ListenOptions {
  /** Where to listen: an address of this computer, `0.0.0.0` for all of them. */
  readonly address: string;
  /** The address people open: the editor's site. */
  readonly publicOrigin: string;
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
 * `AQ_ALLOW` where `--allow` is not given, and a GitHub App. `dataDir`: where the App of the
 * settings is.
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
  let origin: URL | undefined;
  if (given.publicOrigin === undefined)
    problems.push(
      `对外网址：用 --public-origin <网址> 给出大家打开的网址。这一版只能是 ${editor}（只有这台电脑上的浏览器能用，别的电脑要等之后的站点设置）。`,
    );
  else {
    try {
      origin = new URL(given.publicOrigin);
    } catch {
      problems.push(`--public-origin 不是一个网址：${given.publicOrigin}`);
    }
  }
  if (origin) {
    if (origin.protocol !== "https:" && origin.protocol !== "http:")
      problems.push(`--public-origin 要是一个网页地址，收到的是：${given.publicOrigin}`);
    else if (origin.protocol === "http:" && !given.allowHttp)
      problems.push(
        "用 http 要明确确认：http 没有加密，网络上的其他人能看到登录用的 cookie 和项目内容。确认就加上 --allow-http（这一版的对外网址只能是 http 的，所以总要加）。",
      );
    // Until the sites can be given (the compositor and each scene need one of their own).
    if (origin.origin !== editor || given.publicOrigin?.replace(/\/$/, "") !== editor)
      problems.push(
        `对外网址这一版只能是 ${editor}，只有这台电脑上的浏览器能用（编辑器、合成器和每个场景各要一个网址，别的网址和别的电脑要等之后的站点设置）。`,
      );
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

  if (problems.length > 0) return { problems };
  return {
    options: {
      address,
      publicOrigin: editor,
      http: origin!.protocol === "http:",
      allow,
      ...(githubApp && { githubApp }),
    },
  };
}
