import { entryOf, nameKeyOf, type ProjectState } from "@animaquill/core";
import { formatTime, parseTime, toSeconds } from "@animaquill/schema";
import { formatAddress, parseAddress } from "@animaquill/tools";
import type { TFunction } from "i18next";
import { nameOfTrack } from "../../mixer/names.ts";
import type { ListedProblem } from "../../problems/list.ts";
import { textOf } from "../../properties/names.ts";
import { formatTimecode, frameAt, frameTime } from "../../timeline/frames.ts";
import type { TimelineModel } from "../../timeline/model.ts";
import { clipLabelOf } from "../find.ts";
import { FIRST, MANY, MOST } from "../pointing.ts";
import { linkOf, shortName, type ChatRef } from "../refs.ts";

/**
 * What people ask AI about beside it: a clip, a marker, a place on the timeline, lines of code, a
 * problem. As blocks for their words (`refs.ts`), with what the menus say of it, and what a draft of
 * it is kept by. Nothing here knows the page.
 */

/** A property of a clip, by what people call it. */
export interface AskProperty {
  readonly clip: string;
  readonly path: string;
  readonly name: string;
}

/** Something of the editor to ask AI about. */
export type AskSubject =
  | { readonly kind: "clips"; readonly ids: readonly string[] }
  | { readonly kind: "marker" | "section" | "track"; readonly id: string }
  /** An empty place of the timeline, in seconds, and the track where it is on one. */
  | { readonly kind: "place"; readonly seconds: number; readonly track?: string | undefined }
  /** The part of the timeline between in and out, in seconds. */
  | { readonly kind: "range"; readonly from: number; readonly to: number }
  | {
      readonly kind: "property";
      readonly clip: string;
      readonly path: string;
      readonly name: string;
      /** The other properties of its row: the second of two numbers, the same of other clips. */
      readonly also?: readonly AskProperty[];
    }
  | {
      readonly kind: "keys";
      readonly keys: readonly {
        readonly clip: string;
        readonly path: string;
        readonly time: string;
      }[];
    }
  | { readonly kind: "asset" | "scene" | "sound"; readonly id: string }
  | {
      readonly kind: "file";
      readonly path: string;
      readonly from?: number;
      readonly to?: number;
    }
  | { readonly kind: "problems"; readonly problems: readonly ListedProblem[] }
  /** Blocks somebody made already, such as of an element of the picture. */
  | { readonly kind: "refs"; readonly refs: readonly ChatRef[] };

/** A block a question is about, with words that go after it in brackets, as what is wrong there. */
export interface AskRef {
  readonly ref: ChatRef | undefined;
  readonly note?: string;
}

/** What the first item of a menu says AI does there. */
export type AskVerb = "change" | "add" | "range" | "use" | "fix";

export interface AskTarget {
  /** The same for the same thing: what its draft is kept by. */
  readonly key: string;
  readonly verb: AskVerb;
  readonly about: readonly AskRef[];
  /** The problems it is to fix, by their ids. */
  readonly fixes?: readonly string[];
}

export interface AskContext {
  readonly t: TFunction;
  readonly state: ProjectState;
  /** The timeline shown. */
  readonly model: TimelineModel | undefined;
}

const raw = { interpolation: { escapeValue: false } } as const;

/** A moment as the timeline has it: on a whole frame, exact for AI, as a timecode for people. */
function momentOf(model: TimelineModel, seconds: number) {
  const frame = Math.max(0, frameAt(seconds, model.rate));
  return {
    time: formatTime(frameTime(frame, model.rate)),
    text: formatTimecode(frame, model.rate),
  };
}

/** Several objects as blocks: more than `MANY` as the first few and one for the rest. */
function blocksOf(
  t: TFunction,
  timeline: string,
  all: readonly { readonly id: string; readonly ref: ChatRef }[],
): readonly ChatRef[] {
  const some = all.slice(0, MOST);
  if (some.length <= MANY) return some.map(({ ref }) => ref);
  const ids = [...new Set(some.slice(FIRST).map(({ id }) => id))];
  return [
    ...some.slice(0, FIRST).map(({ ref }) => ref),
    {
      label: t("chat.refs.more", { count: ids.length }),
      href: formatAddress({ kind: "objects", ids, timeline }),
    },
  ];
}

/** Whether AI can be shown the file: the text files of the project, not such as its strings. */
const isText = (state: ProjectState, file: string) => entryOf(state.files, file) !== undefined;

/** Where a problem is, as a block: its lines of code, else the object it is about. */
function placeOfProblem(
  { t, state, model }: AskContext,
  { file, line, problem }: ListedProblem,
): ChatRef | undefined {
  if (file !== undefined && isText(state, file)) {
    const name = file.slice(file.lastIndexOf("/") + 1);
    return {
      label: line === undefined ? name : t("chat.refs.line", { file: name, line, ...raw }),
      href: formatAddress({
        kind: "file",
        path: file,
        ...(line !== undefined && { from: line, to: line }),
      }),
    };
  }
  const subject = problem?.subject;
  if (!subject) return undefined;
  const timeline = "timeline" in subject ? subject.timeline : undefined;
  if (subject.kind === "clip" && timeline !== undefined) {
    return {
      label: clipLabelOf(t, state, timeline, subject.id),
      href: formatAddress({ kind: "object", id: subject.id, timeline }),
    };
  }
  if (subject.kind === "asset" || subject.kind === "scene" || subject.kind === "sound") {
    return resourceRef(t, state, subject.kind, subject.id);
  }
  if (subject.kind === "track" && model && timeline === model.id) {
    return trackRef(t, model, subject.id);
  }
  return undefined;
}

/** What is wrong, after its block: "错误 scene-error：…", with the file where that is no block. */
function wordsOfProblem(
  { t, state }: AskContext,
  { severity, text, problem, file, line }: ListedProblem,
): string {
  const at = line === undefined ? file : `${file}:${line}`;
  return t("chat.inline.problem", {
    what: [
      t(`chat.inline.severity.${severity}`),
      problem?.code,
      file !== undefined && !isText(state, file) && at,
    ]
      .filter(Boolean)
      .join(" "),
    text,
    ...raw,
  });
}

function trackRef(t: TFunction, model: TimelineModel, id: string): ChatRef | undefined {
  const row = model.rows.find((each) => each.id === id && !each.gone);
  if (!row) return undefined;
  return {
    label: t("chat.refs.track", { name: shortName(nameOfTrack(t, row)), ...raw }),
    href: formatAddress({ kind: "object", id, timeline: model.id }),
  };
}

function resourceRef(
  t: TFunction,
  state: ProjectState,
  kind: "asset" | "scene" | "sound",
  id: string,
): ChatRef | undefined {
  const map = kind === "asset" ? state.assets : kind === "scene" ? state.scenes : state.sounds;
  const named = entryOf(
    map as Readonly<Record<string, { readonly name?: string }>> | undefined,
    id,
  );
  if (!named) return undefined;
  return {
    label: t(`chat.refs.${kind}`, { name: shortName(named.name || id), ...raw }),
    href: formatAddress({ kind: "object", id, timeline: undefined }),
  };
}

function refsOf(context: AskContext, subject: AskSubject): readonly ChatRef[] {
  const { t, state, model } = context;
  switch (subject.kind) {
    case "refs":
      return subject.refs;
    case "asset":
    case "scene":
    case "sound": {
      const ref = resourceRef(t, state, subject.kind, subject.id);
      return ref ? [ref] : [];
    }
    case "file": {
      const { path, from, to = from } = subject;
      const file = path.slice(path.lastIndexOf("/") + 1);
      const label =
        from === undefined
          ? file
          : from === to
            ? t("chat.refs.line", { file, line: from, ...raw })
            : t("chat.refs.lines", { file, from, to, ...raw });
      const lines = from === undefined ? {} : { from, to: to ?? from };
      return [{ label, href: formatAddress({ kind: "file", path, ...lines }) }];
    }
    case "problems":
      return [];
  }
  if (!model) return [];
  const timeline = model.id;
  switch (subject.kind) {
    case "clips": {
      const boxes = subject.ids.flatMap((id) => model.boxes.get(id) ?? []);
      return blocksOf(
        t,
        timeline,
        boxes
          .toSorted((a, b) => a.start - b.start || a.id.localeCompare(b.id))
          .map(({ id }) => ({
            id,
            ref: {
              label: clipLabelOf(t, state, timeline, id),
              href: formatAddress({ kind: "object", id, timeline }),
            },
          })),
      );
    }
    case "marker": {
      const box = model.markers.find(({ id }) => id === subject.id);
      if (!box) return [];
      const { name } = box.marker;
      return [
        {
          label: name
            ? t("chat.refs.marker", { name: shortName(name), ...raw })
            : t("chat.refs.markerAt", { time: momentOf(model, box.time).text, ...raw }),
          href: formatAddress({ kind: "object", id: subject.id, timeline }),
        },
      ];
    }
    case "section": {
      const index = model.sections.findIndex(({ id }) => id === subject.id);
      const section = model.sections[index];
      if (!section) return [];
      return [
        {
          label: section.name
            ? t("chat.refs.section", { name: shortName(section.name), ...raw })
            : t("chat.refs.sectionAt", { number: index + 1 }),
          href: formatAddress({ kind: "object", id: subject.id, timeline }),
        },
      ];
    }
    case "track": {
      const ref = trackRef(t, model, subject.id);
      return ref ? [ref] : [];
    }
    case "place": {
      const at = momentOf(model, subject.seconds);
      const track = subject.track === undefined ? undefined : trackRef(t, model, subject.track);
      const time = {
        label: at.text,
        href: formatAddress({ kind: "time", timeline, t: at.time }),
      };
      return track ? [track, time] : [time];
    }
    case "range": {
      const from = momentOf(model, subject.from);
      const to = momentOf(model, subject.to);
      return [
        {
          label: `${from.text}–${to.text}`,
          href: formatAddress({ kind: "time", timeline, t: from.time, to: to.time }),
        },
      ];
    }
    case "property": {
      const all: readonly AskProperty[] = [subject, ...(subject.also ?? [])];
      return blocksOf(
        t,
        timeline,
        all
          .filter(({ clip }) => model.boxes.has(clip))
          .map(({ clip, path, name }) => ({
            id: clip,
            ref: {
              label: t("chat.refs.property", {
                clip: clipLabelOf(t, state, timeline, clip),
                property: name,
                ...raw,
              }),
              href: formatAddress({ kind: "object", id: clip, timeline, property: path }),
            },
          })),
      );
    }
    case "keys":
      return blocksOf(
        t,
        timeline,
        subject.keys.map(({ clip, path, time }) => ({
          id: clip,
          ref: {
            label: t("chat.refs.keyframe", {
              property: propertyName(t, path),
              at: momentOf(model, toSeconds(parseTime(time))).text,
              clip: clipLabelOf(t, state, timeline, clip),
              ...raw,
            }),
            href: formatAddress({ kind: "keyframe", id: clip, timeline, property: path, t: time }),
          },
        })),
      );
  }
}

function propertyName(t: TFunction, path: string): string {
  const head = path.split(".")[0] ?? path;
  return textOf(t, `property.group.${head}`, textOf(t, `property.name.${nameKeyOf(path)}`, path));
}

const VERBS: Partial<Record<AskSubject["kind"], AskVerb>> = {
  place: "add",
  range: "range",
  asset: "use",
  problems: "fix",
};

/**
 * What a draft of a question is kept by: what it points at; a place on the timeline by its track, a
 * range as the one there is, since they are never twice at the same moment.
 */
function keyOf(subject: AskSubject, about: readonly AskRef[]): string {
  if (subject.kind === "place") return `place ${subject.track ?? ""}`;
  if (subject.kind === "range") return "range";
  if (subject.kind === "problems") {
    return `problems ${subject.problems.map(({ id }) => id).join(" ")}`;
  }
  return about.map(({ ref }) => ref?.href ?? "").join(" ");
}

/** What a question about `subject` is about; nothing where it is not in the project any more. */
export function targetOf(context: AskContext, subject: AskSubject): AskTarget | undefined {
  const about: readonly AskRef[] =
    subject.kind === "problems"
      ? subject.problems.map((problem) => ({
          ref: placeOfProblem(context, problem),
          note: wordsOfProblem(context, problem),
        }))
      : refsOf(context, subject).map((ref) => ({ ref }));
  if (about.length === 0) return undefined;
  return {
    key: keyOf(subject, about),
    verb: VERBS[subject.kind] ?? "change",
    about,
    ...(subject.kind === "problems" && { fixes: subject.problems.map(({ id }) => id) }),
  };
}

/** What a question is about, as it goes before the words: blocks, each with what is said of it. */
const aboutText = (about: readonly AskRef[]): string =>
  about
    .map(({ ref, note }) =>
      ref && note !== undefined ? `${linkOf(ref)}（${note}）` : ref ? linkOf(ref) : (note ?? ""),
    )
    .join(" ");

/** The message to AI: what it is about, then what people wrote. */
export function messageOf(about: readonly AskRef[], text: string): string {
  const before = aboutText(about);
  const words = text.trim();
  return before === "" ? words : words === "" ? before : `${before} ${words}`;
}

/** The message that asks to fix problems, one a line where they are several. */
export function fixMessage(t: TFunction, about: readonly AskRef[]): string {
  if (about.length === 1) return t("chat.inline.fixOne", { what: aboutText(about), ...raw });
  const lines = about.map((each) => `- ${aboutText([each])}`).join("\n");
  return `${t("chat.inline.fixMany")}\n${lines}`;
}

/** Whether a block says the same thing as one of these already. */
export const isAbout = (about: readonly AskRef[], href: string): boolean =>
  about.some(({ ref }) => ref?.href === href);

/** The clip a block is of, or lies in, for finding where on the timeline it is. */
export function clipsIn(href: string): readonly string[] {
  const address = parseAddress(href);
  if (address?.kind === "object" || address?.kind === "keyframe") return [address.id];
  return address?.kind === "objects" ? address.ids : [];
}

/** How long the first words of an answer are at most, beside what they are about. */
const WORDS_LENGTH = 90;

/**
 * The first thing AI said in an answer, on one line, without its Markdown: a heading is passed over
 * where words come after it.
 */
export function firstSentence(answer: string): string {
  const lines = answer
    .replace(/```[\s\S]*?(?:```|$)/g, "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !/^([-*_]\s*){3,}$/.test(line));
  const line = lines.find((each) => !/^(#|\|)/.test(each)) ?? lines[0] ?? "";
  const plain = line
    .replace(/^(#{1,6}|>|[-*+]|\d+[.)])\s+/, "")
    .replace(/!?\[((?:\\.|[^\\\]])*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|`)/g, "")
    .replace(/\\([\\[\]*_`])/g, "$1")
    .trim();
  const [first = ""] = plain.split(/(?<=[。！？!?])|(?<=\.)\s/u);
  const chars = [...first.trim()];
  return chars.length > WORDS_LENGTH
    ? `${chars.slice(0, WORDS_LENGTH - 1).join("")}…`
    : first.trim();
}
