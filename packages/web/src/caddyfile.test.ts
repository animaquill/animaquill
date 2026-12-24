import { expect, test } from "vitest";
import { caddyfileOf } from "./caddyfile.ts";
import { CACHE, sceneSites, siteHeaders, type Sites } from "./sites.ts";

const SITES: Sites = {
  editor: "https://animaquill.example.com",
  compositor: "https://sandbox.example-scenes.net",
  scenes: sceneSites("https://scene-{n}.example-scenes.net"),
};

/** The block of each port, by port. */
const blocks = Object.fromEntries(
  [...caddyfileOf(SITES).matchAll(/^:(\d+) \{\n([\s\S]*?)\n\}$/gm)].map(([, port, block]) => [
    port,
    block ?? "",
  ]),
);

test("every site sends its headers, word for word, on its own port", () => {
  const headers = siteHeaders(SITES);
  const said = { 8080: headers.editor, 8081: headers.compositor, 8082: headers.scene };
  expect(Object.keys(blocks)).toEqual(Object.keys(said));
  for (const [port, site] of Object.entries(said))
    for (const [name, value] of Object.entries(site))
      expect(blocks[port], port).toContain(`${name} ${JSON.stringify(value)}\n`);
});

test("addresses of projects, old ones too, are the editor's page, and code is kept", () => {
  expect(blocks["8080"]).toContain("@editor path / /p/* /offline /offline/*\n");
  expect(blocks["8080"]).toContain(CACHE.hashed);
  // Everything else is a file of the site, the licenses of others' code (licenses.ts) among them.
  expect(blocks["8080"]).toMatch(/^\tfile_server \{$/m);
  expect(blocks["8081"]).not.toContain("index.html");
  expect(blocks["8082"]).not.toContain("/assets");
});

test("code goes compressed: as it is, it takes most of ten seconds on a slow network", () => {
  for (const port of ["8080", "8081"]) expect(blocks[port], port).toMatch(/^\tencode zstd gzip$/m);
});

test("what is compressed already is sent as it is, not compressed anew for everybody", () => {
  for (const port of ["8080", "8081"])
    expect(blocks[port], port).toMatch(/file_server \{\s+precompressed br\s+\}/);
});

test("the fonts are kept as code is, as their files have their version in their name", () => {
  expect(blocks["8080"]).toContain("@hashed path /assets/* /fonts/*\n");
  expect(blocks["8080"]).toContain("@plain not path /assets/* /fonts/*\n");
});
