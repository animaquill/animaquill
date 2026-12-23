import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { isDone, tableOf, type TaskResult } from "./report.ts";

/**
 * Runs the tasks of tasks.ts through the assistant of the editor, in a browser, and says how each
 * went. See README.md. The key only goes through the environment: never on a command line, and it is
 * taken out of everything that is written.
 */

const HERE = fileURLToPath(new URL(".", import.meta.url));
const ROOT = resolve(HERE, "../..");
const IDS = ["sky", "faster", "cut", "path", "sound", "portrait"];

const { values } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== "--"),
  options: {
    model: { type: "string" },
    url: { type: "string" },
    "key-file": { type: "string" },
    protocol: { type: "string", default: "openai" },
    task: { type: "string", multiple: true },
    say: { type: "string" },
    from: { type: "string" },
    wait: { type: "boolean", default: false },
    tokens: { type: "string" },
    recorded: { type: "boolean", default: false },
    compare: { type: "string" },
    out: { type: "string" },
    minutes: { type: "string", default: "45" },
    help: { type: "boolean", default: false },
  },
});

const stop = (why: string): never => {
  console.error(why);
  process.exit(2);
};

if (values.help) {
  console.log(readFileSync(join(HERE, "README.md"), "utf8"));
  process.exit(0);
}

const tasks = (values.task ?? IDS).flatMap((ids) => ids.split(","));
const unknown = tasks.filter((id) => !IDS.includes(id));
if (unknown.length > 0) stop(`没有这个任务：${unknown.join("、")}。有的是 ${IDS.join("、")}。`);
if (values.protocol !== "openai" && values.protocol !== "anthropic")
  stop("--protocol 只能是 openai 或 anthropic。");

if (values.recorded && values.say) stop("--say 要用真模型，不能和 --recorded 一起。");
if (values.say && values.task) stop("--say 和 --task 只能给一个。");
if (!values.say && (values.from || values.wait)) stop("--from 和 --wait 要和 --say 一起用。");
for (const path of [values.say, values.from])
  if (path !== undefined && !existsSync(path)) stop(`没有这个文件：${path}`);

if (values.tokens && !(Number(values.tokens) > 0)) stop("--tokens 要是一个大于 0 的数。");

const recorded = values.recorded;
const url = recorded ? "https://recorded.example.com/v1" : (values.url ?? process.env.AQ_EVAL_URL);
const key = recorded
  ? "sk-recorded-answers"
  : values["key-file"]
    ? readFileSync(values["key-file"], "utf8").trim()
    : process.env.AQ_EVAL_KEY;
const model = recorded ? "recorded" : (values.model ?? process.env.AQ_EVAL_MODEL);
if (!url || !key || !model)
  stop("要用真模型跑，给出 --url、--model，和 key（--key-file 或环境变量 AQ_EVAL_KEY）。");

const RUNS = join(ROOT, "ai-eval-runs");
const name = `${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}-${(model as string).replace(/[^\w.-]+/g, "_")}`;
const out = resolve(values.out ?? join(RUNS, name));

const resultsIn = (folder: string): TaskResult[] =>
  IDS.map((id) => join(folder, `${id}.json`))
    .filter((file) => existsSync(file))
    .map((file) => JSON.parse(readFileSync(file, "utf8")) as TaskResult);

/** The run to compare with: the folder given, or the newest earlier one of the same model. */
function earlier(): string | undefined {
  if (values.compare && values.compare !== "last") return resolve(values.compare);
  if (!existsSync(RUNS)) return undefined;
  return readdirSync(RUNS)
    .toSorted()
    .toReversed()
    .map((folder) => join(RUNS, folder))
    .filter((folder) => folder !== out)
    .find((folder) => {
      const results = resultsIn(folder);
      return results.some((result) => result.model === model && tasks.includes(result.task));
    });
}

const before = values.say ? undefined : earlier();
mkdirSync(out, { recursive: true });
const ran = spawnSync(
  "pnpm",
  [
    "--filter",
    "@animaquill/ui",
    "exec",
    "playwright",
    "test",
    "e2e/ai-eval.spec.ts",
    "--workers=1",
  ],
  {
    cwd: ROOT,
    stdio: "inherit",
    env: {
      ...process.env,
      AQ_EVAL_OUT: out,
      AQ_EVAL_TASKS: values.say ? "" : tasks.join(","),
      ...(values.say && { AQ_EVAL_SAY: resolve(values.say) }),
      ...(values.from && { AQ_EVAL_FROM: resolve(values.from) }),
      ...(values.tokens && { AQ_EVAL_TOKENS: values.tokens }),
      ...(values.wait && { AQ_EVAL_WAITS: "1" }),
      AQ_EVAL_URL: url,
      AQ_EVAL_KEY: key,
      AQ_EVAL_MODEL: model,
      AQ_EVAL_PROTOCOL: values.protocol,
      AQ_EVAL_MINUTES: values.minutes,
      ...(recorded && { AQ_EVAL_RECORDED: "1" }),
    },
  },
);

if (values.say) {
  console.log(`记录、画面和项目：${out}`);
  process.exit(ran.status ?? 1);
}
const results = resultsIn(out).filter(({ task }) => tasks.includes(task));
const table = tableOf(results, before === undefined ? [] : resultsIn(before), tasks);
writeFileSync(join(out, "table.txt"), `${table}\n`);
console.log(`\n${table}\n`);
if (before !== undefined) console.log(`对比：${before}`);
console.log(`记录和截图：${out}`);
const missing = tasks.length - results.length;
if (missing > 0) console.log(`${missing} 个任务没跑完，上面 Playwright 的输出里有原因。`);
process.exit(ran.status === 0 && results.every(isDone) && missing === 0 ? 0 : 1);
