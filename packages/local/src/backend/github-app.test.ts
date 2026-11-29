import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { ManifestRefused, type GitHubAppCredentials } from "@animaquill/server/local/github.ts";
import {
  AppMaker,
  APP_FILE,
  KEY_FILE,
  movedOf,
  noteCallback,
  readGitHubApp,
  retireGitHubApp,
  RETIRED_PREFIX,
  type KeptGitHubApp,
} from "./github-app.ts";

const CALLBACK = "http://127.0.0.1:7651/aq-github/callback";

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
      callbackUrl: CALLBACK,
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
      callbackUrl: CALLBACK,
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

describe("the App's addresses on GitHub", () => {
  test("another port than when it was made is said, with what GitHub has and what it needs now", async () => {
    const dataDir = folder();
    const maker = new AppMaker({
      dataDir,
      origin: "http://animaquill.localhost:7651",
      callbackUrl: CALLBACK,
      convert: async () => credentialsOf(1),
      log: quiet,
    });
    await maker.make("a");
    const app = (await readGitHubApp(dataDir))!;
    expect(app.callbackUrl).toBe(CALLBACK);
    expect(movedOf(app, "loopback", CALLBACK)).toBeUndefined();
    const now = "http://127.0.0.1:7652/aq-github/callback";
    expect(movedOf(app, "loopback", now)).toEqual({ registered: CALLBACK, current: now });
    // People changed it on GitHub: so it is from now on, the rest as it was.
    const noted = await noteCallback(dataDir, now);
    expect(movedOf(noted, "loopback", now)).toBeUndefined();
    expect(await readGitHubApp(dataDir)).toEqual({ ...app, callbackUrl: now });
    if (process.platform !== "win32")
      expect(statSync(join(dataDir, APP_FILE)).mode & 0o777).toBe(0o600);
  });

  test("one made before the address was kept: the address of its manifest, by the site it was made for", () => {
    const before: KeptGitHubApp = {
      format: 1,
      id: 1,
      slug: "a",
      clientId: "c",
      clientSecret: "s",
      webhookSecret: "",
      owner: { login: "octo", type: "User" },
      htmlUrl: "",
      origin: "http://animaquill.localhost:7651",
      createdAt: "",
    };
    expect(movedOf(before, "loopback", CALLBACK)).toBeUndefined();
    expect(movedOf(before, "loopback", "http://127.0.0.1:7660/aq-github/callback")).toMatchObject({
      registered: CALLBACK,
    });
    expect(
      movedOf(before, "editor", "http://animaquill.localhost:7651/api/auth/github/callback"),
    ).toBeUndefined();
  });
});

describe("putting the App away", () => {
  test("its files go into a folder of their own, as they were; none there is nothing to put away", async () => {
    const dataDir = folder();
    expect(await retireGitHubApp(dataDir)).toBeUndefined();
    const maker = new AppMaker({
      dataDir,
      origin: "http://animaquill.localhost:7651",
      callbackUrl: CALLBACK,
      convert: async () => credentialsOf(1),
      log: quiet,
    });
    await maker.make("a");
    const json = readFileSync(join(dataDir, APP_FILE), "utf8");
    const at = new Date("2026-11-29T10:20:30.456Z");
    const folderName = (await retireGitHubApp(dataDir, at))!;
    expect(folderName).toBe(`${RETIRED_PREFIX}2026-11-29T10-20-30Z`);
    expect(await readGitHubApp(dataDir)).toBeUndefined();
    expect(readdirSync(join(dataDir, folderName)).toSorted()).toEqual([APP_FILE, KEY_FILE]);
    expect(readFileSync(join(dataDir, folderName, APP_FILE), "utf8")).toBe(json);
    expect(readFileSync(join(dataDir, folderName, KEY_FILE), "utf8")).toContain("key-1");
    if (process.platform !== "win32") {
      expect(statSync(join(dataDir, folderName)).mode & 0o777).toBe(0o700);
      for (const file of [APP_FILE, KEY_FILE])
        expect(statSync(join(dataDir, folderName, file)).mode & 0o777).toBe(0o600);
    }
    // Another made, and put away within the same second: a folder of its own too.
    await maker.make("b");
    expect(await retireGitHubApp(dataDir, at)).toBe(`${RETIRED_PREFIX}2026-11-29T10-20-30Z-2`);
    expect(await maker.make("c")).toBe("made");
  });

  test("one this version cannot read, or without its key, goes all the same", async () => {
    const dataDir = folder();
    writeFileSync(join(dataDir, APP_FILE), "{ not json", { mode: 0o600 });
    await expect(readGitHubApp(dataDir)).rejects.toThrow();
    const folderName = (await retireGitHubApp(dataDir))!;
    expect(readdirSync(join(dataDir, folderName))).toEqual([APP_FILE]);
    expect(await readGitHubApp(dataDir)).toBeUndefined();
  });
});
