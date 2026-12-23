import {
  entryOf,
  type ProjectState,
  INSTRUCTIONS_FILE,
  type WithFontsResult,
} from "@animaquill/core";
import { z } from "zod";
import { describeChanges } from "../changes.ts";
import { answer, failed, type Call } from "../context.ts";
import { failureText } from "../failures-en.ts";
import { missingLines } from "../loads.ts";
import { mostLike } from "../similar.ts";
import { fileConflict } from "../since.ts";
import { syntaxOf } from "../syntax.ts";
import { PARAM } from "../texts/index.ts";
import type { ToolDefinition } from "../tool.ts";
import type { ToolResult } from "../types.ts";
import { isNoCodeFile, textHash } from "./read.ts";
import { readWhole } from "../caller.ts";
import { notInFolder } from "../problems-en.ts";
import { fontsLine, runWithFonts } from "../with-fonts.ts";

/** How many changed lines a result shows, with what is around them. */
const MAX_SHOWN = 30;
const AROUND = 2;

/** What a result says of code besides its syntax; AGENTS.md is no code. */
const codeFacts = async (path: string, text: string): Promise<readonly string[]> =>
  path === INSTRUCTIONS_FILE ? [] : [`syntax: ${await syntaxOf(path, text)}`, RUNTIME];

const RUNTIME =
  "Errors it throws as it runs show in aq_render_frames, which shows its picture too, and in aq_check_run: both run it.";

/** What a change of a file is of, see `WriteTarget`. */
const fileOf = ({ path }: Readonly<Record<string, unknown>>) =>
  typeof path === "string" ? { file: path } : undefined;

const request = z.string().max(64).optional().describe(PARAM);

const missing = (state: ProjectState, path: string): ToolResult => {
  if (isNoCodeFile(state, path)) {
    return failed(
      `error not-a-code-file: ${path} is a document of the project or a file of an asset, not code. Nothing was written.`,
    );
  }
  const similar = mostLike(path, Object.keys(state.files));
  const hint = similar.length > 0 ? `\nsimilar: ${similar.join(" | ")}` : "";
  return failed(
    `error not-found: no code file ${JSON.stringify(path)}; create it with aq_file_write${hint}`,
  );
};

const linesWord = (count: number) => `${count} line${count === 1 ? "" : "s"}`;

type Written = Extract<WithFontsResult, { readonly ok: true }>;

/**
 * Writes a file as one step: the project after it, or what the result says about why not. A preview
 * for people to allow (`Call.preview`) writes nothing and counts as nothing written.
 */
async function write(
  call: Call,
  path: string,
  text: string,
  options: { readonly base?: string | undefined; readonly whole: boolean },
): Promise<{ readonly result: Written } | { readonly refused: ToolResult }> {
  const { base, whole } = options;
  const { store, host } = call;
  const ran = await runWithFonts(call, [{ type: "file.write", params: { path, text } }], {
    origin: host.origin(),
    ...(base !== undefined && { baseRevision: base }),
    ...(call.preview && { dryRun: true }),
  });
  if ("refused" in ran) return ran;
  const { result } = ran;
  if (result.ok && call.preview) return { result };
  if (result.ok) {
    if (path !== INSTRUCTIONS_FILE) call.caller.changedCode.add(path);
    // What the caller wrote all of, it knows all of; what it changed parts of, as it knew it before.
    const lines = text.split("\n").length;
    call.caller.readFile(
      path,
      store.revisionId,
      textHash(text),
      lines,
      whole ? [1, lines] : undefined,
    );
    call.caller.saw({ kind: "file", id: path }, store.revisionId);
    return { result };
  }
  const data = result.error.code === "conflict" ? fileConflict(call, path) : undefined;
  return { refused: failed(`error ${failureText(result.error)} Nothing was written.`, data) };
}

/** What a write changed: the file, and the fonts that came with it. */
const changesOf = (before: ProjectState, result: Written) =>
  describeChanges(
    before,
    result.state,
    result.patches.map(({ path }) => path),
  );

/** The lines that changed, with some around them, numbered as aq_file_read numbers them. */
function changedLines(before: string, after: string): readonly string[] {
  const old = before.split("\n");
  const lines = after.split("\n");
  let first = 0;
  while (first < old.length && first < lines.length && old[first] === lines[first]) first += 1;
  let fromEnd = 0;
  while (
    fromEnd < old.length - first &&
    fromEnd < lines.length - first &&
    old[old.length - 1 - fromEnd] === lines[lines.length - 1 - fromEnd]
  ) {
    fromEnd += 1;
  }
  const start = Math.max(0, first - AROUND);
  const end = Math.min(lines.length, lines.length - fromEnd + AROUND);
  const shown = lines.slice(start, Math.min(end, start + MAX_SHOWN));
  const numbered = shown.map((line, index) => `${String(start + index + 1).padStart(6)}→${line}`);
  return end - start > MAX_SHOWN
    ? [...numbered, `  … ${end - start - MAX_SHOWN} more changed lines`]
    : numbered;
}

/** Where a text that is not found exactly is most like: the line most like its first line. */
function closest(text: string, wanted: string): string {
  const first =
    wanted
      .split("\n")
      .find((line) => line.trim() !== "")
      ?.trim() ?? "";
  if (first === "") return "";
  const lines = text.split("\n");
  let best = -1;
  let bestScore = 0;
  const words = new Set(first.split(/\W+/).filter(Boolean));
  lines.forEach((line, index) => {
    const score = line.split(/\W+/).filter((word) => words.has(word)).length;
    if (score > bestScore) {
      best = index;
      bestScore = score;
    }
  });
  return best < 0
    ? ""
    : `\nmost like line ${best + 1}: ${JSON.stringify(lines[best]?.trim().slice(0, 160))}`;
}

const FileEditParams = z.strictObject({
  path: z.string().describe(PARAM),
  edits: z
    .array(
      z.strictObject({
        old_text: z.string().describe(PARAM),
        new_text: z.string().describe(PARAM),
        replace_all: z.boolean().optional().describe(PARAM),
      }),
    )
    .min(1)
    .max(20)
    .describe(PARAM),
  request_id: request,
});

/** One replacement without the list around it means a list of one. */
function asEdits(args: unknown): unknown {
  if (typeof args !== "object" || args === null || "edits" in args) return args;
  if (!("old_text" in args) || !("new_text" in args)) return args;
  const { old_text, new_text, replace_all, ...rest } = args as Readonly<Record<string, unknown>>;
  const edit = { old_text, new_text, ...(replace_all !== undefined && { replace_all }) };
  return { ...rest, edits: [edit] };
}

/** How a call of it looks, for one that was written wrong. */
const EDIT_EXAMPLE =
  'An example: {"path":"scenes/title/main.js","edits":[{"old_text":"const speed = 1;","new_text":"const speed = 2;"}]}, old_text as the file has it now and new_text as it is to be.';

export const fileEdit: ToolDefinition<z.output<typeof FileEditParams>> = {
  name: "aq_file_edit",
  title: "Edit a code file",
  params: FileEditParams,
  example: EDIT_EXAMPLE,
  prepare: asEdits,
  writes: true,
  target: fileOf,
  run: async (call, args) => {
    const state = call.store.getState();
    const before = entryOf(state.files, args.path);
    if (before === undefined) return missing(state, args.path);
    // A file with Windows line endings: what the model copies has none, so match without them.
    const crlf = before.includes("\r\n");
    let text = crlf ? before.replaceAll("\r\n", "\n") : before;
    let count = 0;
    for (const [
      index,
      { old_text: given, new_text: written, replace_all: all },
    ] of args.edits.entries()) {
      const wanted = crlf ? given.replaceAll("\r\n", "\n") : given;
      const replacement = crlf ? written.replaceAll("\r\n", "\n") : written;
      const where = `edits[${index}]`;
      if (wanted === replacement) {
        return failed(
          `error no-change in ${where}: old_text and new_text are the same, ${JSON.stringify(wanted.slice(0, 60))}. ${EDIT_EXAMPLE} Nothing was written.`,
        );
      }
      const places: number[] = [];
      let found = wanted === "" ? -1 : text.indexOf(wanted);
      while (found >= 0) {
        places.push(found);
        found = text.indexOf(wanted, found + wanted.length);
      }
      if (places.length === 0) {
        return failed(
          `error text-not-found in ${where}: old_text is not in ${args.path} as it is now; the file may have changed since you read it.${closest(text, wanted)}\nnothing was written`,
          fileConflict(call, args.path),
        );
      }
      if (places.length > 1 && !all) {
        const lines = new Map<number, number>();
        for (const at of places) {
          const line = text.slice(0, at).split("\n").length;
          lines.set(line, (lines.get(line) ?? 0) + 1);
        }
        const lineList = [...lines].map(([line, times]) =>
          times > 1 ? `${line} (${times} times)` : String(line),
        );
        return failed(
          `error text-not-unique in ${where}: old_text is there ${places.length} times, on line${lines.size > 1 ? "s" : ""} ${lineList.join(", ")}; it has to be there once, or replace_all set. Nothing was written.`,
        );
      }
      count += places.length;
      text = all ? text.split(wanted).join(replacement) : text.replace(wanted, () => replacement);
    }
    if (crlf) text = text.replaceAll("\n", "\r\n");
    const seen = call.caller.files.get(args.path);
    const lines = before.split("\n").length;
    const written = await write(call, args.path, text, {
      whole: readWhole(seen, textHash(before), lines),
    });
    if ("refused" in written) return written.refused;
    const changes = changesOf(state, written.result);
    return answer(
      call,
      [
        `edited ${args.path}: ${count} replacement${count === 1 ? "" : "s"}, now ${linesWord(text.split("\n").length)}`,
        ...changedLines(before, text),
        ...fontsLine(written.result),
        ...(await codeFacts(args.path, text)),
        ...missingLines(written.result.state, args.path, text),
        ...(call.preview === true ? [] : notInFolder(call.host, changes)),
      ],
      { changes },
    );
  },
};

const FileWriteParams = z.strictObject({
  path: z.string().describe(PARAM),
  text: z.string().describe(PARAM),
  base_revision: z.string().optional().describe(PARAM),
  request_id: request,
});

/** Why a path cannot be written here, or undefined. */
function pathProblem(state: ProjectState, path: string): ToolResult | undefined {
  const [top, owner, ...rest] = path.split("/");
  const name = rest.join("/");
  const refuse = (why: string) =>
    failed(`error path-not-allowed: ${path}: ${why} Nothing was written.`);
  if (top === "code") return owner ? undefined : refuse("a file under code/ needs a name.");
  if (path === INSTRUCTIONS_FILE) return undefined;
  if (top !== "scenes" && top !== "sounds") {
    return refuse(
      "code files go under scenes/<scene id>/, sounds/<sound id>/ or code/, and the notes of the project in AGENTS.md.",
    );
  }
  const manifests = top === "scenes" ? state.scenes : state.sounds;
  if (name === "" || name === "scene.json" || name === "sound.json") {
    return refuse(
      `that is the manifest of the ${top.slice(0, -1)}, which ${top.slice(0, -1)}.update in aq_edit changes.`,
    );
  }
  if (owner === undefined || !entryOf(manifests, owner)) {
    return failed(
      `error not-found: there is no ${top.slice(0, -1)} ${JSON.stringify(owner ?? "")}; ${top.slice(0, -1)}.add in aq_edit makes one, with its first files. Nothing was written.`,
    );
  }
  return undefined;
}

export const fileWrite: ToolDefinition<z.output<typeof FileWriteParams>> = {
  name: "aq_file_write",
  title: "Write a code file",
  params: FileWriteParams,
  writes: true,
  target: fileOf,
  run: async (call, args) => {
    const state = call.store.getState();
    const { path, text } = args;
    const refused = pathProblem(state, path);
    if (refused) return refused;
    if (isNoCodeFile(state, path)) {
      return failed(
        `error path-not-allowed: ${path} is a document of the project or a file of an asset, not code. Nothing was written.`,
      );
    }
    const before = entryOf(state.files, path);
    if (before !== undefined) {
      // Replacing a whole file needs all of it read, of the text it has now: a revision is no read.
      const seen = call.caller.files.get(path);
      const hash = textHash(before);
      const count = before.split("\n").length;
      if (!seen) {
        return failed(
          `error file-not-read: ${path} exists, and you have not read it in this conversation; replacing it needs all its lines read with aq_file_read. Nothing was written.`,
        );
      }
      if (seen.hash !== hash) {
        return failed(
          `error file-changed: ${path} changed since you read it, maybe by the user. Nothing was written.`,
          fileConflict(call, path),
        );
      }
      if (!readWhole(seen, hash, count)) {
        const read = seen.ranges.map(([from, to]) => `${from}-${to}`).join(", ") || "none";
        const next = (seen.ranges[0]?.[0] ?? 1) > 1 ? 1 : (seen.ranges[0]?.[1] ?? 0) + 1;
        return failed(
          `error file-not-read: you have read lines ${read} of ${path} (${linesWord(count)}). Replacing the whole file needs all of them read; the first line not read is ${next}. Nothing was written.`,
        );
      }
    }
    const written = await write(call, path, text, { base: args.base_revision, whole: true });
    if ("refused" in written) return written.refused;
    const lines = text.split("\n").length;
    const what =
      before === undefined
        ? `new, ${linesWord(lines)}`
        : `replaced, ${before.split("\n").length} → ${linesWord(lines)}`;
    const changes = changesOf(state, written.result);
    return answer(
      call,
      [
        `wrote ${path} (${what})`,
        ...fontsLine(written.result),
        ...(await codeFacts(path, text)),
        ...missingLines(written.result.state, path, text),
        ...(call.preview === true ? [] : notInFolder(call.host, changes)),
      ],
      { changes },
    );
  },
};
