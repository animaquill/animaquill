import { mkdirSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { brotliCompress, constants } from "node:zlib";
import { defineConfig, type Plugin, type UserConfig } from "vite";
import { caddyfileOf } from "./src/caddyfile.ts";
import { checkSites, sceneSites, type Sites } from "./src/sites.ts";
import { webApp } from "./src/vite.ts";

/**
 * The editor as a static site, for anybody to put on servers of their own (see Dockerfile):
 * `AQ_SITE_EDITOR`, `AQ_SITE_COMPOSITOR` and `AQ_SITE_SCENE` say its addresses, the last with
 * `{n}` in its name, `VITE_VERSION` its version, and `AQ_SOURCE_URL` where its source is. In
 * `dist`: `site`, the files, all sites together; `Caddyfile`, which serves each site what is its
 * own, with its headers; and `maps`.
 */

const DIST = fileURLToPath(new URL("dist", import.meta.url));
const SITE = join(DIST, "site");
/** The maps from the built code back to the sources: next to the site, never in it. */
const MAPS = join(DIST, "maps");

function sitesFromEnvironment(): Sites {
  const given = (name: string, example: string): string => {
    const value = process.env[name];
    if (!value) throw new Error(`Building the site needs ${name}, such as ${example}`);
    return value;
  };
  const sites: Sites = {
    editor: given("AQ_SITE_EDITOR", "https://animaquill.example.com"),
    compositor: given("AQ_SITE_COMPOSITOR", "https://animaquill-sandbox.example.net"),
    scenes: sceneSites(given("AQ_SITE_SCENE", "https://scene-{n}.example.net")),
  };
  checkSites(sites);
  return sites;
}

const filesIn = (folder: string): string[] =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));

/**
 * Takes the maps out of the site as soon as they are written, without the sources in them, which
 * are in the repository at that version. They are for finding what a line in a report of an error
 * is; the code does not point at them, and the build stops where it does.
 */
function mapsOutOfTheSite(): Plugin {
  return {
    name: "animaquill-maps-out-of-the-site",
    apply: "build",
    buildStart() {
      rmSync(MAPS, { recursive: true, force: true });
    },
    // Also called where the build fails: no site to go through then, and what went wrong is what
    // people are to see.
    closeBundle(error) {
      if (error) return;
      for (const file of filesIn(SITE)) {
        if (file.endsWith(".map")) {
          const map = JSON.parse(readFileSync(file, "utf8")) as { sourcesContent?: unknown };
          delete map.sourcesContent;
          const target = join(MAPS, relative(SITE, file));
          mkdirSync(dirname(target), { recursive: true });
          writeFileSync(target, JSON.stringify(map));
          unlinkSync(file);
        } else if (/\.m?js$/.test(file)) {
          const tail = readFileSync(file, "utf8").slice(-300);
          if (/\/\/# sourceMappingURL=\S+\s*$/.test(tail)) {
            this.error(`${relative(SITE, file)} points at its map`);
          }
        }
      }
    },
  };
}

/**
 * Puts the files that get smaller next to themselves once more, compressed, for the server to send
 * as they are (`precompressed` in the Caddyfile). Compressed anew for everybody, twenty people who
 * open the editor at once took a server down that had 128 MB; and with this much time for it, they
 * come out a quarter smaller too.
 */
function compressed(): Plugin {
  const compress = promisify(brotliCompress);
  return {
    name: "animaquill-compressed",
    apply: "build",
    async closeBundle(error) {
      if (error) return;
      const files = filesIn(SITE).filter((file) =>
        /\.(?:css|html|js|json|mjs|svg|ttf|txt|wasm|webmanifest)$/.test(file),
      );
      await Promise.all(
        files.map(async (file) => {
          const bytes = readFileSync(file);
          const small = await compress(bytes, {
            params: { [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length },
          });
          if (small.length < bytes.length) writeFileSync(`${file}.br`, small);
        }),
      );
    },
  };
}

const caddyfile = (sites: Sites): Plugin => ({
  name: "animaquill-caddyfile",
  apply: "build",
  writeBundle() {
    writeFileSync(resolve(DIST, "Caddyfile"), caddyfileOf(sites));
  },
});

export default defineConfig((): UserConfig => {
  const sites = sitesFromEnvironment();
  return {
    plugins: [
      webApp({ main: "src/site.ts", sites }),
      caddyfile(sites),
      mapsOutOfTheSite(),
      compressed(),
    ],
    define: { "import.meta.env.VITE_SITES": JSON.stringify(sites) },
    build: {
      outDir: SITE,
      emptyOutDir: true,
      // Hidden: written, without a word about them in the code. See `mapsOutOfTheSite`.
      sourcemap: "hidden",
      // Monaco and the code of the compositor are large, and come in only when used.
      chunkSizeWarningLimit: 10_000,
    },
  };
});
