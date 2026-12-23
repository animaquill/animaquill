import {
  ProblemSet,
  ProjectStore,
  FolderRefused,
  withId,
  type FolderReading,
  type ProjectProblem,
} from "@animaquill/core";
import { rangesOf } from "@animaquill/fonts/characters";
import { createProject, type Problem } from "@animaquill/schema";
import {
  CallerState,
  createToolset,
  type BridgeResult,
  fileProblemLine,
  type Tool,
} from "@animaquill/tools";
import { FolderProject } from "./folder-project.ts";

/**
 * The tools that only read, on the files of a project folder, where no editor has it open: the same
 * tools and words as in the editor, which `animaquill mcp` answers with itself, and the command line
 * describes with. The manual needs no project at all.
 */

/** The tools whose answers the files of the folder have. What only a running editor knows is not here. */
export const FOLDER_TOOLS: ReadonlySet<string> = new Set([
  "aq_project_status",
  "aq_timeline_read",
  "aq_object_read",
  "aq_search",
  "aq_file_read",
  "aq_check_run",
]);

/** What a tool says, without the revision it starts with: nothing can be sent back with it here. */
export const withoutRevision = (text: string): string => text.replace(/^rev [^\n]*\n/, "");

/** A problem of a file that did not come in, or only partly, as the editor lists it. */
export const problemOfFile = ({ severity, code, file, path, message }: Problem): ProjectProblem =>
  withId({
    source: "folder",
    severity,
    code,
    params: {},
    file,
    ...(path !== undefined && path !== "" && { place: path }),
    detail: message,
  });

export const problemsOfReading = ({ lost, warnings }: FolderReading): readonly ProjectProblem[] => [
  ...lost.flatMap(({ problems }) => problems.map(problemOfFile)),
  ...warnings.map(problemOfFile),
];

/** The tools that only read, on a store, with what reading its folder found among the problems. */
export function readingTools(
  store: ProjectStore,
  found: readonly ProjectProblem[] = [],
): readonly Tool[] {
  const problems = new ProblemSet({ characters: rangesOf });
  problems.report("folder", "folder", found);
  return createToolset(
    {
      store: () => store,
      origin: () => "nobody",
      problems: () => {
        problems.update(store.getState());
        return problems;
      },
    },
    new CallerState(),
  );
}

let manual: Tool | undefined;

/** A page of the manual, as aq_guide gives it: the same for every project, so an empty one does. */
export async function readManual(args: unknown): Promise<BridgeResult> {
  manual ??= readingTools(ProjectStore.create(createProject({ name: "guide" }))).find(
    ({ name }) => name === "aq_guide",
  );
  const result = await manual?.run(args);
  if (!result) return { text: "error unknown-tool: aq_guide", isError: true };
  return { text: withoutRevision(result.text), isError: result.isError };
}

/** Why a folder cannot be read as a project, in English, each fault with its file and place. */
export function refusalText(root: string, error: unknown): string {
  if (!(error instanceof FolderRefused))
    return `${root} could not be read: ${(error as Error).message}`;
  const why = {
    "not-a-project": "it has no animaquill.json",
    "several-projects": "several folders in it have an animaquill.json",
    incomplete:
      "it was not written to the end: animaquill.json is empty or an export stopped short",
    "too-many-files": "it has more files than a project can have",
    "too-new": "a newer AnimaQuill wrote it, in a format this version does not know",
    invalid: "animaquill.json does not fit the format",
  }[error.reason];
  return `${root} cannot be opened as an AnimaQuill project: ${why}`;
}

/** Reads one folder for a session: again for each call, and the same project while nothing changed. */
export class FolderReader {
  readonly #root: string;
  #open: { readonly project: FolderProject; readonly tools: readonly Tool[] } | undefined;

  constructor(root: string) {
    this.#root = root;
  }

  async call(name: string, args: unknown): Promise<BridgeResult> {
    let project: FolderProject;
    try {
      project = await FolderProject.open(this.#root);
    } catch (error) {
      const problems = error instanceof FolderRefused ? error.problems : [];
      return {
        text: [
          `error no-project: ${refusalText(this.#root, error)}`,
          ...problems.map((problem) => fileProblemLine(problemOfFile(problem))),
        ].join("\n"),
        isError: true,
      };
    }
    // The same store while the files are the same: a cursor of a list is of the store it is from.
    const before = this.#open;
    const same = before?.project.stamp === project.stamp;
    if (same) project.destroy();
    else before?.project.destroy();
    const now =
      before && same
        ? before
        : { project, tools: readingTools(project.store, problemsOfReading(project.reading)) };
    this.#open = now;
    const result = await now.tools.find((tool) => tool.name === name)?.run(args);
    if (!result) return { text: `error unknown-tool: ${name}`, isError: true };
    const lost = name === "aq_check_run" ? [] : lostLines(now.project.reading);
    return {
      text: [...lost, withoutRevision(result.text)].join("\n"),
      isError: result.isError,
    };
  }

  close(): void {
    this.#open?.project.destroy();
    this.#open = undefined;
  }
}

/** What of the folder did not come in, for whoever reads the rest. */
function lostLines({ lost }: FolderReading): string[] {
  if (lost.length === 0) return [];
  return [
    `${lost.length === 1 ? "a file" : `${lost.length} files`} of the folder could not be read, and what follows is without ${lost.length === 1 ? "it" : "them"}:`,
    ...lost.flatMap(({ problems }) =>
      problems.map((each) => `  ${fileProblemLine(problemOfFile(each))}`),
    ),
  ];
}
