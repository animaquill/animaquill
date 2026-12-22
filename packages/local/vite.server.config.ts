import { thirdPartyLicenses } from "@animaquill/web/licenses";
import { scenePageTemplate } from "@animaquill/web/vite";
import { defineConfig } from "vite";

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
    // Smaller to download and faster to start; names stay, for what an error says.
    minify: false,
    sourcemap: false,
    rolldownOptions: {
      input: { cli: "src/bin.ts" },
      output: {
        entryFileNames: "[name].js",
        chunkFileNames: "[name]-[hash].js",
        minify: { compress: true, mangle: false, codegen: { removeWhitespace: true } },
        banner: (chunk) => (chunk.name === "cli" ? "#!/usr/bin/env node" : ""),
      },
    },
  },
  ssr: { noExternal: true },
  plugins: [
    thirdPartyLicenses({ adapted: false }).main,
    {
      name: "animaquill-scene-page-template",
      generateBundle() {
        this.emitFile({ type: "asset", fileName: "scene.html", source: scenePageTemplate() });
      },
    },
  ],
});
