import type { CatalogFont } from "@animaquill/fonts";
import type { CommandCall, CommandResult, ExecuteOptions, ProjectStore } from "../store.ts";
import { fontCalls, fontPath, fontsMissing } from "./fonts.ts";

/**
 * Why the file of a font is not in the project: it did not come ("download"), the folder waits for
 * people to allow it ("access"), another file is in its place ("occupied"), or it could not be
 * written, as on a full disk ("write").
 */
export type FontTrouble = "download" | "access" | "occupied" | "write";

export interface LackingFont {
  readonly font: CatalogFont;
  readonly reason: FontTrouble;
}

/**
 * Puts the files of fonts of the editor where the project keeps its files, and resolves to those it
 * could not, for a change that needs them.
 */
export type BringFonts = (fonts: readonly CatalogFont[]) => Promise<readonly LackingFont[]>;

/** What came of a change, with the fonts that came into the project with it. */
export type WithFontsResult = CommandResult & { readonly fonts: readonly CatalogFont[] };

const NONE: readonly CatalogFont[] = [];

/**
 * Runs commands as one step, as `executeBatch` does, together with the fonts of the editor they
 * start to use: tried first, then the files come, and then it is all written at once. Where a file
 * cannot be had, nothing is written (`font-unavailable`). A dry run finds the same changes and gets
 * no files. `results`, and which command failed, are about the commands given.
 *
 * It asks the store twice, always, so that a change people were asked about goes the same way when
 * it is written as when they saw it. Without fonts to get, it is done before it returns.
 */
export async function executeWithFonts(
  store: Pick<ProjectStore, "getState" | "executeBatch" | "revisionId">,
  calls: readonly CommandCall[],
  options: ExecuteOptions,
  bring: BringFonts,
): Promise<WithFontsResult> {
  const before = store.getState();
  const revision = store.revisionId;
  const trial = store.executeBatch(calls, { ...options, dryRun: true });
  if (!trial.ok) return { ...trial, fonts: NONE };
  const missing = fontsMissing(before, trial.state);
  const waits = missing.length > 0 && options.dryRun !== true;
  if (waits) {
    const lacking = await bring(missing);
    const [first] = lacking;
    if (first) {
      // One thing to put right at a time, with every font it is about.
      const { reason } = first;
      const own = lacking.filter((one) => one.reason === reason).map(({ font }) => font);
      const params = { reason, fonts: own.map(({ label }) => label), paths: own.map(fontPath) };
      return {
        ok: false,
        error: { code: "font-unavailable", params },
        fonts: NONE,
      };
    }
  }
  const first = fontCalls(store.getState(), missing);
  const result = store.executeBatch([...first, ...calls], {
    ...options,
    // What others changed while the files came was not there when this change was tried.
    ...(waits && options.baseRevision === undefined && { baseRevision: revision }),
  });
  if (result.ok) {
    return { ...result, results: result.results.slice(first.length), fonts: missing };
  }
  const { index, ...error } = result.error;
  const own = index === undefined || index < first.length ? {} : { index: index - first.length };
  return { ok: false, error: { ...error, ...own }, fonts: NONE };
}
