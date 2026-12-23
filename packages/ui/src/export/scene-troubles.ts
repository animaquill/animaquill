import type { OutputIssue, RenderPlan } from "@animaquill/core";
import type { SceneEars } from "./compositor.ts";

/**
 * What the code of scenes runs into while they are rendered out of sight, for an export, a check
 * before one, or its dialog. A scene whose code failed goes on with the picture it has, so the
 * frames go through and only this says that something is wrong with them.
 */

/** What a scene says it ran into, as far as it counts here. See `SceneProblem` of the scenes. */
export interface SceneTrouble {
  readonly kind: string;
  readonly code?: string;
  readonly message?: string;
  readonly target?: string;
  readonly file?: string;
  readonly line?: number;
}

/** Codes for a file or an asset of the project that a scene asks for and that is not there. */
const NOT_THERE = new Set(["missing-asset", "missing-entry", "missing-file"]);
/** So many are kept: with more of them the first ones say it. */
const MOST_TROUBLES = 20;
const MOST_CHARACTERS = 300;

/** What a problem of a scene makes of its picture; nothing where it most likely changes nothing. */
export function troubleOf({
  kind,
  code,
}: Pick<SceneTrouble, "kind" | "code">): "scene-error" | "scene-missing" | undefined {
  if (kind === "error" || kind === "rejection") return "scene-error";
  if (kind === "resource" || (code !== undefined && NOT_THERE.has(code))) return "scene-missing";
  return undefined;
}

/** A problem as it came in a message of the sandbox, checked like everything from there. */
export function ownTrouble(raw: unknown): SceneTrouble | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const { kind, code, message, target, file, line } = raw as Record<string, unknown>;
  if (typeof kind !== "string") return undefined;
  const words = (value: unknown) =>
    typeof value === "string" ? value.slice(0, MOST_CHARACTERS) : undefined;
  const said = { code: words(code), message: words(message), target: words(target) };
  return {
    kind,
    ...(said.code !== undefined && { code: said.code }),
    ...(said.message !== undefined && { message: said.message }),
    ...(said.target !== undefined && { target: said.target }),
    ...(typeof file === "string" && { file: file.slice(0, MOST_CHARACTERS) }),
    ...(typeof line === "number" && Number.isInteger(line) && { line }),
  };
}

/** Tells of what the scenes of a compositor run into, see `ExportCompositorOptions.heard`. */
export const earsFor = (tell: (layer: string, trouble: SceneTrouble) => void): SceneEars => ({
  problem(layer, _, problem) {
    const trouble = ownTrouble(problem);
    if (trouble) tell(layer, trouble);
  },
  status() {},
});

function textOf({ kind, message, target, file, line, code }: SceneTrouble): string {
  if (troubleOf({ kind, ...(code !== undefined && { code }) }) === "scene-missing") {
    return target ?? file ?? "";
  }
  const at = file === undefined ? "" : ` (${file}${line === undefined ? "" : `:${line}`})`;
  return `${message ?? ""}${at}`.trim();
}

/** The troubles of one rendering, each clip and each thing once, from where it first showed. */
export class SceneTroubles {
  readonly #range: { readonly from: number; readonly to: number };
  readonly #found = new Map<string, OutputIssue>();

  constructor(range: { readonly from: number; readonly to: number }) {
    this.#range = range;
  }

  /**
   * `seconds` is the moment being rendered. A scene says the same thing once, however long it goes
   * on, so it counts until the clip ends. Whether it is a new one.
   */
  note(plan: Pick<RenderPlan, "layers">, layer: string, said: SceneTrouble, seconds: number) {
    const kind = troubleOf(said);
    const shown = plan.layers.find(({ id }) => id === layer);
    if (!kind || !shown) return false;
    const start = Math.max(shown.start, this.#range.from);
    const end = Math.min(shown.end, this.#range.to);
    // Scenes start a little before they show, and one that is not in the part does not count.
    if (start >= end) return false;
    const from = seconds < end ? Math.max(seconds, start) : start;
    const text = textOf(said);
    const key = `${kind}\u0000${layer}\u0000${text}`;
    const known = this.#found.get(key);
    if (known ? known.from <= from : this.#found.size >= MOST_TROUBLES) return false;
    this.#found.set(key, { kind, from, to: end, text, layer });
    return known === undefined;
  }

  get issues(): readonly OutputIssue[] {
    return [...this.#found.values()].toSorted((a, b) => a.from - b.from);
  }
}
