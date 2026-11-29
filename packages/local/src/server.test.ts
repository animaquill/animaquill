import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scenePolicyHeader } from "@animaquill/scene/policy";
import { compositorPolicy, editorPolicy, localSites } from "@animaquill/web/sites";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  PortInUse,
  destinationOf,
  isLocal,
  localHandler,
  pathOf,
  startLocalServer,
} from "./server.ts";

const PORT = 7651;
const sites = localSites(PORT);
const TEMPLATE = '<!doctype html><html data-editors="[]"><title>Scene</title></html>';

describe("destinationOf", () => {
  test("knows each site by its name and port", () => {
    expect(destinationOf("animaquill.localhost:7651", sites)).toEqual({ site: "editor" });
    expect(destinationOf("animaquill-sandbox.localhost:7651", sites)).toEqual({
      site: "compositor",
    });
    for (let index = 0; index < 8; index++) {
      expect(destinationOf(`animaquill-scene-${index}.localhost:7651`, sites)).toEqual({
        site: "scene",
      });
    }
  });

  test("takes this computer by another name to the editor", () => {
    for (const host of ["localhost:7651", "127.0.0.1:7651", "[::1]:7651"]) {
      expect(destinationOf(host, sites)).toEqual({ site: "loopback" });
    }
  });

  test("answers no other name, and no other port", () => {
    for (const host of [
      undefined,
      "",
      "evil.example:7651",
      "animaquill.localhost.evil.example:7651",
      "animaquill.localhost:7652",
      "animaquill.localhost",
      "localhost:80",
      "animaquill-scene-8.localhost:7651",
      "animaquill.localhost:7651/x",
      "user@animaquill.localhost:7651",
    ]) {
      expect(destinationOf(host, sites), String(host)).toBeUndefined();
    }
  });

  test("works on the port of http, where the origin has none", () => {
    const plain = localSites(80);
    expect(destinationOf("animaquill.localhost", plain)).toEqual({ site: "editor" });
    expect(destinationOf("localhost", plain)).toEqual({ site: "loopback" });
  });
});

describe("destinationOf, with sites of a team's own", () => {
  const given = {
    editor: "https://animaquill.example.com",
    compositor: "https://sandbox.example-scenes.net",
    scenes: ["https://scene-0.example-scenes.net"],
  };

  test("knows each by its name, and leads none of this computer's names anywhere", () => {
    expect(destinationOf("animaquill.example.com", given)).toEqual({ site: "editor" });
    expect(destinationOf("scene-0.example-scenes.net", given)).toEqual({ site: "scene" });
    for (const host of ["localhost:7651", "127.0.0.1:7651", "[::1]:7651", "localhost", "127.0.0.1"])
      expect(destinationOf(host, given), host).toBeUndefined();
    expect(isLocal(given)).toBe(false);
    expect(isLocal(localSites(7651))).toBe(true);
  });
});

describe("pathOf", () => {
  test("takes plain paths", () => {
    expect(pathOf("/")).toBe("/");
    expect(pathOf("/assets/a.js?x=1")).toBe("/assets/a.js");
    expect(pathOf("/%E5%9B%BE.png")).toBe("/图.png");
  });

  test("refuses what could leave the site", () => {
    for (const url of [
      undefined,
      "",
      "x",
      "/a/%2e%2e%2f..%2fb",
      "/a%2F..%2F..%2Fb",
      "/a%00",
      "/a%5c..%5cb",
      "/%",
    ]) {
      expect(pathOf(url), String(url)).toBeUndefined();
    }
  });
});

describe("the server", () => {
  let folder: string;
  let server: Server;
  let port: number;

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "animaquill-local-"));
    const site = join(folder, "site");
    mkdirSync(join(site, "assets"), { recursive: true });
    writeFileSync(join(site, "index.html"), "<!doctype html><title>AnimaQuill</title>");
    writeFileSync(join(site, "compositor.html"), "<!doctype html><title>合成器</title>");
    writeFileSync(join(site, "manifest.webmanifest"), "{}");
    writeFileSync(join(site, "assets", "index-abc.js"), "export {};");
    writeFileSync(join(site, "assets", "index-abc.js.map"), "{}");
    writeFileSync(join(folder, "secret.txt"), "secret");
    server = createServer(localHandler({ site, scenePage: TEMPLATE, port: PORT }));
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise((done) => server.close(done));
    rmSync(folder, { recursive: true, force: true });
  });

  /** A request as the browser makes it for a site, which all lead to this one server. */
  const get = (host: string, path: string, method = "GET") =>
    new Promise<{ status: number; headers: Record<string, unknown>; body: string }>(
      (done, fail) => {
        const sent = request(
          { host: "127.0.0.1", port, path, method, headers: { host } },
          (response) => {
            let body = "";
            response.setEncoding("utf8");
            response.on("data", (part: string) => (body += part));
            response.on("end", () =>
              done({ status: response.statusCode ?? 0, headers: response.headers, body }),
            );
          },
        );
        sent.on("error", fail);
        sent.end();
      },
    );

  const EDITOR = "animaquill.localhost:7651";
  const COMPOSITOR = "animaquill-sandbox.localhost:7651";
  const SCENE = "animaquill-scene-5.localhost:7651";

  test("the editor has its page, with its policy", async () => {
    const { status, headers, body } = await get(EDITOR, "/");
    expect(status).toBe(200);
    expect(body).toContain("<title>AnimaQuill</title>");
    expect(headers["content-type"]).toBe("text/html; charset=utf-8");
    expect(headers["content-security-policy"]).toBe(editorPolicy(sites));
    expect(headers["content-security-policy"]).toContain(
      "frame-src http://animaquill-sandbox.localhost:7651;",
    );
    expect(headers["cache-control"]).toBe("no-cache");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["access-control-allow-origin"]).toBeUndefined();
  });

  test("the page is the same for every mode and project its address says", async () => {
    for (const path of ["/offline", "/offline/p/1a2b", "/p/project-1"]) {
      const { status, body } = await get(EDITOR, path);
      expect(status, path).toBe(200);
      expect(body, path).toContain("<title>AnimaQuill</title>");
    }
    for (const path of ["/offline/x", "/p/a/b", "/offline/p/"])
      expect((await get(EDITOR, path)).status, path).toBe(404);
  });

  test("code is kept, as its name changes with it", async () => {
    const { status, headers } = await get(EDITOR, "/assets/index-abc.js");
    expect(status).toBe(200);
    expect(headers["content-type"]).toBe("text/javascript; charset=utf-8");
    expect(headers["cache-control"]).toBe("public, max-age=31536000, immutable");
  });

  test("the manifest has its type", async () => {
    const { headers } = await get(EDITOR, "/manifest.webmanifest");
    expect(headers["content-type"]).toBe("application/manifest+json; charset=utf-8");
  });

  test("nothing outside the site, no maps and no folders", async () => {
    for (const path of [
      "/assets/index-abc.js.map",
      "/../secret.txt",
      "/assets/%2e%2e/%2e%2e/secret.txt",
      "/assets",
      "/assets/",
      "/missing.js",
      "/scene.html",
    ]) {
      const { status, body } = await get(EDITOR, path);
      expect(status, path).toBeGreaterThanOrEqual(400);
      expect(body, path).not.toContain("secret");
    }
  });

  test("the compositor has its page and code, with its policy, and nothing else", async () => {
    const page = await get(COMPOSITOR, "/compositor.html");
    expect(page.status).toBe(200);
    expect(page.headers["content-security-policy"]).toBe(compositorPolicy(sites));
    expect(page.headers["access-control-allow-origin"]).toBe("*");
    expect(page.headers["cache-control"]).toBe("no-cache");
    const code = await get(COMPOSITOR, "/assets/index-abc.js");
    expect(code.status).toBe(200);
    expect(code.headers["access-control-allow-origin"]).toBe("*");
    for (const path of [
      "/",
      "/index.html",
      "/manifest.webmanifest",
      "/assets/index-abc.js.map",
      "/scene.html",
    ]) {
      expect((await get(COMPOSITOR, path)).status, path).toBe(404);
    }
  });

  test("a scene site has the scene page for this editor, with the sandbox as its policy", async () => {
    const { status, headers, body } = await get(SCENE, "/scene.html");
    expect(status).toBe(200);
    expect(headers["content-security-policy"]).toBe(scenePolicyHeader());
    expect(headers["content-security-policy"]).toContain("sandbox allow-scripts");
    expect(headers["content-type"]).toBe("text/html; charset=utf-8");
    expect(body).toContain('data-editors="[&quot;http://animaquill.localhost:7651&quot;]"');
    for (const path of [
      "/",
      "/index.html",
      "/compositor.html",
      "/assets/index-abc.js",
      "/scene.html/x",
    ]) {
      expect((await get(SCENE, path)).status, path).toBe(404);
    }
  });

  test("this computer by another name leads to the editor, and nowhere else", async () => {
    const plain = await get("localhost:7651", "/?a=1");
    expect(plain.status).toBe(302);
    expect(plain.headers["location"]).toBe("http://animaquill.localhost:7651/?a=1");
    const sneaky = await get("127.0.0.1:7651", "//evil.example/x");
    expect(sneaky.headers["location"]).toBe("http://animaquill.localhost:7651/x");
  });

  test("other names get nothing", async () => {
    const { status, body } = await get("evil.example:7651", "/");
    expect(status).toBe(421);
    expect(body).not.toContain("AnimaQuill<");
  });

  test("only reads", async () => {
    expect((await get(EDITOR, "/", "POST")).status).toBe(405);
    const head = await get(EDITOR, "/", "HEAD");
    expect(head.status).toBe(200);
    expect(head.body).toBe("");
  });
});

describe("GitHub's way back on 127.0.0.1", () => {
  let folder: string;
  let server: Server;
  let port: number;
  const reached: string[] = [];

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "animaquill-local-"));
    writeFileSync(join(folder, "index.html"), "<!doctype html><title>AnimaQuill</title>");
    server = createServer(
      localHandler({
        site: folder,
        scenePage: TEMPLATE,
        port: PORT,
        backend: () => ({
          request: (incoming, outgoing) => {
            reached.push(`${incoming.headers.host} ${incoming.url}`);
            outgoing.writeHead(200);
            outgoing.end("api");
          },
          upgrade: (_request, socket) => socket.destroy(),
        }),
      }),
    );
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise((done) => server.close(done));
    rmSync(folder, { recursive: true, force: true });
  });

  const ask = (host: string, path: string, method = "GET") =>
    new Promise<{ status: number; headers: Record<string, unknown>; body: string }>(
      (done, fail) => {
        const sent = request(
          { host: "127.0.0.1", port, path, method, headers: { host } },
          (response) => {
            let body = "";
            response.setEncoding("utf8");
            response.on("data", (part: string) => (body += part));
            response.on("end", () =>
              done({ status: response.statusCode ?? 0, headers: response.headers, body }),
            );
          },
        );
        sent.on("error", fail);
        sent.end();
      },
    );

  test("goes on to the route of the editor's site, with the query as it came, and answers nothing itself", async () => {
    for (const host of ["127.0.0.1:7651", "localhost:7651", "[::1]:7651"]) {
      const manifest = await ask(host, "/aq-github/manifest?code=abc&state=xyz");
      expect(manifest.status).toBe(303);
      expect(manifest.headers["location"]).toBe(
        "http://animaquill.localhost:7651/api/local/github/manifest/back?code=abc&state=xyz",
      );
      expect(manifest.headers["referrer-policy"]).toBe("no-referrer");
      const callback = await ask(host, "/aq-github/callback?code=c&state=s&x=%2F");
      expect(callback.headers["location"]).toBe(
        "http://animaquill.localhost:7651/api/auth/github/callback?code=c&state=s&x=%2F",
      );
    }
    expect(reached).toEqual([]);
  });

  test("leaves the rest of the API where it was: nowhere but on the editor's site", async () => {
    expect((await ask("127.0.0.1:7651", "/api/local/github/manifest/back?code=a")).status).toBe(
      421,
    );
    expect((await ask("127.0.0.1:7651", "/api/auth/github/callback?code=a")).status).toBe(421);
    expect((await ask("127.0.0.1:7651", "/aq-github/manifest", "POST")).status).toBe(400);
    // Other paths lead to the editor's page, as before; never to the API.
    const other = await ask("127.0.0.1:7651", "/aq-github/manifest/x?code=a");
    expect(other.headers["location"]).toBe(
      "http://animaquill.localhost:7651/aq-github/manifest/x?code=a",
    );
    // Not a way back on any other site.
    expect(
      (await ask("animaquill-scene-5.localhost:7651", "/aq-github/manifest?code=a")).status,
    ).toBe(404);
    expect((await ask("evil.example:7651", "/aq-github/manifest?code=a")).status).toBe(421);
    expect(reached).toEqual([]);
    expect((await ask("animaquill.localhost:7651", "/api/x")).body).toBe("api");
  });
});

describe("startLocalServer", () => {
  test("says when the port is taken, and leaves nothing open", async () => {
    const other = createServer();
    await new Promise<void>((done) => other.listen(0, "127.0.0.1", done));
    const { port } = other.address() as AddressInfo;
    try {
      await expect(startLocalServer({ site: tmpdir(), scenePage: TEMPLATE, port })).rejects.toEqual(
        new PortInUse(port),
      );
    } finally {
      await new Promise((done) => other.close(done));
    }
  });

  test("starts at a port that is free, and stops again", async () => {
    const probe = createServer();
    await new Promise<void>((done) => probe.listen(0, "127.0.0.1", done));
    const { port } = probe.address() as AddressInfo;
    await new Promise((done) => probe.close(done));
    const server = await startLocalServer({ site: tmpdir(), scenePage: TEMPLATE, port });
    try {
      expect(server.sites.editor).toBe(`http://animaquill.localhost:${port}`);
    } finally {
      await server.close();
    }
  });
});
