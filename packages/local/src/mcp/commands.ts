import { FolderRefused, ProblemSet, type ProjectProblem } from "@animaquill/core";
import { fileProblemLine, problemLines } from "@animaquill/tools";
import { FolderProject } from "./folder-project.ts";
import type { ProjectPlace } from "./find.ts";
import {
  problemOfFile,
  problemsOfReading,
  readManual,
  readingTools,
  refusalText,
  withoutRevision,
} from "./reader.ts";
import { rangesOf } from "@animaquill/fonts/characters";

/**
 * The commands of the command line on a project folder, which read and write nothing but what they
 * print: `check`, `describe` and `guide`. Each says what it found in the words of the tools, which
 * are English, as AI and scripts read them.
 */

export interface Output {
  readonly out: (text: string) => void;
  readonly err: (text: string) => void;
}

/** A problem as `check --json` gives it. */
interface CheckedProblem {
  readonly severity: "error" | "warning" | "check";
  readonly code: string;
  readonly file?: string;
  /** Where in the file, as `tracks.0.clips.2.start`, or the property of the subject. */
  readonly path?: string;
  readonly line?: number;
  readonly subject?: string;
  /** What is wrong, in English. */
  readonly message: string;
}

/** The words of a line of the tools, after what `CheckedProblem` has apart. */
const messageOf = (line: string) => line.slice(line.indexOf(": ") + 2);

const checked = (problem: ProjectProblem, line: string): CheckedProblem => {
  const { severity, code, file, place, line: at, subject } = problem;
  return {
    severity,
    code,
    ...(file !== undefined && { file }),
    ...(place !== undefined && { path: place }),
    ...(at !== undefined && { line: at }),
    ...(subject && { subject: `${subject.kind} ${subject.id}` }),
    message: messageOf(line),
  };
};

async function opened(place: ProjectPlace, { err }: Output): Promise<FolderProject | undefined> {
  if (place.kind === "none") {
    err(place.reason.replace(/^error no-project: /, ""));
    return undefined;
  }
  try {
    return await FolderProject.open(place.root);
  } catch (error) {
    err(refusalText(place.root, error));
    if (error instanceof FolderRefused)
      for (const problem of error.problems) err(fileProblemLine(problemOfFile(problem)));
    return undefined;
  }
}

/**
 * `animaquill check [--json]`: what is wrong with the project that the project alone tells, as the
 * editor reads the folder. Exits with 1 when there is an error, 2 when there is no project.
 */
export async function check(place: ProjectPlace, json: boolean, output: Output): Promise<number> {
  const project = await opened(place, output);
  if (!project) return 2;
  try {
    const { reading, store } = project;
    const problems = new ProblemSet({ characters: rangesOf });
    problems.update(store.getState());
    problems.report("folder", "folder", problemsOfReading(reading));
    const state = store.getState();
    const found = problems.all().map((problem) => ({
      problem,
      lines: problemLines(state, problem),
    }));
    const errors = found.filter(({ problem }) => problem.severity === "error").length;
    if (json) {
      const list = found.map(({ problem, lines }) => checked(problem, lines[0] ?? ""));
      output.out(JSON.stringify({ root: project.root, errors, problems: list }, null, 2));
    } else {
      output.out(
        `${errors} errors, ${found.length - errors} warnings and checks in ${project.root}`,
      );
      for (const { lines } of found) output.out(lines.join("\n"));
    }
    return errors > 0 ? 1 : 0;
  } finally {
    project.destroy();
  }
}

/**
 * `animaquill describe`: what the project is, as aq_project_status and aq_timeline_read say it. Files
 * that could not be read come first, what they hold is not described, and it exits with 1.
 */
export async function describe(place: ProjectPlace, output: Output): Promise<number> {
  const project = await opened(place, output);
  if (!project) return 2;
  try {
    const { reading, store } = project;
    const lost = reading.lost.flatMap(({ problems }) => problems.map(problemOfFile));
    if (lost.length > 0) {
      output.err(`${reading.lost.length} files could not be read, and are not described:`);
      for (const problem of lost) output.err(fileProblemLine(problem));
    }
    const tools = readingTools(store, problemsOfReading(reading));
    const run = (name: string, args: unknown) =>
      tools.find((tool) => tool.name === name)?.run(args);
    const status = await run("aq_project_status", {});
    output.out(withoutRevision(status?.text ?? ""));
    for (const timeline of Object.keys(store.getState().timelines).toSorted()) {
      const read = await run("aq_timeline_read", { timeline });
      if (read && !read.isError) output.out(`\n${withoutRevision(read.text)}`);
    }
    return status?.isError || lost.length > 0 ? 1 : 0;
  } finally {
    project.destroy();
  }
}

/** `animaquill guide [<topic>] [--query <words>]`: the manual, as aq_guide reads it. Needs no project. */
export async function guide(
  topic: string | undefined,
  query: string | undefined,
  output: Output,
): Promise<number> {
  const result = await readManual({
    ...(topic !== undefined && { topic }),
    ...(query !== undefined && { query }),
  });
  (result.isError ? output.err : output.out)(result.text);
  return result.isError ? 1 : 0;
}
