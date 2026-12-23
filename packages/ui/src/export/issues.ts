import {
  buildMixPlan,
  buildRenderPlan,
  outputProblems,
  type OutputQuery,
  type ProjectProblem,
  type ProjectState,
} from "@animaquill/core";
import type { MediaStore } from "@animaquill/host";
import type { ExportFailure } from "./words.ts";

/**
 * What is wrong in the project that an export would run into, before it starts: so that nobody finds
 * out minutes later. What only rendering tells, see `sampleEncoding`.
 */

/** A clip whose file is not there. */
export interface MissingIn {
  readonly layer: string;
  /** On the timeline, in seconds. */
  readonly start: number;
  readonly end: number;
  readonly failure: ExportFailure;
}

/** The clips of a timeline that show or sound from a file which is not on this device. */
export async function missingIn(
  state: ProjectState,
  timeline: string,
  media: Pick<MediaStore, "get">,
): Promise<readonly MissingIn[]> {
  const plan = buildRenderPlan(state, timeline);
  const shown = (plan?.layers ?? []).flatMap(({ id, start, end, source }) =>
    source.kind === "image" || source.kind === "video"
      ? [{ layer: id, start, end, file: source.file }]
      : [],
  );
  const heard = buildMixPlan(state, timeline).sounds.flatMap(({ id, start, end, file, made }) =>
    // Code makes this one when it is needed.
    made ? [] : [{ layer: id, start, end, file }],
  );
  const there = new Map<string, Promise<boolean>>();
  const isThere = (file: string) => {
    const known =
      there.get(file) ??
      media.get(file).then(
        (blob) => blob !== undefined,
        () => false,
      );
    there.set(file, known);
    return known;
  };
  const found = new Map<string, MissingIn>();
  for (const { layer, start, end, file } of [...shown, ...heard]) {
    if (found.has(layer) || (await isThere(file))) continue;
    found.set(layer, { layer, start, end, failure: { reason: "missing-file", layer, file } });
  }
  return [...found.values()];
}

/** The problems of the project that show or sound in a part of it, those that failed first. */
export function problemsIn(
  state: ProjectState,
  problems: readonly ProjectProblem[],
  query: OutputQuery,
): readonly ProjectProblem[] {
  // Code that failed says nothing of what it does to an export: the picture it leaves is wrong.
  const failed = problems.flatMap((problem) =>
    problem.severity === "error" && problem.subject?.kind === "clip" && !problem.affectsOutput
      ? [{ marked: { ...problem, affectsOutput: "both" as const }, problem }]
      : [{ marked: problem, problem }],
  );
  const within = new Set(
    outputProblems(
      state,
      failed.map(({ marked }) => marked),
      query,
    ),
  );
  const found = failed.flatMap(({ marked, problem }) => (within.has(marked) ? [problem] : []));
  const rank = ({ severity }: ProjectProblem) => (severity === "error" ? 0 : 1);
  return found.toSorted((a, b) => rank(a) - rank(b));
}
