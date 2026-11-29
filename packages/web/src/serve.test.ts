import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { siteHandler, siteNamed, siteUpgradeHandler } from "./serve.ts";
import { editorPolicy, sceneSites, sitesMeta, type Sites } from "./sites.ts";

/**
 * The server of the built site with the sites a deployment gives (serve.ts), as a team's server
 * has them behind a proxy that ends TLS: each site by its name alone, the API only on the editor's.
 */

const SITES: Sites = {
  editor: "https://animaquill.example.com",
  compositor: "https://sandbox.example-scenes.net",
  scenes: sceneSites("https://scene-{n}.example-scenes.net"),
};
const TEMPLATE = '<!doctype html><html data-editors="[]"><title>Scene</title></html>';

describe("siteNamed", () => {
  test("knows each site by its name, whatever scheme the request came in by", () => {
    expect(siteNamed("animaquill.example.com", SITES)).toBe("editor");
    expect(siteNamed("Animaquill.Example.com", SITES)).toBe("editor");
    expect(siteNamed("sandbox.example-scenes.net", SITES)).toBe("compositor");
    for (let index = 0; index < 8; index++)
      expect(siteNamed(`scene-${index}.example-scenes.net`, SITES)).toBe("scene");
  });

  test("answers no other name, no other port, nothing but a name", () => {
    for (const host of [
      undefined,
      "",
      "animaquill.example.com:443",
      "animaquill.example.com:8443",
      "scene-8.example-scenes.net",
      "example.com",
      "animaquill.example.com.evil.example",
      "user@animaquill.example.com",
      "animaquill.example.com/x",
      "localhost",
      "127.0.0.1",
    ])
      expect(siteNamed(host, SITES), String(host)).toBeUndefined();
  });

  test("tells sites apart by their ports, where they have them", () => {
    const ports: Sites = {
      editor: "http://192.168.1.20:7651",
      compositor: "http://192.168.1.20:7652",
      scenes: ["http://192.168.1.20:7653"],
    };
    expect(siteNamed("192.168.1.20:7651", ports)).toBe("editor");
    expect(siteNamed("192.168.1.20:7652", ports)).toBe("compositor");
    expect(siteNamed("192.168.1.20:7653", ports)).toBe("scene");
    expect(siteNamed("192.168.1.20", ports)).toBeUndefined();
  });
});

describe("the server of given sites", () => {
  let folder: string;
  let server: Server;
  let port: number;
  const api: string[] = [];

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "animaquill-serve-"));
    const site = join(folder, "site");
    mkdirSync(join(site, "assets"), { recursive: true });
    writeFileSync(join(site, "index.html"), "<!doctype html><html><head><title>AnimaQuill</title>");
    writeFileSync(join(site, "compositor.html"), "<!doctype html><title>合成器</title>");
    writeFileSync(join(site, "assets", "index-abc.js"), "export {};");
    const options = {
      site,
      scenePage: TEMPLATE,
      sites: SITES,
      head: '<meta name="animaquill-backend" content="listen">',
      api: () => ({
        request: (
          incoming: { url?: string | undefined },
          response: import("node:http").ServerResponse,
        ) => {
          api.push(incoming.url ?? "");
          response.writeHead(200, { "content-type": "application/json" });
          response.end('{"ok":true}');
        },
        upgrade: () => {},
      }),
    };
    server = createServer(siteHandler(options));
    server.on("upgrade", siteUpgradeHandler(options));
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise((done) => server.close(done));
    rmSync(folder, { recursive: true, force: true });
  });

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

  test("the editor's page says its sites, and has the policy of them", async () => {
    const page = await get("animaquill.example.com", "/p/abc");
    expect(page.status).toBe(200);
    expect(page.body).toContain(`<head>${sitesMeta(SITES)}<meta name="animaquill-backend"`);
    expect(page.headers["content-security-policy"]).toBe(editorPolicy(SITES));
  });

  test("the compositor and the scenes have their pages, by their names", async () => {
    const compositor = await get("sandbox.example-scenes.net", "/compositor.html");
    expect(compositor.status).toBe(200);
    expect(compositor.headers["access-control-allow-origin"]).toBe("*");
    expect(String(compositor.headers["content-security-policy"])).toContain(
      `frame-ancestors ${SITES.editor}`,
    );
    const scene = await get("scene-6.example-scenes.net", "/scene.html");
    expect(scene.status).toBe(200);
    expect(scene.body).toContain(`data-editors="[&quot;${SITES.editor}&quot;]"`);
    expect((await get("scene-6.example-scenes.net", "/compositor.html")).status).toBe(404);
  });

  test("the API answers only on the editor's site", async () => {
    api.length = 0;
    expect((await get("animaquill.example.com", "/api/health")).status).toBe(200);
    for (const host of ["sandbox.example-scenes.net", "scene-0.example-scenes.net"])
      expect((await get(host, "/api/health")).status, host).toBe(404);
    expect((await get("sandbox.example-scenes.net", "/api/x", "POST")).status).toBe(405);
    expect(api).toEqual(["/api/health"]);
  });

  test("other names get nothing, this computer's names neither", async () => {
    for (const host of ["evil.example", "localhost", "127.0.0.1", `127.0.0.1:${port}`]) {
      const { status, body } = await get(host, "/");
      expect(status, host).toBe(421);
      expect(body).not.toContain("AnimaQuill<");
    }
  });

  test("a WebSocket only to the editor's API", async () => {
    const upgrade = (host: string, path: string) =>
      new Promise<number>((done) => {
        const sent = request({
          host: "127.0.0.1",
          port,
          path,
          headers: { host, connection: "Upgrade", upgrade: "websocket" },
        });
        sent.on("response", (response) => done(response.statusCode ?? 0));
        sent.on("upgrade", () => done(101));
        sent.on("error", () => done(0));
        sent.end();
      });
    expect(await upgrade("scene-1.example-scenes.net", "/api/sync")).toBe(404);
    expect(await upgrade("animaquill.example.com", "/sync")).toBe(404);
  });
});

describe("sites a server cannot tell apart", () => {
  test("are refused", () => {
    expect(() =>
      siteHandler({
        site: "/nowhere",
        scenePage: TEMPLATE,
        sites: { ...SITES, compositor: SITES.editor },
      }),
    ).toThrow();
  });
});
