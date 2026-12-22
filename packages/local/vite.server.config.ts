import { scenePageTemplate } from "@animaquill/web/vite";
import { defineConfig } from "vite";
import { thirdPartyLicenses } from "./vite-plugins/licenses.ts";

/**
 * The command line and the server, with what they take from the other packages, as files that Node
 * runs as they are: the package depends on nothing. Next to them the scene page (see src/server.ts).
 */
export default defineConfig({
  build: {
    ssr: true,
    outDir: "dist",
    emptyOutDir: true,
    target: "node22",
    minify: false,
    sourcemap: false,
    rolldownOptions: {
      input: { cli: "src/bin.ts" },
      output: {
        entryFileNames: "[name].js",
        chunkFileNames: "[name]-[hash].js",
        banner: (chunk) => (chunk.name === "cli" ? "#!/usr/bin/env node" : ""),
      },
    },
  },
  ssr: { noExternal: true },
  plugins: [
    thirdPartyLicenses(),
    {
      name: "animaquill-scene-page-template",
      generateBundle() {
        this.emitFile({ type: "asset", fileName: "scene.html", source: scenePageTemplate() });
      },
    },
  ],
});
