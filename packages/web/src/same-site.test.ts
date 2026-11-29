import { describe, expect, test } from "vitest";
import { sameSiteAsEditor, siteOf } from "./same-site.ts";
import { localSites, sceneSites, type Sites } from "./sites.ts";

const sites = (editor: string, compositor: string, scene: string): Sites => ({
  editor,
  compositor,
  scenes: sceneSites(scene),
});

describe("siteOf", () => {
  test("is the registrable domain, as browsers keep cookies by it", () => {
    expect(siteOf("https://editor.example.com")).toBe("example.com");
    expect(siteOf("https://a.b.example.co.uk:8443")).toBe("example.co.uk");
    // The private part of the list too: each of these is a site of its own.
    expect(siteOf("https://ada.github.io")).toBe("ada.github.io");
  });

  test("is the address, or the name of one label, where there is no domain", () => {
    expect(siteOf("http://192.168.1.20:7651")).toBe("192.168.1.20");
    expect(siteOf("http://[::1]:7651")).toBe("::1");
    expect(siteOf("http://localhost:7651")).toBe("localhost");
    expect(siteOf("http://animaquill.localhost:7651")).toBe("animaquill.localhost");
  });
});

describe("sameSiteAsEditor", () => {
  test("says which are on the editor's domain", () => {
    expect(
      sameSiteAsEditor(
        sites(
          "https://animaquill.example.com",
          "https://sandbox.example.com",
          "https://scene-{n}.example.com",
        ),
      ),
    ).toEqual({
      site: "example.com",
      origins: ["https://sandbox.example.com", ...sceneSites("https://scene-{n}.example.com")],
    });
    // Only the scenes, on another port of the same name's domain.
    expect(
      sameSiteAsEditor(
        sites(
          "https://animaquill.example.com",
          "https://sandbox.example-scenes.net",
          "https://scene-{n}.example.com:8443",
        ),
      )?.origins,
    ).toEqual(sceneSites("https://scene-{n}.example.com:8443"));
  });

  test("says nothing where they are on other domains", () => {
    expect(
      sameSiteAsEditor(
        sites(
          "https://animaquill.example.com",
          "https://sandbox.example-scenes.net",
          "https://scene-{n}.example-scenes.net",
        ),
      ),
    ).toBeUndefined();
    // Sites of their own on a list of public suffixes, such as GitHub's pages.
    expect(
      sameSiteAsEditor(
        sites("https://ada.github.io", "https://bob.github.io", "https://scene-{n}.github.io"),
      ),
    ).toBeUndefined();
  });

  test("takes one address on several ports for one site, and several addresses for several", () => {
    expect(
      sameSiteAsEditor(
        sites("http://192.168.1.20:7651", "http://192.168.1.20:7652", "http://10.0.0.{n}:7651"),
      ),
    ).toEqual({ site: "192.168.1.20", origins: ["http://192.168.1.20:7652"] });
    expect(
      sameSiteAsEditor(
        sites("http://192.168.1.20:7651", "http://192.168.1.21:7651", "http://10.0.0.{n}:7651"),
      ),
    ).toBeUndefined();
  });

  test("has the sites of this computer apart: each name under localhost is one of its own", () => {
    expect(sameSiteAsEditor(localSites())).toBeUndefined();
    expect(
      sameSiteAsEditor(
        sites("http://localhost:7651", "http://localhost:7652", "http://scene-{n}.localhost:7651"),
      ),
    ).toEqual({ site: "localhost", origins: ["http://localhost:7652"] });
  });
});
