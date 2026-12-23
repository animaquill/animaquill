import {
  entryOf,
  objectKey,
  objectOfPath,
  operationOf,
  problemDelta,
  staticProblems,
  type CommandFailure,
  type ObjectRef,
  type ProjectState,
  type Revision,
  decodeSubtitles,
} from "@animaquill/core";
import { BUILT_IN_EFFECTS, CLIP_KINDS } from "@animaquill/schema";
import { z } from "zod";
import { changeLine, describeChanges, type ObjectChange } from "../changes.ts";
import {
  answer,
  existsIn,
  failed,
  fieldOf,
  isOwnOf,
  nameOf,
  objectText,
  type Call,
  type OtherChange,
  quoted,
} from "../context.ts";
import { failureWords, operationFailureText } from "../failures-en.ts";
import { pathsMeet } from "../hands.ts";
import { issueLine, kindLine } from "../issues.ts";
import { unseenJoins } from "../join-facts.ts";
import { missingLines } from "../loads.ts";
import { tailLines } from "../look-report.ts";
import { problemLines, notInFolder } from "../problems-en.ts";
import {
  AI_OPERATIONS,
  MAX_OPERATIONS,
  operationsParameter,
  signatureOf,
  operationForAi,
} from "../schema.ts";
import { meantOperation } from "../other-names.ts";
import { mostLike } from "../similar.ts";
import { isOthers, whoOf, whoWords, type Who } from "../since.ts";
import {
  PARAM,
  editExamples,
  editList,
  operationExamples,
  textOf,
  type TextTable,
} from "../texts/index.ts";
import { schemaOf, type ToolDefinition } from "../tool.ts";
import { seconds } from "../times.ts";
import type { ToolResult } from "../types.ts";
import { fromTemplates, type UsedTemplate } from "../templates.ts";
import { fontsLine, runWithFonts } from "../with-fonts.ts";

/** How many new and resolved problems a result lists; how many changed objects is up to the pack. */
const MAX_PROBLEMS = 10;
const MAX_ISSUES = 5;
/** How many objects of a conflict its data keeps for people. */
const MAX_CONFLICTS = 10;

const EditParams = z.strictObject({
  operations: z.array(z.record(z.string(), z.unknown())),
  summary: z.string().max(120).optional().describe(PARAM),
  dry_run: z.boolean().optional().describe(PARAM),
  base_revision: z.string().optional().describe(PARAM),
  request_id: z.string().max(64).optional().describe(PARAM),
});

type EditArgs = z.output<typeof EditParams>;

/** One operation as an example, as the parameters of aq_edit take it. */
const exampleOf = (texts: TextTable, name: string): string => {
  const params = operationExamples(texts, name)[0]?.params ?? {};
  return JSON.stringify({ op: name, ...params });
};

/** Where a fault is in the value of a property: of a clip or an effect as they are added, or an edit. */
const IN_PROPERTY = /(?:^|\s)(?:properties|values)[.[]|(?:^|\s)edits\[\d+\]\.value\b/;

/** The example a fault comes with: where a property was written wrong, how one is written. */
const exampleLine = (texts: TextTable, name: string, faults: readonly string[]): string =>
  faults.some((fault) => IN_PROPERTY.test(fault)) && !exampleOf(texts, name).includes('"keys"')
    ? 'a property is a plain value, such as 0.8, or keyframes, such as {"keys":[{"time":"0","value":0},{"time":"1","value":1}]}'
    : `example (ids from a sample project): ${exampleOf(texts, name)}`;

/** Why an operation is not one AI can use, and what to use instead. */
function notForAi(name: string, where: string): ToolResult | undefined {
  const op = operationOf(name);
  if (!op || op.ai === "yes") return undefined;
  const { no, instead } = op.ai;
  // Nothing says yet that there is such a thing: it is as a name nobody knows.
  if (no === "later") return undefined;
  const use = instead ? ` ${instead} does it for AI.` : "";
  const error = (code: string, words: string) =>
    failed(`error ${code} in ${where}: ${words} Nothing was written.`);
  if (no === "human") {
    return error("not-allowed", `only the user can do ${name}.`);
  }
  if (no === "file-tools") {
    return error(
      "unknown-operation",
      `${name} is not an operation here; change code with aq_file_edit or aq_file_write.`,
    );
  }
  if (no === "needs-file") {
    return error("not-allowed", `${name} needs a file that only the user can pick.`);
  }
  return error("unknown-operation", `${name} is not an operation here.${use}`);
}

/** How each operation about clips names them: one (`clip`) or a list (`clips`), of ids or records. */
let clipParams: ReadonlyMap<string, "clip" | "ids" | "records"> | undefined;

function clipParamsOf(op: string): "clip" | "ids" | "records" | undefined {
  if (!clipParams) {
    const branches = (operationsParameter().items as { anyOf: readonly Record<string, unknown>[] })
      .anyOf;
    const found = new Map<string, "clip" | "ids" | "records">();
    for (const { properties } of branches) {
      const { op: name, clip, clips } = properties as Record<string, Record<string, unknown>>;
      if (typeof name?.const !== "string") continue;
      if (clip) found.set(name.const, "clip");
      else if (clips) {
        const items = clips.items as { readonly type?: string } | undefined;
        found.set(name.const, items?.type === "object" ? "records" : "ids");
      }
    }
    clipParams = found;
  }
  return clipParams.get(op);
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Operations take one clip as `clip` and several as `clips`, and which takes which is easy to get
 * wrong: one clip given the other way is put as the operation has it. Anything that could mean more
 * than one thing stays as it is, for the check to say.
 */
function withClips(args: unknown): unknown {
  if (!isObject(args) || !Array.isArray(args.operations)) return args;
  let changed = false;
  const operations = args.operations.map((operation: unknown) => {
    if (!isObject(operation) || typeof operation.op !== "string") return operation;
    const takes = clipParamsOf(operation.op);
    const { clip, clips, ...rest } = operation;
    if (takes === "clip" && clip === undefined && Array.isArray(clips) && clips.length === 1) {
      const [one] = clips as unknown[];
      changed = true;
      return isObject(one) ? { ...rest, ...one } : { ...rest, clip: one };
    }
    if (takes === "ids" && clips === undefined && typeof clip === "string") {
      changed = true;
      return { ...rest, clips: [clip] };
    }
    if (takes === "records") {
      // Where it goes stands next to the clip, or in its record.
      const { start, track, ...others } = rest;
      const place = {
        ...(start !== undefined && { start }),
        ...(track !== undefined && { track }),
      };
      const one =
        clips === undefined
          ? clip
          : Array.isArray(clips) && clips.length === 1 && clip === undefined
            ? (clips as unknown[])[0]
            : undefined;
      if (typeof one === "string") {
        changed = true;
        return { ...others, clips: [{ clip: one, ...place }] };
      }
    }
    return operation;
  });
  return changed ? { ...args, operations } : args;
}

const AI_NAMES = AI_OPERATIONS.map(({ name }) => name);

/** What a scene or a sound from a template has: what to set next, and how long its clip is. */
function templateLine(used: UsedTemplate, made: unknown): string {
  const { id = "" } = (made ?? {}) as { readonly id?: string };
  const values = used.params.map(({ id: param, type, options, default: value }) => {
    const kind = options ? `one of ${options.join(", ")}` : type;
    return `${param} (${kind}) ${JSON.stringify(value)}`;
  });
  const files = used.files.map((file) => `${used.folder}/${id}/${file}`);
  const what = used.folder === "scenes" ? "scene" : "sound";
  return `${what} ${id} from template ${used.id}: params ${values.join("; ")} | files ${files.join(", ")} | ${used.length}`;
}

/** Every operation of a batch against its schema, all the faults at once, before anything runs. */
function checkOperations(args: EditArgs, texts: TextTable): ToolResult | undefined {
  const { operations } = args;
  if (operations.length === 0) {
    return failed(
      "error invalid-params\n  operations: has to have at least one operation\nnothing was written",
    );
  }
  if (operations.length > MAX_OPERATIONS) {
    return failed(
      `error too-many-operations: ${operations.length} operations; one batch takes at most ${MAX_OPERATIONS}, so these take several batches. Nothing was written.`,
    );
  }
  const faults: { index: number; name: string; lines: string[] }[] = [];
  let count = 0;
  for (const [index, operation] of operations.entries()) {
    if (count >= MAX_ISSUES) break;
    const { op, ...params } = operation;
    const where = `operations[${index}]`;
    if (typeof op !== "string") {
      faults.push({
        index,
        name: "?",
        lines: [`${where}.op: missing; every operation names its op, such as "clip.add"`],
      });
      count += 1;
      continue;
    }
    const refused = notForAi(op, where);
    if (refused) return refused;
    const definition = operationForAi(op);
    if (!definition || definition.ai !== "yes") {
      // By letters alone, `clip.delete` is as close to `clip.freeze` as to what it means.
      const similar = mostLike(op.replace(/\.delete$/, ".remove"), AI_NAMES);
      const meant = meantOperation(op, AI_NAMES);
      const hint = meant
        ? ` Did you mean "${meant}"?`
        : similar.length > 0
          ? ` Similar: ${similar.join(", ")}.`
          : "";
      return failed(
        `error unknown-operation in ${where}: there is no operation ${JSON.stringify(op)}.${hint} The description of aq_edit lists them. Nothing was written.`,
      );
    }
    const lines: string[] = [];
    for (const hidden of definition.hiddenParams ?? []) {
      if (!hasPath(params, hidden.name)) continue;
      const { value } = hidden;
      if (value !== undefined) {
        const given = params[hidden.name];
        if (Array.isArray(given) && given.includes(value))
          lines.push(`${hidden.name}: ${JSON.stringify(value)} is not one of the choices here`);
        continue;
      }
      if (hidden.why === "human") {
        return failed(
          `error not-allowed in ${where} (${op}): only the user can set ${hidden.name}; the operation works without it. Nothing was written.`,
        );
      }
      lines.push(
        `${hidden.name}: not a parameter of ${op} here${hidden.instead ? `; ${hidden.instead} takes it` : ""}`,
      );
    }
    const parsed = definition.params.safeParse(params);
    if (!parsed.success) {
      const hidden = (definition.hiddenParams ?? []).flatMap(({ name, value }) =>
        value === undefined ? [name] : [],
      );
      for (const issue of parsed.error.issues) {
        lines.push(issueLine(issue, definition.params as z.ZodType, params, "", hidden));
      }
    }
    // The format keeps clips of kinds it does not know, for plugins; one that AI writes is a mistake.
    const shows = parsed.success ? (parsed.data as Record<string, unknown>) : {};
    const { place = "", source } = sourceOf({ ...shows, op }) ?? {};
    if (source && !CLIP_KINDS.includes(String(source.kind))) {
      lines.push(kindLine(`${place}.kind`, CLIP_KINDS, source.kind));
    }
    if (lines.length > 0) {
      faults.push({ index, name: op, lines: lines.slice(0, MAX_ISSUES - count) });
      count += lines.length;
    }
  }
  if (faults.length === 0) return undefined;
  const text = faults.flatMap(({ index, name, lines }) => [
    `error invalid-params in operations[${index}] (${name})`,
    ...lines.map((line) => `  ${line}`),
    ...(name === "?" ? [] : [`shape: ${signatureOf(name)}`, exampleLine(texts, name, lines)]),
  ]);
  return failed([...text, "nothing was written"].join("\n"));
}

/** Whether parameters have one at a path; in a list, whether any of its items does. */
function hasPath(params: unknown, name: string): boolean {
  if (Array.isArray(params)) return params.some((item) => hasPath(item, name));
  if (typeof params !== "object" || params === null) return false;
  const dot = name.indexOf(".");
  const key = dot < 0 ? name : name.slice(0, dot);
  if (!Object.hasOwn(params, key)) return false;
  const value = (params as Record<string, unknown>)[key];
  return dot < 0 ? value !== undefined : hasPath(value, name.slice(dot + 1));
}

/** What objects of a kind are most like an id that is not there. */
function similarTo(
  state: ProjectState,
  kind: string,
  id: string,
  timeline: string | undefined,
): readonly string[] {
  const on = timeline === undefined ? undefined : entryOf(state.timelines, timeline);
  type Named = Readonly<Record<string, { readonly name?: string | undefined }>>;
  const maps: Readonly<Record<string, Named | undefined>> = {
    clip: on?.clips as Named | undefined,
    track: on?.tracks as Named | undefined,
    section: on?.sections as Named | undefined,
    marker: on?.markers as Named | undefined,
    join: on?.joins as Named | undefined,
    timeline: state.timelines as Named,
    scene: state.scenes as Named,
    sound: state.sounds as Named,
    asset: state.assets as Named | undefined,
  };
  const map = maps[kind];
  if (kind === "file") return mostLike(id, Object.keys(state.files));
  if (!map) return [];
  return mostLike(id, Object.keys(map)).map((each) => {
    const name = map[each]?.name;
    return name === undefined ? each : `${each} ${JSON.stringify(name)}`;
  });
}

/** Whether a change is somebody else's: not of this conversation, or people taking one back. */
const byOthers = (call: Call) => isOthers(isOwnOf(call));

/**
 * Who changed what since the caller read it, for an error of conflict: only what they did change.
 * As data for people too, who see that AI looked again rather than an error.
 */
function conflictOf(call: Call, failure: CommandFailure, bases: Bases): ToolResult {
  const state = call.store.getState();
  const others = byOthers(call);
  const own = isOwnOf(call);
  const byObject = new Map<
    string,
    { ref: ObjectRef; fields: Set<string>; who: Set<string>; by?: Who }
  >();
  for (const path of failure.conflicts ?? []) {
    const ref = objectOfPath(path);
    const key = objectKey(ref);
    const entry = byObject.get(key) ?? { ref, fields: new Set<string>(), who: new Set<string>() };
    byObject.set(key, entry);
    const field = fieldOf(path, ref);
    if (field !== undefined) entry.fields.add(field);
    const since = bases.of(path);
    for (const change of (since === undefined ? undefined : call.store.changesSince(since)) ?? []) {
      if (!others(change)) continue;
      if (change.paths.some((written) => pathsMeet(written, path))) {
        entry.by = whoOf(change, own, call.host.whoIs);
        entry.who.add(whoWords(entry.by));
      }
    }
  }
  const parts = [...byObject.values()].map(({ ref, fields, who }) => {
    const list = fields.size > 0 ? ` (${[...fields].join(", ")})` : "";
    return `${[...who].join(" and ") || "someone else changed"} ${objectText(state, ref)}${list}`;
  });
  const fields = [...new Set([...byObject.values()].flatMap(({ fields: each }) => [...each]))];
  const narrow =
    fields.length > 0
      ? `; aq_object_read with fields ${JSON.stringify(fields)} reads just what changed`
      : "";
  const conflict: readonly OtherChange[] = [...byObject.values()].map(({ ref, fields: on, by }) => {
    const name = nameOf(state, ref);
    return {
      who: "window",
      ...by,
      ...ref,
      ...(name !== undefined && name !== "" && { name }),
      fields: [...on],
      ...(!existsIn(state, ref) && { removed: true }),
    };
  });
  return failed(
    `error conflict: ${parts.join("; ")} after you last read it; a change sent after reading it again is checked against what was read then${narrow}\nnothing was written`,
    { conflict: conflict.slice(0, MAX_CONFLICTS) },
  );
}

/** The text of a batch that failed, with what helps to fix it. */
function failureOf(call: Call, args: EditArgs, failure: CommandFailure, bases: Bases): ToolResult {
  const names = args.operations.map(({ op }) => String(op));
  if (failure.code === "conflict") return conflictOf(call, failure, bases);
  if (failure.code === "stale-revision" && bases.unread.size > 0) {
    const state = call.store.getState();
    const objects = [...bases.unread.values()].slice(0, 5).map((ref) => {
      const on = ref.timeline === undefined ? "" : ` (timeline ${ref.timeline})`;
      return `${objectText(state, ref)}${on}`;
    });
    const more = bases.unread.size > 5 ? ` and ${bases.unread.size - 5} more` : "";
    return failed(
      `error not-read: you have not read ${objects.join(", ")}${more} in this conversation, so the tools cannot tell whether the user changed it since; what aq_object_read or aq_timeline_read shows counts as read. Nothing was written.`,
    );
  }
  if (failure.code === "stale-revision") {
    return failed(`error stale-revision: ${failureWords(failure)} Nothing was written.`);
  }
  if (failure.index === undefined) {
    return failed(`error ${failure.code}: ${failureWords(failure)} Nothing was written.`);
  }
  const lines = [operationFailureText(failure, names)];
  if (failure.code === "not-found") {
    const { kind, id } = failure.params as { kind: string; id: string };
    const timeline = args.operations[failure.index]?.timeline;
    const similar = similarTo(
      call.store.getState(),
      kind,
      id,
      typeof timeline === "string" ? timeline : undefined,
    );
    if (similar.length > 0)
      lines[0] = lines[0]?.replace("\n", `\nsimilar: ${similar.join(" | ")}\n`) ?? "";
    // A parameter of an effect: the parameters that this kind of effect has.
    const type = args.operations[failure.index]?.type;
    const spec =
      kind === "parameter" && typeof type === "string" ? BUILT_IN_EFFECTS[type] : undefined;
    if (spec) {
      const has = spec.properties.map(({ path }) => path).join(", ");
      lines[0] = lines[0]?.replace("\n", `\nparameters of ${type}: ${has}\n`) ?? "";
    }
  }
  const name = names[failure.index] ?? "";
  if (failure.code === "invalid-params" && operationOf(name)) {
    lines.push(`shape: ${signatureOf(name)}`, exampleLine(call.texts, name, lines));
  }
  return failed(lines.join("\n"));
}

/** What a clip of an operation shows, clip.add's or clip.update's new one, and where that stands. */
function sourceOf(
  operation: Readonly<Record<string, unknown>>,
): { readonly place: string; readonly source: Readonly<Record<string, unknown>> } | undefined {
  const { op, source, changes } = operation;
  const [place, given] =
    op === "clip.update" && isObject(changes)
      ? ["changes.source", changes.source]
      : ["source", op === "clip.add" ? source : undefined];
  return isObject(given) ? { place, source: given } : undefined;
}

/** The asset a clip of an operation shows. */
function assetOf(operation: Readonly<Record<string, unknown>>): string | undefined {
  const media = sourceOf(operation)?.source.media;
  const asset = isObject(media) ? media.asset : undefined;
  return typeof asset === "string" ? asset : undefined;
}

/**
 * A clip that AI puts on an asset the project does not have fails, as one on a scene or sound that
 * is not there does: AI cannot add assets, so the id is a mistake. People's own commands take such a
 * clip, as one pasted from another project, and the problems tell about it (`asset-missing`). An
 * asset that an earlier operation of the batch removes counts as not there.
 */
function missingAsset(call: Call, args: EditArgs, before: ProjectState): ToolResult | undefined {
  const assets = new Set(Object.keys(before.assets ?? {}));
  for (const [index, operation] of args.operations.entries()) {
    if (operation.op === "asset.remove" && typeof operation.asset === "string") {
      assets.delete(operation.asset);
      continue;
    }
    const asset = assetOf(operation);
    if (asset === undefined || assets.has(asset)) continue;
    const similar = similarTo(before, "asset", asset, undefined);
    return failed(
      [
        `error not-found in operations[${index}] (${String(operation.op)}): There is no asset ${asset} in the project. Only the user adds assets; aq_project_status and aq_search list those there are.`,
        ...(similar.length > 0 ? [`similar: ${similar.join(" | ")}`] : []),
        "nothing was written",
      ].join("\n"),
    );
  }
  return undefined;
}

const operationsWord = (count: number) => `${count} operation${count === 1 ? "" : "s"}`;

/** A revision that no store has: what a path of an object nobody read gets, see `Bases`. */
const UNREAD = "unread:0";

/** Fields of an object that only reading it whole shows: values of properties, keys, effects, params. */
const DETAIL: Readonly<Record<string, ReadonlySet<string>>> = {
  clip: new Set(["properties", "effects"]),
  scene: new Set(["params"]),
  sound: new Set(["params", "outputs"]),
};

/** The base of each path that a batch writes, and the objects it found unread. */
interface Bases {
  readonly of: (path: readonly string[]) => Revision | undefined;
  readonly unread: Map<string, ObjectRef>;
}

/**
 * The base of each path that a batch writes: when the caller last read its object, or what it last
 * read at all for an object it never read. What only reading it whole shows goes by the last whole
 * read, where there was one; the rest by the latest read of either kind. An object that was there
 * before and that nothing was read of gets `UNREAD`, which is refused. A revision the caller gives
 * only makes this earlier, never later: it cannot let through what the tools would refuse.
 */
function basesOf(call: Call, args: EditArgs, before: ProjectState): Bases {
  const { caller, store } = call;
  const unread = new Map<string, ObjectRef>();
  const count = (revision: Revision) => store.revisionOf(revision);
  /** The earlier of two revisions; one that is no revision of this store wins, to be refused. */
  const earlier = (a: Revision, b: Revision) => {
    const [x, y] = [count(a), count(b)];
    if (x === undefined) return a;
    if (y === undefined) return b;
    return x <= y ? a : b;
  };
  const later = (a: Revision | undefined, b: Revision | undefined) => {
    if (a === undefined) return b;
    if (b === undefined) return a;
    const [x, y] = [count(a), count(b)];
    if (x === undefined || y === undefined) return x === undefined ? a : b;
    return x >= y ? a : b;
  };
  const of = (path: readonly string[]): Revision | undefined => {
    const ref = objectOfPath(path);
    const { overview, full } = caller.seenOf(ref);
    const exact = fieldOf(path, ref);
    const field = exact?.split(".")[0];
    const detail = field !== undefined && DETAIL[ref.kind]?.has(field) === true;
    // A part read whole on its own counts for that part, as a whole read of the object does.
    const part = (exact === undefined ? [] : caller.fieldSeen(ref, exact)).reduce<
      Revision | undefined
    >((latest, each) => later(latest, each), undefined);
    const recorded =
      (detail ? (later(full, part) ?? overview) : later(later(overview, full), part)) ??
      caller.lastRead;
    if (recorded === undefined) {
      if (!existsIn(before, ref)) return undefined;
      unread.set(objectKey(ref), ref);
      return UNREAD;
    }
    return args.base_revision === undefined ? recorded : earlier(args.base_revision, recorded);
  };
  return { of, unread };
}

/**
 * The objects a batch wrote, as read at the new revision: those that nobody else changed since the
 * caller last read them, and those it made, each for the kind of reading it had. What somebody else
 * changed in the meantime stays as read before, so that a later change of it is checked against
 * what the caller really saw.
 */
function afterWrite(
  call: Call,
  paths: readonly (readonly string[])[],
  changes: readonly ObjectChange[],
): void {
  const { caller, store } = call;
  const others = byOthers(call);
  const revision = store.revisionId;
  const added = new Set(
    changes.filter(({ change }) => change === "added").map((change) => objectKey(change)),
  );
  const done = new Set<string>();
  const untouched = (key: string, since: Revision | undefined) => {
    const changesSince = since === undefined ? undefined : store.changesSince(since);
    return (
      changesSince !== undefined &&
      !changesSince.some(
        (change) =>
          others(change) &&
          change.paths.some((written) => objectKey(objectOfPath(written)) === key),
      )
    );
  };
  for (const path of paths) {
    const ref = objectOfPath(path);
    const key = objectKey(ref);
    if (done.has(key)) continue;
    done.add(key);
    if (added.has(key)) {
      caller.saw(ref, revision, "full");
      continue;
    }
    const { overview, full } = caller.seenOf(ref);
    if (full !== undefined && untouched(key, full)) caller.saw(ref, revision, "full");
    else if (untouched(key, overview ?? caller.lastRead)) caller.saw(ref, revision);
  }
}

/** The problems a batch brought and resolved, of those the project alone tells. */
function problemsOf(
  call: Call,
  before: ProjectState,
  after: ProjectState,
): { readonly lines: readonly string[]; readonly added: number; readonly resolved: number } {
  const inputs = call.host.problemInputs?.() ?? {};
  const { added, resolved } = problemDelta(
    staticProblems(before, inputs),
    staticProblems(after, inputs),
  );
  if (added.length === 0 && resolved.length === 0) return { lines: [], added: 0, resolved: 0 };
  const lines = [
    `problems: new ${added.length} | resolved ${resolved.length}`,
    ...added
      .slice(0, MAX_PROBLEMS)
      .flatMap((problem) =>
        problemLines(after, problem).map((line, index) => `  ${index === 0 ? "new " : ""}${line}`),
      ),
    ...resolved.slice(0, MAX_PROBLEMS).flatMap((problem) =>
      problemLines(before, problem)
        .slice(0, 1)
        .map((line) => `  resolved ${line}`),
    ),
  ];
  return { lines, added: added.length, resolved: resolved.length };
}

/**
 * The order of the groups of operations in the description of aq_edit: the project, then what a
 * timeline holds from the outside in, then what clips use.
 */
export const GROUPS: readonly string[] = [
  "project",
  "timeline",
  "track",
  "clip",
  "text",
  "transition",
  "effect",
  "property",
  "marker",
  "scene",
  "sound",
  "asset",
  "file",
];

/**
 * The description of aq_edit: how it works, its operations and a few examples. The operations are
 * their names by group, one line each, or as `edit.list` says, their signatures with summaries.
 */
function editDescription(texts: TextTable): string {
  const groups = new Map<string, string[]>(
    editList(texts) === "names" ? GROUPS.map((group) => [group, []]) : [],
  );
  for (const op of AI_OPERATIONS) {
    const list = groups.get(op.group) ?? [];
    groups.set(op.group, list);
    list.push(
      editList(texts) === "names"
        ? op.name
        : `${signatureOf(op.name)} — ${textOf(texts, `ops.${op.name}.summary`)}`,
    );
  }
  const lines =
    editList(texts) === "names"
      ? [...groups]
          .filter(([, names]) => names.length > 0)
          .map(([group, names]) => `${group}: ${names.join(", ")}`)
      : [...groups.values()].flat();
  return [
    textOf(texts, "tools.aq_edit.description"),
    "",
    textOf(texts, "edit.operationsHeading"),
    ...lines,
    "",
    textOf(texts, "edit.examplesHeading"),
    ...editExamples(texts).map((batch) => JSON.stringify(batch)),
  ].join("\n");
}

export const edit: ToolDefinition<EditArgs> = {
  name: "aq_edit",
  title: "Change the project",
  describe: editDescription,
  params: EditParams,
  inputSchema: (texts) => {
    const schema = schemaOf(EditParams, texts, "aq_edit");
    const properties = schema.properties as Record<string, unknown>;
    return { ...schema, properties: { ...properties, operations: operationsParameter(texts) } };
  },
  writes: true,
  target: ({ operations }) =>
    operations === undefined ? undefined : { batch: JSON.stringify(operations) },
  prepare: withClips,
  check: checkOperations,
  run: async (call, given) => {
    const { store, host } = call;
    const templates = await fromTemplates(given.operations);
    if ("error" in templates) return templates.error;
    const args = await withFiles(call, { ...given, operations: templates.operations });
    if ("isError" in args) return args;
    const before = store.getState();
    const calls = args.operations.map(({ op, ...params }) => ({ type: String(op), params }));
    const missing = missingAsset(call, args, before);
    if (missing) return missing;
    const bases = basesOf(call, args, before);
    // A preview for people to allow writes nothing, and counts as nothing written, as a dry run.
    const dry = args.dry_run === true || call.preview === true;
    const ran = await runWithFonts(call, calls, {
      origin: host.origin(),
      baseRevision: bases.of,
      isOwn: isOwnOf(call),
      ...(dry && { dryRun: true }),
    });
    if ("refused" in ran) return ran.refused;
    const { result } = ran;
    if (!result.ok) return failureOf(call, args, result.error, bases);
    const paths = result.patches.map(({ path }) => path);
    const changes = describeChanges(before, result.state, paths);
    if (!dry) {
      afterWrite(call, paths, changes);
      for (const change of changes)
        if (change.kind === "file") call.caller.changedCode.add(change.id);
    }
    const created = result.results.flatMap((value, index) => {
      const id = (value as { readonly id?: unknown } | undefined)?.id;
      return typeof id === "string" ? [`${id} (operations[${index}])`] : [];
    });
    // Keys that gave way where retimeKeys put others: nothing else would say that they are gone.
    const removed = result.results.flatMap((value, index) => {
      const gone = (value as { readonly removed?: readonly (RemovedKeys | string)[] } | undefined)
        ?.removed;
      // Of timeline.removeRange, clips by id, which are among the changes below.
      const keys = (gone ?? []).filter((each) => typeof each !== "string");
      return keys.map(
        ({ clip, track, path, times }) =>
          `${clip ?? `track ${track}`} ${path} at ${times.map(seconds).join(", ")} (operations[${index}])`,
      );
    });
    const captions = result.results.flatMap((value, index) =>
      captionLines(value, calls[index]?.type ?? "", index),
    );
    // Where the media went by a new speed, and what had too little of it to go along: `clip.setSpeed`.
    const speeds = result.results.flatMap((value, index) => {
      const { clips = [], map = [], short = [] } = (value ?? {}) as Partial<Speeds>;
      return [
        ...(map.length > 0
          ? [
              `map of ${clips[0]?.id} (operations[${index}]; seconds of the media, seconds on the timeline): ${JSON.stringify(
                map.map((pair) => pair.map((time) => Number(seconds(time)))),
              )}`,
            ]
          : []),
        ...(short.length > 0
          ? [
              `short (operations[${index}]; its media ends too early to go along): ${short
                .map(({ id, by }) => `${id} by ${seconds(by)}`)
                .join(", ")}`,
            ]
          : []),
      ];
    });
    // Tracks the batch left without clips, which went with it: see `Tidying` in the core.
    const tidied = (result.tracksRemoved ?? []).map(({ track }) => track);
    const most = call.limits.changed;
    const shown = changes.slice(0, most).map((change) => `  ${changeLine(result.state, change)}`);
    const more =
      changes.length > most ? [`  and ${changes.length - most} more (aq_object_read)`] : [];
    const first = args.dry_run
      ? `dry run: nothing was written; ${operationsWord(calls.length)} would be one step`
      : changes.length === 0
        ? `done: ${operationsWord(calls.length)}, which changed nothing`
        : `done: ${operationsWord(calls.length)} as one step`;
    const problems = problemsOf(call, before, result.state);
    // Where the timelines it changed end in nothing, and files its code loads that are not there.
    const { state: after } = result;
    const finds = [
      ...unseenJoins(before, after),
      ...Object.keys(after.timelines)
        .filter((id) => entryOf(before.timelines, id) !== entryOf(after.timelines, id))
        .flatMap((id) => tailLines(after, id)),
      ...changes.flatMap(({ kind, id }) =>
        kind === "file" ? missingLines(after, id, entryOf(after.files, id) ?? "") : [],
      ),
    ];
    return answer(
      call,
      [
        first,
        ...(created.length > 0 ? [`created: ${created.join(" | ")}`] : []),
        ...captions,
        ...templates.used.map((used) => templateLine(used, result.results[used.index])),
        ...(removed.length > 0 ? [`keys that gave way: ${removed.join(" | ")}`] : []),
        ...speeds,
        ...fontsLine(result),
        ...(tidied.length > 0 ? [`removed empty tracks: ${tidied.join(", ")}`] : []),
        ...(shown.length > 0 ? ["changed:", ...shown, ...more] : []),
        ...problems.lines,
        ...finds,
        ...(dry ? [] : notInFolder(host, changes)),
      ],
      {
        changes,
        ...(!args.dry_run &&
          problems.lines.length > 0 && {
            problems: { added: problems.added, resolved: problems.resolved },
          }),
        ...(args.summary !== undefined && { summary: args.summary }),
        ...(args.dry_run && { dryRun: true }),
      },
    );
  },
};

/** How large a file of subtitles can be: a film of three hours takes a few hundred kilobytes. */
const MAX_SUBTITLES = 8 * 1024 ** 2;

/** The operations of a batch with what the files they name say in place of the names. */
async function withFiles(call: Call, args: EditArgs): Promise<EditArgs | ToolResult> {
  const operations: Record<string, unknown>[] = [];
  let read = false;
  for (const [index, operation] of args.operations.entries()) {
    const { file, encoding, ...rest } = operation;
    if (operation.op !== "caption.import" || typeof file !== "string") {
      operations.push(operation);
      continue;
    }
    const where = `operations[${index}] (caption.import)`;
    const refused = (code: string, words: string) =>
      failed(`error ${code} in ${where}: ${words}\nnothing was written`);
    if (rest.text !== undefined) {
      return refused("invalid-value", "Exactly one of text and file says what to do.");
    }
    if (!call.host.readFile) {
      return refused(
        "no-folder",
        "this project has no folder on this computer to read files from; text takes what the file says.",
      );
    }
    const name = file.replace(/^\.\//, "");
    if (/^[/\\]|^[a-z]:|(?:^|[/\\])\.\.(?:[/\\]|$)/i.test(name)) {
      return refused("not-allowed", `${quoted(file)} is not a path in the project folder.`);
    }
    const bytes = await call.host.readFile(name);
    if (!bytes) {
      return refused("not-found", `there is no file ${quoted(file)} in the project folder.`);
    }
    if (bytes.length > MAX_SUBTITLES) {
      return refused("not-subtitles", `${quoted(file)} is too large to be a file of subtitles.`);
    }
    const text = decodeSubtitles(bytes, typeof encoding === "string" ? encoding : undefined);
    if (text === undefined || text === "") {
      const why =
        encoding === undefined
          ? "is neither UTF-8 nor GB18030; encoding says which one it is"
          : `is not in the encoding ${JSON.stringify(encoding)}`;
      return refused(
        "not-subtitles",
        text === "" ? `${quoted(file)} is empty.` : `${quoted(file)} ${why}.`,
      );
    }
    operations.push({ ...rest, text });
    read = true;
  }
  if (!read) return args;
  // The project closed, or people stopped the task, while its file was read.
  if (call.host.stopped?.() === true || call.host.store() === undefined) {
    return failed("error stopped: the task stopped before anything was written.");
  }
  return { ...args, operations };
}

/** How many ids of captions one line of a result has. */
const MOST_IDS = 10;
/** How many entries of a file that were left out a result names. */
const MOST_SKIPPED = 5;

const someOf = (ids: readonly string[]): string =>
  ids.length > MOST_IDS
    ? `${ids.slice(0, MOST_IDS).join(", ")} and ${ids.length - MOST_IDS} more`
    : ids.join(", ");

const captionsWord = (count: number) => `${count} caption${count === 1 ? "" : "s"}`;

const WHY_SKIPPED: Readonly<Record<string, string>> = {
  time: "its times cannot be read",
  empty: "it has no text",
  backwards: "it ends before it starts",
};

/**
 * What an operation says of captions, in a few words: how many it made and where, and which went
 * along with an edit of other clips. Never an id for each of hundreds.
 */
function captionLines(value: unknown, name: string, index: number): readonly string[] {
  const { track, ids, tracks, count, skipped, captionsRemoved, moved, changed } = (value ??
    {}) as Readonly<Record<string, unknown>>;
  const where = ` (operations[${index}])`;
  const lines: string[] = [];
  if (name === "caption.add" && Array.isArray(ids)) {
    lines.push(`added ${captionsWord(ids.length)} on ${String(track)}: ${someOf(ids)}${where}`);
  }
  if (name === "caption.fromScript") {
    lines.push(`added ${captionsWord(Number(count))} on ${String(track)}${where}`);
  }
  if (name === "caption.import" && Array.isArray(tracks)) {
    lines.push(`added ${captionsWord(Number(count))} on ${tracks.join(", ")}${where}`);
    const left = (skipped ?? []) as readonly { readonly line: number; readonly why: string }[];
    if (left.length > 0) {
      const named = left
        .slice(0, MOST_SKIPPED)
        .map(({ line, why }) => `line ${line}: ${WHY_SKIPPED[why] ?? why}`);
      const more = left.length > MOST_SKIPPED ? `; and ${left.length - MOST_SKIPPED} more` : "";
      lines.push(`left out ${left.length} of the file: ${named.join("; ")}${more}${where}`);
    }
  }
  if (name === "caption.shift" && Array.isArray(moved)) {
    lines.push(`moved ${captionsWord(moved.length)}${where}`);
  }
  if (name === "caption.replace" && Array.isArray(changed)) {
    lines.push(`changed ${captionsWord(changed.length)}: ${someOf(changed as string[])}${where}`);
  }
  if (Array.isArray(captionsRemoved)) {
    const gone = captionsRemoved as readonly string[];
    const why = name === "caption.add" ? "that were there" : "with the time taken out";
    lines.push(`removed ${captionsWord(gone.length)} ${why}: ${someOf(gone)}${where}`);
  }
  return lines;
}

/** What `clip.setSpeed` answers of the media, see `speed-edits.ts` in the core. */
interface Speeds {
  readonly clips: readonly { readonly id: string }[];
  readonly map: readonly (readonly [string, string])[];
  readonly short: readonly { readonly id: string; readonly by: string }[];
}

/** Keys of a property that `retimeKeys` took away where others landed, as `property.edit` gives them. */
interface RemovedKeys {
  /** Whose keys, a clip or a track. */
  readonly clip?: string;
  readonly track?: string;
  readonly path: string;
  readonly times: readonly string[];
}
