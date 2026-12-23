import {
  executeWithFonts,
  type CommandCall,
  type ExecuteOptions,
  type WithFontsResult,
} from "@animaquill/core";
import { failed, type Call } from "./context.ts";
import { CLOSED, STOPPED_FONTS } from "./refusals.ts";
import type { ToolResult } from "./types.ts";

/** Thrown past what waits for fonts, where nothing may be written any more. */
class Gone extends Error {
  readonly result: ToolResult;
  constructor(result: ToolResult) {
    super(result.text);
    this.result = result;
  }
}

/**
 * Runs commands of a tool as one step, with the fonts of the editor they start to use: see
 * `executeWithFonts`. Their files can take a while to come, and by then the task can have stopped,
 * or the project be closed: then it says so, and nothing is written.
 */
export async function runWithFonts(
  { store, host }: Pick<Call, "store" | "host">,
  calls: readonly CommandCall[],
  options: ExecuteOptions,
): Promise<{ readonly result: WithFontsResult } | { readonly refused: ToolResult }> {
  const bring = host.bringFonts;
  if (!bring) return { result: { ...store.executeBatch(calls, options), fonts: [] } };
  const open = host.store();
  try {
    const result = await executeWithFonts(store, calls, options, async (fonts) => {
      const lacking = await bring(fonts);
      if (host.stopped?.() === true) throw new Gone(failed(STOPPED_FONTS));
      if (host.store() !== open) throw new Gone(failed(CLOSED));
      return lacking;
    });
    return { result };
  } catch (error) {
    if (error instanceof Gone) return { refused: error.result };
    throw error;
  }
}

/** The line of a result about the fonts that came into the project. */
export const fontsLine = ({ fonts }: WithFontsResult): readonly string[] =>
  fonts.length > 0 ? [`added fonts: ${fonts.map(({ label }) => label).join(", ")}`] : [];
