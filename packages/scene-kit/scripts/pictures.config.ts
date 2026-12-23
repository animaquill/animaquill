import { defineConfig } from "@playwright/test";
import base from "../playwright.config.ts";

/** Runs pictures.spec.ts, which makes files and tests nothing: see there. */
export default defineConfig({
  ...base,
  testDir: ".",
  testMatch: "pictures.spec.ts",
  timeout: 300_000,
  retries: 0,
  webServer: { ...base.webServer, command: "node ../../scene/e2e/server.ts" } as never,
});
