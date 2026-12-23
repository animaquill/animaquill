import { readFileSync } from "node:fs";
import { AI_RELAY_META } from "@animaquill/host/ai-relay";
import { webApp } from "@animaquill/web/vite";
import { defineConfig } from "vite";

const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };

/**
 * The site of the editor on this computer, which goes into the package as it is. The server makes
 * the scene page as it starts, when it knows its port: see src/server.ts. The server itself is
 * built by vite.server.config.ts, first, because this one empties its folder. The fonts are a package
 * of their own (`@animaquill/fonts`), which stays where it is when the editor updates.
 */
export default defineConfig({
  plugins: [
    webApp({ main: "src/main.ts", fonts: false }),
    {
      // The server these files come from has a relay for AI services: the static site has none, and
      // its page says nothing.
      name: "animaquill-ai-relay",
      transformIndexHtml: (_html, { path }) =>
        path.endsWith("/index.html")
          ? [{ tag: "meta", attrs: { name: AI_RELAY_META, content: "1" }, injectTo: "head" }]
          : [],
    },
  ],
  define: { "import.meta.env.VITE_VERSION": JSON.stringify(version) },
  build: {
    outDir: "dist/site",
    emptyOutDir: true,
    // The code is open, and maps would only make the package bigger.
    sourcemap: false,
    // Monaco and the code of the compositor are large, and come in only when used.
    chunkSizeWarningLimit: 10_000,
  },
});
