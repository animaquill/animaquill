import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { GitHubAppCredentials } from "@animaquill/server/local/github.ts";
import { writePrivate } from "./data-dir.ts";

/**
 * The GitHub App people made for the backend of `npx animaquill` from "设置 › 服务器" (design O4 of
 * AnimaQuill Cloud, 4; local/github.ts of `@animaquill/server`), in the data folder, for its user
 * alone (600): its private key in `github-app.pem`, and the rest in `github-app.json`, written last,
 * which is what says there is one. As the server's settings take them (`githubSettingsOf`).
 */

export const APP_FILE = "github-app.json";
export const KEY_FILE = "github-app.pem";

export interface KeptGitHubApp {
  readonly format: 1;
  readonly id: number;
  readonly slug: string;
  readonly clientId: string;
  readonly clientSecret: string;
  readonly webhookSecret: string;
  readonly owner: { readonly login: string; readonly type: string };
  readonly htmlUrl: string;
  /** The editor's site it was made for: its addresses on GitHub lead there. */
  readonly origin: string;
  readonly createdAt: string;
}

/** `github-app.json` is there, but not one this version reads. */
export class BrokenApp extends Error {
  override name = "BrokenApp";
}

const isText = (value: unknown): value is string => typeof value === "string" && value !== "";

/** The App of the data folder, or undefined where none was made. */
export async function readGitHubApp(dataDir: string): Promise<KeptGitHubApp | undefined> {
  let text: string;
  try {
    text = await readFile(join(dataDir, APP_FILE), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
  let kept: Partial<KeptGitHubApp>;
  try {
    kept = JSON.parse(text) as Partial<KeptGitHubApp>;
  } catch {
    throw new BrokenApp(`${APP_FILE} is not JSON`);
  }
  if (
    kept.format !== 1 ||
    typeof kept.id !== "number" ||
    !isText(kept.slug) ||
    !isText(kept.clientId) ||
    !isText(kept.clientSecret) ||
    typeof kept.webhookSecret !== "string" ||
    !isText(kept.owner?.login) ||
    !isText(kept.origin)
  )
    throw new BrokenApp(`${APP_FILE} is not an App this version knows`);
  return kept as KeptGitHubApp;
}

/**
 * Keeps a new App: "taken" where the data folder has one already, which is never written over.
 * The key first, the rest after, both for this user alone and whole or not at all.
 */
export async function writeGitHubApp(
  dataDir: string,
  credentials: GitHubAppCredentials,
  origin: string,
  now = new Date(),
): Promise<"written" | "taken"> {
  if ((await readGitHubApp(dataDir).catch(() => "broken")) !== undefined) return "taken";
  await writePrivate(join(dataDir, KEY_FILE), `${credentials.privateKey}\n`);
  const kept: KeptGitHubApp = {
    format: 1,
    id: credentials.id,
    slug: credentials.slug,
    clientId: credentials.clientId,
    clientSecret: credentials.clientSecret,
    webhookSecret: credentials.webhookSecret,
    owner: credentials.owner,
    htmlUrl: credentials.htmlUrl,
    origin,
    createdAt: now.toISOString(),
  };
  await writePrivate(join(dataDir, APP_FILE), `${JSON.stringify(kept, null, 2)}\n`);
  return "written";
}

/** The settings of the server for the App, as its environment would have them. */
export const githubSettingsOf = (dataDir: string, app: KeptGitHubApp): Record<string, string> => ({
  GITHUB_APP_ID: String(app.id),
  GITHUB_APP_SLUG: app.slug,
  GITHUB_CLIENT_ID: app.clientId,
  GITHUB_CLIENT_SECRET: app.clientSecret,
  ...(app.webhookSecret !== "" && { GITHUB_WEBHOOK_SECRET: app.webhookSecret }),
  GITHUB_APP_PRIVATE_KEY_FILE: join(dataDir, KEY_FILE),
});
