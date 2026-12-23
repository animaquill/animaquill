import { readFileSync, readdirSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

/**
 * The examples and templates of the start page, from `packages/web/examples`: their files go to
 * `/examples/` as they are, with `index.json`, which lists them for `StartExamples` in the editor.
 */

const FOLDER = fileURLToPath(new URL("../examples", import.meta.url));
const VERSION = 1;

/** What the server of the development page says a file is. */
const TYPES: Readonly<Record<string, string>> = {
  ".json": "application/json; charset=utf-8",
  ".webp": "image/webp",
  ".webm": "video/webm",
  ".mp4": "video/mp4",
};

/** Files whose names start with a dot are of the system or of tools. */
const filesIn = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && !entry.name.startsWith("."))
    .map((entry) => join(entry.parentPath, entry.name).slice(folder.length + 1))
    .map((path) => path.replaceAll("\\", "/"))
    .toSorted();

/** What `index.json` says, in the order the start page shows. */
export function examplesIndex(folder = FOLDER) {
  const examples = readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name: id }) => {
      const { order = 0, ...about } = JSON.parse(
        readFileSync(join(folder, id, "example.json"), "utf8"),
      ) as { order?: number };
      return { id, order, about, files: filesIn(join(folder, id, "project")) };
    })
    .toSorted((a, b) => a.order - b.order || a.id.localeCompare(b.id))
    .map(({ id, about, files }) => ({ id, ...about, files }));
  return { version: VERSION, examples };
}

export function examplesPlugin(folder = FOLDER): Plugin {
  return {
    name: "animaquill-examples",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = decodeURIComponent(request.url?.split("?")[0] ?? "");
        if (!path.startsWith("/examples/")) {
          next();
          return;
        }
        const name = path.slice("/examples/".length);
        // Only what is in the folder, by name: no way out of it.
        const found = name === "index.json" || filesIn(folder).includes(name);
        response.statusCode = found ? 200 : 404;
        response.setHeader("Content-Type", TYPES[extname(name)] ?? "application/octet-stream");
        if (!found) response.end();
        else if (name === "index.json") response.end(JSON.stringify(examplesIndex(folder)));
        else response.end(readFileSync(join(folder, name)));
      });
    },
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "examples/index.json",
        source: JSON.stringify(examplesIndex(folder)),
      });
      for (const { id } of examplesIndex(folder).examples) {
        for (const name of filesIn(join(folder, id))) {
          if (name === "example.json") continue;
          this.emitFile({
            type: "asset",
            fileName: `examples/${id}/${name}`,
            source: readFileSync(join(folder, id, name)),
          });
        }
      }
    },
  };
}
