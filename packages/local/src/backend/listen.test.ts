import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { addressesOf } from "../server.ts";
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

  test("takes plain HTTP only where people say so, and only the editor's own site for now", async () => {
    const env = { env: APP_ENV, port: PORT, dataDir: emptyDir() };
    const http = await listenProblems(given({ allowHttp: false }), env);
    expect("problems" in http && http.problems).toEqual([
      expect.stringContaining("用 http 要明确确认"),
    ]);
    const elsewhere = await listenProblems(given({ publicOrigin: "https://aq.example.com" }), env);
    expect("problems" in elsewhere && elsewhere.problems).toEqual([
      expect.stringContaining(`对外网址这一版只能是 ${EDITOR}`),
    ]);
    const path = await listenProblems(given({ publicOrigin: `${EDITOR}/p/x` }), env);
    expect("problems" in path && path.problems).toHaveLength(1);
    const otherPort = await listenProblems(
      given({ publicOrigin: "http://animaquill.localhost:80" }),
      env,
    );
    expect("problems" in otherPort && otherPort.problems).toHaveLength(1);
    expect(await listenProblems(given({ publicOrigin: `${EDITOR}/` }), env)).toHaveProperty(
      "options",
    );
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
