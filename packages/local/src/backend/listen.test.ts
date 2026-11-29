import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { addressesOf } from "../server.ts";
import { localSites, sceneSites } from "@animaquill/web/sites";
import { githubAppOfEnvironment, listenProblems, loginsOf } from "./listen.ts";
import { APP_FILE, KEY_FILE } from "./github-app.ts";

/**
 * `npx animaquill --listen`: it does not start without each of what keeps a team's server safe,
 * and says everything that is missing at once (listen.ts).
 */

const PORT = 7651;
const EDITOR = `http://animaquill.localhost:${PORT}`;
const APP_ENV = {
  GITHUB_APP_ID: "1",
  GITHUB_APP_SLUG: "the-app",
  GITHUB_CLIENT_ID: "Iv1.x",
  GITHUB_CLIENT_SECRET: "s",
  GITHUB_APP_PRIVATE_KEY_FILE: "/k.pem",
};

const folders: string[] = [];
const emptyDir = () => {
  const dir = mkdtempSync(join(tmpdir(), "aq-listen-"));
  folders.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const given = (more: Partial<Parameters<typeof listenProblems>[0]> = {}) => ({
  address: "0.0.0.0",
  publicOrigin: EDITOR,
  allowHttp: true,
  allow: ["ada,bob"],
  ...more,
});

describe("--listen", () => {
  test("starts with everything given, the first of the list running it", async () => {
    const checked = await listenProblems(given(), {
      env: APP_ENV,
      port: PORT,
      dataDir: emptyDir(),
    });
    expect(checked).toEqual({
      options: {
        address: "0.0.0.0",
        publicOrigin: EDITOR,
        sites: localSites(PORT),
        local: true,
        http: true,
        allow: ["ada", "bob"],
        githubApp: APP_ENV,
      },
    });
  });

  test("says everything that is missing at once", async () => {
    const checked = await listenProblems(
      { address: "everywhere", publicOrigin: undefined, allowHttp: false, allow: [] },
      { env: {}, port: PORT, dataDir: emptyDir() },
    );
    expect("problems" in checked && checked.problems).toEqual([
      expect.stringContaining("--listen 要是这台电脑的一个 IP 地址"),
      expect.stringContaining("名单：用 --allow"),
      expect.stringContaining("对外网址：用 --public-origin"),
      expect.stringContaining("GitHub App：大家要用 GitHub 登录"),
    ]);
  });

  test("takes plain HTTP only where people say so, and origins only", async () => {
    const env = { env: APP_ENV, port: PORT, dataDir: emptyDir() };
    const http = await listenProblems(given({ allowHttp: false }), env);
    expect("problems" in http && http.problems).toEqual([
      expect.stringContaining("用 http 要明确确认"),
    ]);
    for (const origin of [`${EDITOR}/p/x`, `${EDITOR}?a=1`, "ftp://aq.example.com", "aq"]) {
      const wrong = await listenProblems(given({ publicOrigin: origin }), env);
      expect("problems" in wrong && wrong.problems, origin).toHaveLength(1);
    }
    expect(await listenProblems(given({ publicOrigin: `${EDITOR}/` }), env)).toHaveProperty(
      "options",
    );
  });

  const SITES = {
    AQ_SITE_COMPOSITOR: "https://sandbox.example-scenes.net",
    AQ_SITE_SCENE: "https://scene-{n}.example-scenes.net",
  };

  test("takes an address of a site of its own, over HTTPS, with the other sites given", async () => {
    const checked = await listenProblems(
      given({ publicOrigin: "https://aq.example.com/", allowHttp: false }),
      { env: { ...APP_ENV, ...SITES, TRUSTED_PROXIES: "caddy" }, port: PORT, dataDir: emptyDir() },
    );
    expect(checked).toEqual({
      options: {
        address: "0.0.0.0",
        publicOrigin: "https://aq.example.com",
        sites: {
          editor: "https://aq.example.com",
          compositor: "https://sandbox.example-scenes.net",
          scenes: sceneSites("https://scene-{n}.example-scenes.net"),
        },
        local: false,
        sameSite: undefined,
        http: false,
        allow: ["ada", "bob"],
        githubApp: APP_ENV,
        trustedProxies: "caddy",
      },
    });
    // The editor's site from the environment alone, as in Docker.
    const fromEnv = await listenProblems(given({ publicOrigin: undefined, allowHttp: false }), {
      env: { ...APP_ENV, ...SITES, AQ_SITE_EDITOR: "https://aq.example.com" },
      port: PORT,
      dataDir: emptyDir(),
    });
    expect("options" in fromEnv && fromEnv.options.publicOrigin).toBe("https://aq.example.com");
  });

  test("says which of the other sites are missing or wrong", async () => {
    const env = (more: Record<string, string>) => ({
      env: { ...APP_ENV, ...more },
      port: PORT,
      dataDir: emptyDir(),
    });
    const https = given({ publicOrigin: "https://aq.example.com", allowHttp: false });
    const none = await listenProblems(https, env({}));
    expect("problems" in none && none.problems).toEqual([
      expect.stringContaining("合成器的网址：用环境变量 AQ_SITE_COMPOSITOR"),
      expect.stringContaining("场景的网址：用环境变量 AQ_SITE_SCENE"),
    ]);
    const noNumber = await listenProblems(
      https,
      env({ ...SITES, AQ_SITE_SCENE: "https://scenes.example-scenes.net" }),
    );
    expect("problems" in noNumber && noNumber.problems).toEqual([
      expect.stringContaining("AQ_SITE_SCENE 要是一个网址，只在名字里有一个 {n}"),
    ]);
    const plain = await listenProblems(
      https,
      env({ ...SITES, AQ_SITE_COMPOSITOR: "http://sandbox.example-scenes.net" }),
    );
    expect("problems" in plain && plain.problems).toEqual([
      expect.stringContaining("合成器和场景的网址要和对外网址一样用 https"),
    ]);
    const twice = await listenProblems(
      https,
      env({ ...SITES, AQ_SITE_COMPOSITOR: "https://aq.example.com" }),
    );
    expect("problems" in twice && twice.problems).toEqual([
      expect.stringContaining("要各有一个网址"),
    ]);
    const two = await listenProblems(
      https,
      env({ ...SITES, AQ_SITE_EDITOR: "https://other.example.com" }),
    );
    expect("problems" in two && two.problems).toEqual([
      expect.stringContaining("和环境变量 AQ_SITE_EDITOR"),
    ]);
    // This computer's site has this computer's others: none are to be given.
    const local = await listenProblems(given(), env(SITES));
    expect("problems" in local && local.problems).toEqual([
      expect.stringContaining("去掉环境变量 AQ_SITE_COMPOSITOR、AQ_SITE_SCENE"),
    ]);
    // Another port of this computer's names is not this computer's site at this port.
    const otherPort = await listenProblems(
      given({ publicOrigin: "http://animaquill.localhost:80" }),
      env({}),
    );
    expect("problems" in otherPort && otherPort.problems).toHaveLength(2);
  });

  test("starts with the compositor or scenes on the editor's domain, and says so", async () => {
    const checked = await listenProblems(
      given({ publicOrigin: "https://aq.example.com", allowHttp: false }),
      {
        env: {
          ...APP_ENV,
          AQ_SITE_COMPOSITOR: "https://sandbox.example-scenes.net",
          AQ_SITE_SCENE: "https://scene-{n}.example.com",
        },
        port: PORT,
        dataDir: emptyDir(),
      },
    );
    expect("options" in checked && checked.options.sameSite).toEqual({
      site: "example.com",
      origins: sceneSites("https://scene-{n}.example.com"),
    });
  });

  test("takes only GitHub's logins, from --allow or else AQ_ALLOW", async () => {
    const dataDir = emptyDir();
    const bad = await listenProblems(given({ allow: ["ada", "-x"] }), {
      env: APP_ENV,
      port: PORT,
      dataDir,
    });
    expect("problems" in bad && bad.problems).toEqual([expect.stringContaining("“-x”")]);
    const fromEnv = await listenProblems(given({ allow: [] }), {
      env: { ...APP_ENV, AQ_ALLOW: "carol dave" },
      port: PORT,
      dataDir,
    });
    expect("options" in fromEnv && fromEnv.options.allow).toEqual(["carol", "dave"]);
    expect(loginsOf(" a, b  c,,")).toEqual(["a", "b", "c"]);
  });

  test("takes the App made in the settings, or a whole one of the environment", async () => {
    const dataDir = emptyDir();
    expect(githubAppOfEnvironment({ GITHUB_APP_ID: "1" }).missing).toEqual([
      "GITHUB_APP_SLUG",
      "GITHUB_CLIENT_ID",
      "GITHUB_CLIENT_SECRET",
      "GITHUB_APP_PRIVATE_KEY_FILE",
    ]);
    const half = await listenProblems(given(), {
      env: { GITHUB_APP_ID: "1" },
      port: PORT,
      dataDir,
    });
    expect("problems" in half && half.problems).toEqual([
      expect.stringContaining("环境变量里少了 GITHUB_APP_SLUG"),
    ]);
    writeFileSync(
      join(dataDir, APP_FILE),
      JSON.stringify({
        format: 1,
        id: 5,
        slug: "made-here",
        clientId: "Iv1.y",
        clientSecret: "z",
        webhookSecret: "",
        owner: { login: "ada", type: "User" },
        htmlUrl: "https://github.com/apps/made-here",
        origin: EDITOR,
        createdAt: new Date().toISOString(),
      }),
    );
    // Its key too, or it is not one.
    expect(await listenProblems(given(), { env: {}, port: PORT, dataDir })).toHaveProperty(
      "problems",
    );
    writeFileSync(join(dataDir, KEY_FILE), "key");
    const made = await listenProblems(given(), { env: {}, port: PORT, dataDir });
    expect("options" in made && made.options.githubApp).toBeUndefined();
  });
});

describe("the addresses listened on", () => {
  test("are the loopback ones, with the one people gave, or one that takes them in", () => {
    expect(addressesOf(undefined)).toEqual(["127.0.0.1", "::1"]);
    expect(addressesOf("0.0.0.0")).toEqual(["0.0.0.0", "::1"]);
    expect(addressesOf("::")).toEqual(["::"]);
    expect(addressesOf("192.168.1.20")).toEqual(["192.168.1.20", "127.0.0.1", "::1"]);
    expect(addressesOf("127.0.0.1")).toEqual(["127.0.0.1", "::1"]);
  });
});
