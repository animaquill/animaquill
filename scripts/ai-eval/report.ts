import type { Check } from "./tasks.ts";

/** What one run of a task came to, as `<任务>.json` in the folder of the run has it. */
export interface TaskResult {
  readonly task: string;
  readonly title: string;
  readonly model: string;
  readonly ok: boolean;
  readonly checks: readonly Check[];
  /** Answers of the model, calls of tools, and how many of those failed. */
  readonly rounds: number;
  readonly calls: number;
  readonly failed: number;
  readonly input: number;
  /** Of `input`, what the service had in its cache. */
  readonly cached: number;
  readonly output: number;
  readonly seconds: number;
  /** Where the picture of the finished work is, in the folder of the run. */
  readonly picture?: string;
}

/** How wide a text is in a terminal: Chinese takes two places. */
const widthOf = (text: string) =>
  [...text].reduce((width, char) => width + (/[\u1100-\u{3fffd}]/u.test(char) ? 2 : 1), 0);
const pad = (text: string, width: number) => text + " ".repeat(Math.max(0, width - widthOf(text)));

/** A number, and how it differs from the last run where that is known. */
const against = (now: number, before: number | undefined): string => {
  const said = now.toLocaleString("en-US");
  if (before === undefined || before === now) return said;
  const by = now - before;
  return `${said} (${by > 0 ? "+" : ""}${by.toLocaleString("en-US")})`;
};

const passed = (result: TaskResult) => (result.ok ? "成" : "没成");

/**
 * The results as a table, each number with what it was in the run before where there is one. `asked`
 * are the tasks of the run: one that left no result did not come to its end, and counts as not done.
 */
export function tableOf(
  results: readonly TaskResult[],
  before: readonly TaskResult[] = [],
  asked: readonly string[] = results.map(({ task }) => task),
): string {
  const rows = asked.map((id) => {
    const now = results.find(({ task }) => task === id);
    if (!now) return [id, "没跑完", ...Array.from({ length: 7 }, () => "")];
    const was = before.find(({ task }) => task === now.task);
    return [
      `${now.task} ${now.title}`,
      was && was.ok !== now.ok ? `${passed(now)}（上次${passed(was)}）` : passed(now),
      against(now.rounds, was?.rounds),
      against(now.calls, was?.calls),
      against(now.failed, was?.failed),
      against(now.input, was?.input),
      against(now.output, was?.output),
      against(now.seconds, was?.seconds),
      now.picture ?? "",
    ];
  });
  const head = ["任务", "结果", "轮", "工具", "出错", "输入 token", "输出 token", "秒", "截图"];
  const widths = head.map((title, at) =>
    Math.max(widthOf(title), ...rows.map((row) => widthOf(row[at] as string))),
  );
  const line = (cells: readonly string[]) =>
    cells
      .map((cell, at) => pad(cell, widths[at] as number))
      .join("  ")
      .trimEnd();
  const wrong = results.flatMap(({ task, checks }) =>
    checks
      .filter(({ ok }) => !ok)
      .map(({ name, found }) => `  ${task}：${name}${found ? `，实际${found}` : ""}`),
  );
  const unmeasured = results.flatMap(({ task, checks }) =>
    checks.filter((check) => check.unmeasured).map(({ name }) => `  ${task}：${name}`),
  );
  const done = results.filter(({ ok }) => ok).length;
  return [
    line(head),
    line(widths.map((width) => "-".repeat(width))),
    ...rows.map(line),
    "",
    `${done} / ${asked.length} 成`,
    ...(wrong.length > 0 ? ["没过的核对：", ...wrong] : []),
    ...(unmeasured.length > 0 ? ["没有量到、不能算过的核对：", ...unmeasured] : []),
  ].join("\n");
}

/** How many problems a result of `aq_check_run` lists as errors, by its lines. */
export const errorsIn = (text: string): readonly string[] =>
  text.split("\n").filter((line) => line.startsWith("E "));

/**
 * What a result of `aq_render_frames` says is wrong, a line each: the parts "code problems" and
 * "picture issues". Nothing where it has neither part: then it was not measured.
 */
export function issuesIn(text: string): readonly string[] | undefined {
  const lines = text.split("\n");
  let measured = false;
  let inside = false;
  const issues: string[] = [];
  for (const line of lines) {
    const head = /^(?:code problems|picture issues)\b.*?:(.*)$/.exec(line);
    if (head) {
      measured = true;
      inside = !/^\s*none/.test(head[1] ?? "");
    } else if (inside && /^\s*- /.test(line)) issues.push(line.trim());
    else if (inside && !/^\s/.test(line)) inside = false;
  }
  return measured ? issues : undefined;
}
