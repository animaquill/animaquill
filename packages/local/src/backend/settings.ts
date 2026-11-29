import { join } from "node:path";
import { loadConfig, readIfThere, type Config } from "@animaquill/server/config.ts";
import { githubSettingsOf, type KeptGitHubApp } from "./github-app.ts";

/**
 * The settings of the API and the worker of the backend of `npx animaquill`, as `@animaquill/server`
 * takes them (config.ts): the same for both, whether they run in one process (run.ts) or the worker
 * in one of its own (`animaquill server worker`, worker.ts of this folder).
 */
export interface BackendSettingsOptions {
  /** The database, as the server's settings name it (`DATABASE_HOST` and the rest). */
  readonly database: Readonly<Record<string, string>>;
  /** The editor's site. */
  readonly editor: string;
  readonly version: string;
  readonly dataDir: string;
  /** GitHub, where it is not github.com (a GitHub of a company, or of tests). */
  readonly github?:
    { readonly webUrl?: string | undefined; readonly apiUrl?: string | undefined } | undefined;
  /** The GitHub App people made in "设置 › 服务器", kept in the data folder. */
  readonly app?: KeptGitHubApp | undefined;
  /** The GitHub App the environment gives, where the data folder has none (a team's, listen.ts). */
  readonly envApp?: Readonly<Record<string, string>> | undefined;
  /** The proxies in front of it (`TRUSTED_PROXIES`), a team's: none unless said. */
  readonly trustedProxies?: string | undefined;
}

export function backendSettings(options: BackendSettingsOptions): Config {
  const { database, editor, version, dataDir, github, app, envApp, trustedProxies } = options;
  const config = loadConfig(
    {
      ...database,
      PUBLIC_ORIGIN: editor,
      AQ_VERSION: version,
      AQ_DATA_DIR: dataDir,
      PLATFORM_MASTER_KEY_FILE: join(dataDir, "master.key"),
      // A computer of people's own: room for files of assets while a few GiB are free.
      LFS_MIN_FREE_GB: "2",
      // Repositories of its own stay, also once projects are saved to GitHub: what was saved
      // there before stays there.
      AQ_LOCAL_REPOS: "on",
      ...(github?.webUrl !== undefined && { GITHUB_URL: github.webUrl }),
      ...(github?.apiUrl !== undefined && { GITHUB_API_URL: github.apiUrl }),
      ...(trustedProxies !== undefined && { TRUSTED_PROXIES: trustedProxies }),
      ...(app ? githubSettingsOf(dataDir, app) : envApp),
    },
    readIfThere,
  );
  // Nothing in front of it unless people say what (a team's proxy): whoever connects is who they are.
  return trustedProxies !== undefined ? config : { ...config, trustedProxies: [] };
}
