import type { Plugin } from "vite";
import { buildKit } from "./build.ts";

const MODULE = "virtual:animaquill-scene-kit";

const TYPES: Readonly<Record<string, string>> = {
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  woff2: "font/woff2",
};

/**
 * Serves what scenes can import, each file on its own in `assets/kit/<hash>/`, and tells the editor
 * where: `virtual:animaquill-scene-kit` has `{ base, files }`, with the names of the files by the id
 * of what they are of. Nothing of it is part of the code of the editor.
 */
export function sceneKit(): Plugin {
  const folderOf = async () => `assets/kit/${(await buildKit()).hash}/`;
  return {
    name: "animaquill-scene-kit",
    resolveId: (id) => (id === MODULE ? `\0${MODULE}` : undefined),
    async load(id) {
      if (id !== `\0${MODULE}`) return undefined;
      const { files, sources } = await buildKit();
      const names = Object.fromEntries([...files].map(([each, own]) => [each, [...own.keys()]]));
      const base = `import.meta.env.BASE_URL + ${JSON.stringify(await folderOf())}`;
      const code = `export const base = ${base};\nexport const files = ${JSON.stringify(names)};`;
      // `bundledFrom` is for who lists the packages in a build: to it, this is one module.
      return { code, meta: { bundledFrom: sources } };
    },
    async generateBundle() {
      const { files } = await buildKit();
      const folder = await folderOf();
      for (const [id, own] of files) {
        for (const [name, source] of own) {
          this.emitFile({ type: "asset", fileName: `${folder}${id}/${name}`, source });
        }
      }
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = decodeURIComponent(request.url?.split("?")[0] ?? "");
        const [, , name = ""] = /\/assets\/kit\/([0-9a-f]+)\/(.+)$/.exec(path) ?? [];
        if (name === "") {
          next();
          return;
        }
        buildKit()
          .then(({ files }) => {
            const id = [...files.keys()].find((each) => name.startsWith(`${each}/`));
            const content = id && files.get(id)?.get(name.slice(id.length + 1));
            if (!content) {
              next();
              return;
            }
            const type = TYPES[name.slice(name.lastIndexOf(".") + 1)];
            response.setHeader("Content-Type", type ?? "application/octet-stream");
            response.end(content);
          })
          .catch(next);
      });
    },
  };
}
