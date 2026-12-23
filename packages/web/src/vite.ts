import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { SCENE_PAGE_PATH, scenePage } from "@animaquill/scene/policy";
import { sceneRuntime } from "@animaquill/scene/vite";
import { sceneKit } from "@animaquill/scene-kit/vite";
import react from "@vitejs/plugin-react";
import type { Plugin, PluginOption } from "vite";
import { thirdPartyLicenses } from "./licenses.ts";
import { sourceOf } from "./source.ts";
import type { Sites } from "./sites.ts";
import { examplesPlugin } from "./examples.ts";
import { fontFiles } from "@animaquill/fonts/vite";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** The pages every deployment has, the same everywhere, with what differs coming in as modules. */
const PAGES = ["index.html", "compositor.html"] as const;

/** Icons, the manifest and what an installed app needs, served as they are. */
export const PUBLIC = here("../public");

/** Where the pages ask for the module of the deployment, and for the compositor. */
const MAIN = "/@animaquill/main";
const COMPOSITOR = "/@animaquill/compositor";

/** The page scenes run on, as it comes, before a deployment says who may use it. */
export const scenePageTemplate = () =>
  readFileSync(createRequire(import.meta.url).resolve("@animaquill/scene/page"), "utf8");

/** `AQ_SOURCE_URL`, where the source of this build is: the official repository without it. */
function sourceUrl(): string {
  const given = process.env["AQ_SOURCE_URL"] ?? "";
  sourceOf(given, "1.0.0");
  return given;
}

export interface WebAppOptions {
  /** The module that starts the editor on the page, with `startEditor`, relative to the root. */
  readonly main: string;
  /**
   * The sites, when they are known as it builds. Then the build has the scene page for them. A
   * server that learns its sites only as it starts makes the page itself, see `scenePage`.
   */
  readonly sites?: Sites;
  /**
   * Off where the server has the files of the fonts beside the site and serves them itself
   * (`SiteServerOptions.fonts`): the build is without them then.
   */
  readonly fonts?: boolean;
  /** Off for builds that only tests use: errors are easier to read, and it builds faster. */
  readonly minify?: boolean;
}

/**
 * Builds the editor as a web app: its page and the compositor's, from this package, with the module
 * of the deployment in the editor's page. Each deployment only says what it adds. The licenses of
 * the code of others in it go along, see licenses.ts.
 */
export function webApp(options: WebAppOptions): PluginOption[] {
  let root = process.cwd();
  const pageAt = (id: string) => PAGES.find((name) => id === resolve(root, name));
  const pageText = (name: string) => readFileSync(here(`../pages/${name}`), "utf8");

  const licenses = thirdPartyLicenses({ adapted: true });

  const pages: Plugin = {
    name: "animaquill-web-app",
    enforce: "pre",
    config(config) {
      root = resolve(config.root ?? process.cwd());
      return {
        publicDir: PUBLIC,
        // What `sourceOf` of source.ts gets, on every page alike. Checked here, so that a wrong
        // address stops the build and not the page.
        define: { "import.meta.env.VITE_SOURCE_URL": JSON.stringify(sourceUrl()) },
        worker: { plugins: () => [licenses.workers()] },
        build: { rolldownOptions: { input: PAGES.map((name) => resolve(root, name)) } },
      };
    },
    resolveId(id) {
      if (pageAt(id)) return id;
      if (id === MAIN) return resolve(root, options.main);
      if (id === COMPOSITOR) return here("compositor.ts");
      return undefined;
    },
    load(id) {
      const name = pageAt(id);
      return name && pageText(name);
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = request.url?.split("?")[0];
        const name = path === "/" ? "index.html" : PAGES.find((page) => path === `/${page}`);
        if (!name) {
          next();
          return;
        }
        server
          .transformIndexHtml(path as string, pageText(name))
          .then((html) => {
            response.setHeader("Content-Type", "text/html; charset=utf-8");
            response.end(html);
          })
          .catch(next);
      });
    },
    generateBundle() {
      const { sites } = options;
      if (!sites) return;
      this.emitFile({
        type: "asset",
        fileName: SCENE_PAGE_PATH.slice(1),
        source: scenePage(scenePageTemplate(), [sites.editor]),
      });
    },
  };

  return [
    react(),
    sceneRuntime(options.minify === undefined ? undefined : { minify: options.minify }),
    sceneKit(),
    pages,
    licenses.main,
    examplesPlugin(),
    fontFiles({ emit: options.fonts !== false }),
  ];
}
