import {
  buildMixPlan,
  buildRenderPlan,
  outputProblems,
  type OutputQuery,
  type ProjectProblem,
  type ProjectState,
} from "@animaquill/core";
import type { MediaStore } from "@animaquill/host";
import { troubleOf } from "./scene-troubles.ts";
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

/** What the preview saw a scene run into, in the words `troubleOf` takes, or nothing for others. */
const troubleIn = ({ source, code, params }: ProjectProblem) =>
  source === "runtime" && code.startsWith("scene-")
    ? troubleOf({
        kind: code.slice("scene-".length),
        ...(typeof params["code"] === "string" && { code: params["code"] }),
      })
    : undefined;

/** The problems of the project that show or sound in a part of it, those that failed first. */
export function problemsIn(
  state: ProjectState,
  problems: readonly ProjectProblem[],
  query: OutputQuery,
): readonly ProjectProblem[] {
  // Code that failed says nothing of what it does to an export: the picture it leaves is wrong.
  const spoils = (problem: ProjectProblem) =>
    problem.severity === "error" || troubleIn(problem) !== undefined;
  const { from = 0, to = Number.POSITIVE_INFINITY } = query;
  const scenes = new Set(
    (buildRenderPlan(state, query.timeline)?.layers ?? []).flatMap(({ source, start, end }) =>
      source.kind === "scene" && start < to && end > from ? [source.scene] : [],
    ),
  );
  const failed = problems.map((problem) =>
    problem.subject?.kind === "clip" && !problem.affectsOutput && spoils(problem)
      ? { marked: { ...problem, affectsOutput: "both" as const }, problem }
      : { marked: problem, problem },
  );
  const within = new Set(
    outputProblems(
      state,
      failed.map(({ marked }) => marked),
      query,
    ),
  );
  // The same code fails in every clip that shows it, so that a problem of it names the scene.
  const inScene = ({ subject }: ProjectProblem) =>
    subject?.kind === "scene" && scenes.has(subject.id);
  const found = failed.flatMap(({ marked, problem }) =>
    within.has(marked) || (inScene(problem) && spoils(problem)) ? [problem] : [],
  );
  const rank = ({ severity }: ProjectProblem) => (severity === "error" ? 0 : 1);
  return found.toSorted((a, b) => rank(a) - rank(b));
}
