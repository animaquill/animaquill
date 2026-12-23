import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { posix, win32 } from "node:path";

/**
 * Where the versions before 1.0 kept projects on this computer, if it has any of theirs: a database,
 * which nothing here can read. Undefined where there is none.
 */
export function oldProjects(
  env: Readonly<Record<string, string | undefined>> = process.env,
  home = homedir(),
  platform: string = process.platform,
  exists: (path: string) => boolean = existsSync,
): string | undefined {
  const { join } = platform === "win32" ? win32 : posix;
  const folder =
    env["AQ_DATA_DIR"] ||
    (platform === "win32"
      ? join(env["LOCALAPPDATA"] || join(home, "AppData", "Local"), "AnimaQuill", "server")
      : join(home, ".animaquill", "server"));
  return exists(join(folder, "pg18")) ? folder : undefined;
}
