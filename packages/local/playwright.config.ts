import { defineConfig, devices } from "@playwright/test";

/** A browser that can capture scenes. The one that comes with Playwright cannot yet. */
const executablePath = process.env["AQ_CHROME"];

/** Not the usual port: a copy of the editor people run on this computer keeps its own. */
const PORT = 7659;

/**
 * The editor on this computer, the way `npx animaquill` runs it: the built package and its server,
 * with every site on a name of its own under `localhost`.
 */
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  // CI runs a test that failed once more. One that passes the second time is listed as flaky at
  // the end of the run (and noted on the run, by the `github` reporter): it is not hidden, and
  // one that fails twice fails the run. Where people run them it is not tried again.
  retries: process.env["CI"] ? 1 : 0,
  // The machines of CI take about twice as long for the same.
  ...(process.env["CI"] && { timeout: 60_000 }),
  reporter: process.env["CI"] ? [["list"], ["github"]] : "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: `http://animaquill.localhost:${PORT}`,
    viewport: { width: 1440, height: 900 },
    headless: !process.env["AQ_HEADED"],
    launchOptions: {
      ignoreDefaultArgs: ["--hide-scrollbars"],
      // A frame per process as in people's browsers, and folders a page can write without asking,
      // as people allow, see folder-support.ts of the editor's tests.
      args: ["--site-per-process", "--enable-experimental-web-platform-features"],
      ...(executablePath && { executablePath }),
    },
    trace: process.env["CI"] ? "retain-on-failure" : "off",
  },
  webServer: {
    command: `pnpm build && node dist/cli.js --no-open --port ${PORT}`,
    // Not an address: the server sends `127.0.0.1` on to its name under `localhost`. Browsers know
    // such a name by themselves, but Node.js asks the network's DNS, and there not all answer it.
    port: PORT,
    reuseExistingServer: !process.env["CI"],
    timeout: 180_000,
  },
});
