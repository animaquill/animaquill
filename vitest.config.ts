import { configDefaults, defineConfig } from "vitest/config";

/**
 * Tests that measure how long something takes are in `*.perf.test.ts`, and run on their own with
 * `pnpm test:perf`: on a busy machine they fail for no reason of their own, and they are slow.
 * CI runs them, see vitest.perf.config.ts.
 */
export const PERF = "packages/*/src/**/*.perf.test.{ts,tsx}";

export default defineConfig({
  test: {
    include: ["packages/*/src/**/*.test.{ts,tsx}", "scripts/**/*.test.ts"],
    exclude: [...configDefaults.exclude, PERF],
    // For what hangs. Going through the whole manual, or a project with thousands of clips, takes
    // seconds of its own on a busy machine; how fast things are is for the tests of `PERF`.
    testTimeout: 20_000,
    // Every command the tests give keeps to what the registry of operations says of it.
    setupFiles: ["packages/core/src/declared.setup.ts"],
  },
});
