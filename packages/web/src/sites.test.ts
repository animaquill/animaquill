import { describe, expect, test } from "vitest";
import {
  checkSites,
  compositorPolicy,
  editorPolicy,
  LOCAL_PORT,
  localSites,
  sceneSites,
  siteHeaders,
  sitesMeta,
  sitesOfPage,
  type Sites,
} from "./sites.ts";

const deployed: Sites = {
  editor: "https://editor.example",
  compositor: "https://compositor.example.net",
  scenes: ["https://scene-0.example.net", "https://scene-1.example.net"],
};

describe("localSites", () => {
  test("gives every site a name of its own under localhost, at one port", () => {
    expect(localSites(4321)).toEqual({
      editor: "http://animaquill.localhost:4321",
      compositor: "http://animaquill-sandbox.localhost:4321",
      scenes: [0, 1, 2, 3, 4, 5, 6, 7].map(
        (index) => `http://animaquill-scene-${index}.localhost:4321`,
      ),
    });
    expect(() => checkSites(localSites())).not.toThrow();
    expect(localSites().editor).toBe(`http://animaquill.localhost:${LOCAL_PORT}`);
  });

  test("writes origins as the browser does", () => {
    expect(localSites(80).editor).toBe("http://animaquill.localhost");
  });

  test("refuses what is no port", () => {
    for (const port of [0, -1, 65_536, 1.5, Number.NaN]) {
      expect(() => localSites(port), String(port)).toThrow(RangeError);
    }
  });
});

describe("checkSites", () => {
  test("wants origins, and each site apart", () => {
    expect(() => checkSites(deployed)).not.toThrow();
    expect(() => checkSites({ ...deployed, compositor: deployed.editor })).toThrow();
    expect(() =>
      checkSites({ ...deployed, scenes: [deployed.compositor, ...deployed.scenes] }),
    ).toThrow();
    expect(() => checkSites({ ...deployed, scenes: [] })).toThrow();
    expect(() => checkSites({ ...deployed, editor: "https://editor.example/" })).toThrow();
    expect(() => checkSites({ ...deployed, editor: "editor.example" })).toThrow();
  });
});

describe("policies", () => {
  test("the editor shows only the compositor, and adds the pictures a deployment has", () => {
    expect(editorPolicy(deployed, { images: ["https://pictures.example"] })).toBe(
      "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; " +
        "style-src 'self' 'unsafe-inline'; " +
        "img-src 'self' data: blob: https://raw.githubusercontent.com https://pictures.example; " +
        "font-src 'self'; connect-src 'self' https: http://localhost:* http://127.0.0.1:* ws://localhost:* ws://127.0.0.1:*; " +
        "manifest-src 'self'; frame-src https://compositor.example.net; base-uri 'none'; " +
        "form-action 'none'; frame-ancestors 'none'",
    );
    expect(editorPolicy(deployed)).toContain(
      "img-src 'self' data: blob: https://raw.githubusercontent.com;",
    );
  });

  test("the compositor runs its own code, shows only scenes, and only in the editor", () => {
    expect(compositorPolicy(deployed)).toBe(
      "default-src 'none'; script-src https://compositor.example.net; img-src blob:; " +
        "media-src blob:; frame-src https://scene-0.example.net https://scene-1.example.net; " +
        "base-uri 'none'; form-action 'none'; frame-ancestors https://editor.example",
    );
  });

  test("every site has its headers, and sites that are not apart have none", () => {
    const headers = siteHeaders(deployed);
    expect(headers.editor["Content-Security-Policy"]).toBe(editorPolicy(deployed));
    expect(headers.compositor["Access-Control-Allow-Origin"]).toBe("*");
    expect(headers.scene["Content-Security-Policy"]).toContain("sandbox allow-scripts");
    expect(headers.editor["Access-Control-Allow-Origin"]).toBeUndefined();
    expect(() => siteHeaders({ ...deployed, compositor: deployed.editor })).toThrow();
  });
});

describe("sceneSites", () => {
  test("gives a site to each scene, by the number in its name", () => {
    expect(sceneSites("https://scene-{n}.example.net")).toEqual(
      [0, 1, 2, 3, 4, 5, 6, 7].map((index) => `https://scene-${index}.example.net`),
    );
    expect(sceneSites("https://{n}.scenes.example.net:8443")[3]).toBe(
      "https://3.scenes.example.net:8443",
    );
  });

  test("refuses what would not be a site of its own for each", () => {
    for (const template of [
      "https://scene.example.net",
      "https://scene-{n}-{n}.example.net",
      "https://scenes.example.net/{n}",
      "https://scenes.example.net:{n}",
      "https://scenes.example.net/?n={n}",
      "scene-{n}.example.net",
    ]) {
      expect(() => sceneSites(template), template).toThrow();
    }
  });
});

describe("checkSites, of schemes", () => {
  test("wants one scheme for all: a page over HTTPS shows no frame of plain HTTP", () => {
    expect(() => checkSites({ ...deployed, compositor: "http://compositor.example.net" })).toThrow(
      /same scheme/,
    );
    expect(() => checkSites({ ...deployed, scenes: ["http://scene-0.example.net"] })).toThrow();
  });
});

describe("the sites in the page", () => {
  /** A page of a mark, as the browser's document finds it. */
  const pageOf = (html: string) => ({
    querySelector: () => {
      const content = /content="([^"]*)"/.exec(html)?.[1];
      if (content === undefined) return null;
      const text = content.replace(/&#(\d+);/g, (_, code: string) =>
        String.fromCharCode(Number(code)),
      );
      return { getAttribute: () => text };
    },
  });

  test("are read as they were written", () => {
    const meta = sitesMeta(deployed);
    expect(meta).toMatch(/^<meta name="animaquill-sites" content="[^"<>]+">$/);
    expect(sitesOfPage(pageOf(meta))).toEqual(deployed);
  });

  test("are not taken where they are none, or not sites apart", () => {
    expect(sitesOfPage({ querySelector: () => null })).toBeUndefined();
    const broken = (text: string) => ({
      querySelector: () => ({ getAttribute: () => text }),
    });
    expect(sitesOfPage(broken("{"))).toBeUndefined();
    expect(sitesOfPage(broken(JSON.stringify({ editor: "https://a.example" })))).toBeUndefined();
    expect(
      sitesOfPage(broken(JSON.stringify({ ...deployed, compositor: deployed.editor }))),
    ).toBeUndefined();
  });
});
