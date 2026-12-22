import { describe, expect, it } from "vitest";
import { createProject } from "@animaquill/schema";
import type { FileChange } from "./merge-files.ts";
import { mergeInRounds, type MergeRound } from "./merge-rounds.ts";
import { ProjectStore, folderBatch, type MergeResult } from "./store.ts";

const BATCH = folderBatch("1");
const STATE = ProjectStore.create(createProject({ name: "合并" })).getState();

describe("merging a batch in rounds", () => {
  /** A project that refuses any batch with code/bad.js, and says so, as `mergeFiles` would. */
  const refusing = () => {
    const merges: string[][] = [];
    const store = {
      getState: () => STATE,
      mergeFiles(changes: readonly FileChange[]): MergeResult {
        merges.push(changes.map(({ path }) => path));
        if (changes.some(({ path }) => path === "code/bad.js")) {
          const problem = {
            severity: "error" as const,
            code: "merge-would-break",
            file: "code/bad.js",
            message: "",
          };
          const error = { code: "merge-would-break" as const, params: {}, problems: [problem] };
          return { ok: false, error, files: [] };
        }
        return {
          ok: true,
          revision: 1,
          results: [],
          patches: [],
          state: STATE,
          files: [],
          problems: [],
          conflicts: [],
          kept: [],
          held: [],
        };
      },
    };
    return { store, merges };
  };

  it("leaves out the files a refusal names, and merges the rest", () => {
    const { store, merges } = refusing();
    const batch = ["code/a.js", "code/bad.js", "code/c.js"].map((path) => ({
      path,
      base: "x\n",
      text: "y\n",
    }));
    const rounds: MergeRound[] = [];
    mergeInRounds(store as never, batch, { origin: BATCH, baseOf: undefined }, (round) =>
      rounds.push(round),
    );
    expect(merges).toEqual([
      ["code/a.js", "code/bad.js", "code/c.js"],
      ["code/a.js", "code/c.js"],
    ]);
    expect(rounds.map((round) => [round.ok, round.changes.map(({ path }) => path)])).toEqual([
      [false, ["code/bad.js"]],
      [true, ["code/a.js", "code/c.js"]],
    ]);
  });

  it("tries a single file only once", () => {
    const { store, merges } = refusing();
    const rounds: MergeRound[] = [];
    const batch = [{ path: "code/bad.js", base: "x\n", text: "y\n" }];
    mergeInRounds(store as never, batch, { origin: BATCH, baseOf: undefined }, (round) =>
      rounds.push(round),
    );
    expect(merges).toHaveLength(1);
    expect(rounds.map(({ ok }) => ok)).toEqual([false]);
  });

  it("goes file by file where a refusal names none, and asks about the files left out", () => {
    const asked: string[] = [];
    let calls = 0;
    const fake = {
      getState: () => STATE,
      mergeFiles(
        changes: readonly FileChange[],
        options: { baseOf?: ((path: string) => string | undefined) | undefined },
      ): MergeResult {
        calls += 1;
        if (changes.length > 1) {
          return {
            ok: false,
            error: { code: "merge-unsettled", params: {}, problems: [] },
            files: [],
          };
        }
        for (const path of ["a.js", "b.js"].map((name) => `code/${name}`)) {
          asked.push(`${changes[0]?.path} ${path}=${options.baseOf?.(path)}`);
        }
        return {
          ok: true,
          revision: calls,
          results: [],
          patches: [],
          state: STATE,
          files: [],
          problems: [],
          conflicts: [],
          kept: [],
          held: [],
        };
      },
    };
    const batch = [
      { path: "code/a.js", base: "a\n", text: "A\n" },
      { path: "code/b.js", base: "b\n", text: "B\n" },
    ];
    const rounds: MergeRound[] = [];
    mergeInRounds(
      fake as never,
      batch,
      { origin: BATCH, baseOf: (path) => `old ${path}` },
      (round) => rounds.push(round),
    );
    expect(rounds.map((round) => [round.ok, round.changes.map(({ path }) => path)])).toEqual([
      [true, ["code/a.js"]],
      [true, ["code/b.js"]],
    ]);
    // What a file outside a merge holds is what the batch has of it.
    expect(asked).toEqual([
      "code/a.js code/a.js=old code/a.js",
      "code/a.js code/b.js=B\n",
      "code/b.js code/a.js=A\n",
      "code/b.js code/b.js=old code/b.js",
    ]);
  });
});
