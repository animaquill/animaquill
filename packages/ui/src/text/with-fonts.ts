import {
  executeWithFonts,
  type BringFonts,
  type CommandCall,
  type CommandResult,
  type ExecuteOptions,
  type ProjectStore,
} from "@animaquill/core";
import type { CatalogFont } from "@animaquill/fonts";

/**
 * Runs commands of people that can start to use a font, as one step with the fonts: what saves the
 * code of a scene, puts in text or sets its font goes through here. Without a font to get it is done
 * before this returns. The project can close while a font is on its way: then nothing happens.
 */
export type RunWithFonts = (
  store: ProjectStore,
  calls: readonly CommandCall[],
  options?: ExecuteOptions,
  also?: readonly CatalogFont[],
) => Promise<CommandResult | undefined>;

export const runWithFonts =
  (bring: BringFonts, isOpen: (store: ProjectStore) => boolean): RunWithFonts =>
  async (store, calls, options = {}, also = []) => {
    let closed = false;
    const bringing: BringFonts = async (fonts) => {
      const lacking = await bring(fonts);
      closed = !isOpen(store);
      return closed ? fonts.map((font) => ({ font, reason: "write" })) : lacking;
    };
    const result = await executeWithFonts(store, calls, options, bringing, also);
    return closed ? undefined : result;
  };
