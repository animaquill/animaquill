import { chmodSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { readTaskToken, TokenRefused } from "./server-link.ts";

/**
 * The token of a task of cloud AI as `animaquill mcp --task` reads it: only from a file of 600 in a
 * folder nobody else can change, never through a link.
 */
describe.skipIf(process.platform === "win32")("the token of a task", () => {
  const TOKEN = `aqt_${"A".repeat(43)}`;
  const folder = (mode = 0o700) => {
    const dir = join(mkdtempSync(join(tmpdir(), "aq-task-")), "task");
    mkdirSync(dir);
    chmodSync(dir, mode);
    return dir;
  };
  const write = (dir: string, text = TOKEN, mode = 0o600) => {
    writeFileSync(join(dir, "token"), text, { mode });
    chmodSync(join(dir, "token"), mode);
  };

  test("is read from a file of 600 in a folder of 700", async () => {
    const dir = folder();
    write(dir, `${TOKEN}\n`);
    expect(await readTaskToken(dir)).toBe(TOKEN);
  });

  test("not from a file others can read, nor a folder others can change", async () => {
    const open = folder();
    write(open, TOKEN, 0o644);
    await expect(readTaskToken(open)).rejects.toThrow(TokenRefused);
    const shared = folder(0o777);
    write(shared);
    await expect(readTaskToken(shared)).rejects.toThrow(TokenRefused);
  });

  test("not through a link, nor what is no token", async () => {
    const real = folder();
    write(real);
    const linked = folder();
    symlinkSync(join(real, "token"), join(linked, "token"));
    await expect(readTaskToken(linked)).rejects.toThrow(TokenRefused);
    const wrong = folder();
    write(wrong, "aqw_not-a-task-token");
    await expect(readTaskToken(wrong)).rejects.toThrow(TokenRefused);
    await expect(readTaskToken(join(real, "nothing"))).rejects.toThrow(TokenRefused);
  });
});
