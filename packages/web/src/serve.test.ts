import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { siteHandler, siteNamed } from "./serve.ts";
import { editorPolicy, sceneSites, type Sites } from "./sites.ts";

/**
 * The server of the built site (serve.ts), with sites of given names: each by its name alone.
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

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "animaquill-serve-"));
    const site = join(folder, "site");
    mkdirSync(join(site, "assets"), { recursive: true });
    writeFileSync(join(site, "index.html"), "<!doctype html><html><head><title>AnimaQuill</title>");
    writeFileSync(join(site, "compositor.html"), "<!doctype html><title>合成器</title>");
    writeFileSync(join(site, "THIRD_PARTY_LICENSES.txt"), "react (MIT)");
    writeFileSync(join(site, "assets", "index-abc.js"), "export {};");
    const fonts = join(folder, "fonts");
    mkdirSync(fonts);
    writeFileSync(join(fonts, "smiley-sans@1.woff2"), "wOF2");
    server = createServer(siteHandler({ site, fonts, scenePage: TEMPLATE, sites: SITES }));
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

  test("the editor's page is there for every project, with its policy", async () => {
    const page = await get("animaquill.example.com", "/p/abc");
    expect(page.status).toBe(200);
    expect(page.body).toContain("<title>AnimaQuill</title>");
    expect(page.headers["content-security-policy"]).toBe(editorPolicy(SITES));
  });

  test("the licenses of others' code are there to read", async () => {
    const { status, headers, body } = await get(
      "animaquill.example.com",
      "/THIRD_PARTY_LICENSES.txt",
    );
    expect(status).toBe(200);
    expect(headers["content-type"]).toBe("text/plain; charset=utf-8");
    expect(body).toContain("react");
  });

  test("the editor's site has the fonts, for good, and the other sites have not", async () => {
    const font = await get("animaquill.example.com", "/fonts/smiley-sans@1.woff2");
    expect(font.status).toBe(200);
    expect(font.body).toBe("wOF2");
    expect(font.headers["content-type"]).toBe("font/woff2");
    expect(font.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    const none = await get("animaquill.example.com", "/fonts/nothing@1.woff2");
    expect(none.status).toBe(404);
    expect(none.headers["cache-control"]).toBe("no-cache");
    expect((await get("animaquill.example.com", "/fonts/..%2fsite%2findex.html")).status).toBe(400);
    for (const host of ["sandbox.example-scenes.net", "scene-6.example-scenes.net"])
      expect((await get(host, "/fonts/smiley-sans@1.woff2")).status).toBe(404);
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

  test("other names get nothing, this computer's names neither", async () => {
    for (const host of ["evil.example", "localhost", "127.0.0.1", `127.0.0.1:${port}`]) {
      const { status, body } = await get(host, "/");
      expect(status, host).toBe(421);
      expect(body).not.toContain("AnimaQuill<");
    }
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
