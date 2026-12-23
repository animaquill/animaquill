import { CATALOG, type CatalogFont } from "@animaquill/fonts";
import { isSameHash } from "@animaquill/schema";
import type { ProjectState } from "../model.ts";
import type {
  CommandCall,
  CommandFailure,
  CommandResult,
  ExecuteOptions,
  ProjectStore,
} from "../store.ts";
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
 * Fonts of the editor whose asset the commands themselves add, where the file of it goes: as what
 * fixes a font that is not in the project does. Their file has to come too.
 */
function fontsAdded(before: ProjectState, after: ProjectState): readonly CatalogFont[] {
  if (before.assets === after.assets) return NONE;
  const has = (state: ProjectState, { hash }: CatalogFont, path: string) =>
    Object.values(state.assets ?? {}).some(
      (asset) => asset.path === path && asset.hash !== undefined && isSameHash(asset.hash, hash),
    );
  return CATALOG.filter((font) => {
    const path = fontPath(font);
    return has(after, font, path) && !has(before, font, path);
  });
}

/** Gets fonts for a change, or says why it cannot be: one thing to put right, with every font it is about. */
async function failureOf(
  fonts: readonly CatalogFont[],
  bring: BringFonts,
): Promise<CommandFailure | undefined> {
  const lacking = await bring(fonts);
  const [first] = lacking;
  if (!first) return undefined;
  const { reason } = first;
  const own = lacking.filter((one) => one.reason === reason).map(({ font }) => font);
  const params = { reason, fonts: own.map(({ label }) => label), paths: own.map(fontPath) };
  return { code: "font-unavailable", params };
}

/**
 * For a change that is only worked out right when it is written, such as where a new scene goes:
 * gets the fonts of the editor that `calls`, the part of it that uses them, start to use. Resolves
 * to what goes first in the same step, or to why nothing may be written.
 */
export async function fontsBefore(
  store: Pick<ProjectStore, "getState" | "executeBatch">,
  calls: readonly CommandCall[],
  bring: BringFonts,
): Promise<
  | { readonly ok: true; readonly calls: readonly CommandCall[] }
  | { readonly ok: false; readonly error: CommandFailure }
> {
  const before = store.getState();
  const trial = store.executeBatch(calls, { dryRun: true });
  if (!trial.ok) return trial;
  const missing = fontsMissing(before, trial.state);
  const error = missing.length > 0 ? await failureOf(missing, bring) : undefined;
  return error ? { ok: false, error } : { ok: true, calls: fontCalls(store.getState(), missing) };
}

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
  /** Fonts that come along although they were used before, see `fontsLackedBy`. */
  also: readonly CatalogFont[] = NONE,
): Promise<WithFontsResult> {
  const before = store.getState();
  const revision = store.revisionId;
  const trial = store.executeBatch(calls, { ...options, dryRun: true });
  if (!trial.ok) return { ...trial, fonts: NONE };
  const missing = [...new Set([...fontsMissing(before, trial.state), ...also])];
  const coming = [...missing, ...fontsAdded(before, trial.state)];
  const waits = coming.length > 0 && options.dryRun !== true;
  if (waits) {
    const error = await failureOf(coming, bring);
    if (error) return { ok: false, error, fonts: NONE };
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
