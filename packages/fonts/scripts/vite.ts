import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";
import { CATALOG } from "../src/catalog.ts";
import { FONT_FILES } from "../src/files.ts";

const TYPES: Readonly<Record<string, string>> = {
  svg: "image/svg+xml",
  ttf: "font/ttf",
  txt: "text/plain; charset=utf-8",
  woff2: "font/woff2",
};

/**
 * Serves the built-in fonts in `fonts/`, each file on its own with its licence and its name as a
 * picture: a page gets one when it uses it. Their names have the version in them, so they can be
 * kept for ever. A deployment that has the package next to it serves its folder itself instead, and
 * builds without them (`emit`); the development server has them either way.
 */
export function fontFiles({ emit = true }: { readonly emit?: boolean } = {}): Plugin {
  const names = () =>
    readdirSync(FONT_FILES).filter((name) => CATALOG.some(({ id }) => name.startsWith(`${id}.`)));
  return {
    name: "animaquill-fonts",
    generateBundle() {
      if (!emit) return;
      for (const name of names()) {
        this.emitFile({
          type: "asset",
          fileName: `fonts/${name}`,
          source: readFileSync(join(FONT_FILES, name)),
        });
      }
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = decodeURIComponent(request.url?.split("?")[0] ?? "");
        const name = path.startsWith("/fonts/") ? path.slice("/fonts/".length) : undefined;
        if (name === undefined || !names().includes(name)) {
          next();
          return;
        }
        response.setHeader(
          "Content-Type",
          TYPES[name.slice(name.lastIndexOf(".") + 1)] ?? "application/octet-stream",
        );
        response.end(readFileSync(join(FONT_FILES, name)));
      });
    },
  };
}
