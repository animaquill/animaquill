import { defineConfig, devices } from "@playwright/test";
import { EDITOR, HEALTH } from "../scene/e2e/hosts.ts";

// The kit in the real scene runtime, on the test sites of that package. What it does to a page goes
// for any browser; the pictures of the examples need one that can capture, see AQ_CHROME there.
const executablePath = process.env["AQ_CHROME"];

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  retries: process.env["CI"] ? 1 : 0,
  reporter: process.env["CI"] ? [["list"], ["github"]] : "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: EDITOR,
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
    launchOptions: {
      args: ["--site-per-process", "--enable-experimental-web-platform-features"],
      ...(executablePath && { executablePath }),
    },
  },
  webServer: {
    command: "node ../scene/e2e/server.ts",
    url: HEALTH,
    reuseExistingServer: true,
  },
});
