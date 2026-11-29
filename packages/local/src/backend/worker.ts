import { existsSync } from "node:fs";
import { join } from "node:path";
import { describeConfig } from "@animaquill/server/config.ts";
import { jsonLogger, startWorker, type Worker } from "@animaquill/server/worker.ts";
import { databaseFrom } from "./run.ts";
import { MASTER_KEY_FILE, prepareDataDir } from "./data-dir.ts";
import { KEY_FILE, readGitHubApp } from "./github-app.ts";
import { githubAppOfEnvironment } from "./listen.ts";
import { backendSettings } from "./settings.ts";

/**
 * `animaquill server worker`: the worker of a backend whose API runs in a process of its own
 * (`--listen` with `--worker-apart`, as the deployment in Docker has them, see deploy/ of this
 * repository), on the same data folder and database. It takes the settings the API takes
 * (settings.ts): the GitHub App of the data folder, or of the environment; the master key the API
 * made in the data folder, which it never makes itself.
 */

export interface WorkerApartOptions {
  readonly dataDir: string;
  /** The database the API uses, as `postgres://user:password@host:port/database`. */
  readonly database: string;
  readonly version: string;
  /** The editor's site (`AQ_SITE_EDITOR`). */
  readonly editor: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly github?:
    { readonly webUrl?: string | undefined; readonly apiUrl?: string | undefined } | undefined;
}

/** What is not there for the worker to start with: in words for people. */
export class WorkerRefused extends Error {
  override name = "WorkerRefused";
}

export async function startWorkerApart(options: WorkerApartOptions): Promise<Worker> {
  const { dataDir } = options;
  if (process.platform !== "win32") process.umask(0o077);
  await prepareDataDir(dataDir);
  if (!existsSync(join(dataDir, MASTER_KEY_FILE)))
    throw new WorkerRefused(
      `数据目录 ${dataDir} 里还没有主密钥 ${MASTER_KEY_FILE}：先启动 API（它第一次启动时生成），再启动 worker。`,
    );
  const kept = await readGitHubApp(dataDir).then(
    (app) => (app && existsSync(join(dataDir, KEY_FILE)) ? app : undefined),
    () => undefined,
  );
  const config = backendSettings({
    database: databaseFrom(options.database),
    editor: options.editor,
    version: options.version,
    dataDir,
    github: options.github,
    app: kept,
    envApp: kept ? undefined : githubAppOfEnvironment(options.env).settings,
  });
  if (!config.masterKeys?.[0])
    throw new WorkerRefused(`${join(dataDir, MASTER_KEY_FILE)} 不是主密钥。`);
  const log = jsonLogger("worker");
  log.info(describeConfig(config), "starting");
  for (const problem of config.github.problems) log.warn({}, `GitHub App: ${problem}`);
  return startWorker(config, { log });
}
