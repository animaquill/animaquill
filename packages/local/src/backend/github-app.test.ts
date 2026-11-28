import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { ManifestRefused, type GitHubAppCredentials } from "@animaquill/server/local/github.ts";
import { AppMaker, APP_FILE, KEY_FILE, readGitHubApp } from "./github-app.ts";

/** The App of the data folder (github-app.ts): one, whole, for this user alone. */

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});
const folder = () => {
  const dir = mkdtempSync(join(tmpdir(), "aq-app-"));
  made.push(dir);
  return dir;
};
const quiet = { warn() {}, info() {} };
const credentialsOf = (n: number): GitHubAppCredentials => ({
  id: 1000 + n,
  slug: `app-${n}`,
  clientId: `Iv1.client${n}`,
  clientSecret: `secret-${n}`,
  webhookSecret: "",
  privateKey: `-----BEGIN RSA PRIVATE KEY-----\nkey-${n}\n-----END RSA PRIVATE KEY-----`,
  owner: { login: "octo", type: "User" },
  htmlUrl: "",
});

describe("making the App of the data folder", () => {
  test("two ways back at once make one App, whole; the second hears there is one", async () => {
    const dataDir = folder();
    let calls = 0;
    const maker = new AppMaker({
      dataDir,
      origin: "http://animaquill.localhost:7651",
      convert: async (code) => {
        calls += 1;
        // GitHub takes a while: the second would look while the first waits here.
        await new Promise((done) => setTimeout(done, code === "first" ? 300 : 10));
        return credentialsOf(code === "first" ? 1 : 2);
      },
      log: quiet,
    });
    const outcomes = await Promise.all([maker.make("first"), maker.make("second")]);
    expect(outcomes).toEqual(["made", "taken"]);
    // The second code was never even turned in.
    expect(calls).toBe(1);
    const app = await readGitHubApp(dataDir);
    expect(app).toMatchObject({ id: 1001, slug: "app-1", clientId: "Iv1.client1" });
    expect(readFileSync(join(dataDir, KEY_FILE), "utf8")).toContain("key-1");
    if (process.platform !== "win32")
      for (const file of [APP_FILE, KEY_FILE])
        expect(statSync(join(dataDir, file)).mode & 0o777).toBe(0o600);
  });

  test("a code GitHub does not take, or GitHub away, writes nothing, and the next one goes", async () => {
    const dataDir = folder();
    const answers: (() => Promise<GitHubAppCredentials>)[] = [
      async () => {
        throw new ManifestRefused("used");
      },
      async () => {
        throw new Error("down");
      },
      async () => credentialsOf(3),
    ];
    const maker = new AppMaker({
      dataDir,
      origin: "http://animaquill.localhost:7651",
      convert: () => answers.shift()!(),
      log: quiet,
    });
    expect(await maker.make("a")).toBe("refused");
    expect(await maker.make("b")).toBe("unavailable");
    expect(await readGitHubApp(dataDir)).toBeUndefined();
    expect(await maker.make("c")).toBe("made");
    expect((await readGitHubApp(dataDir))?.slug).toBe("app-3");
  });
});
