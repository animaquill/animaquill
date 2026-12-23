import type { CommandFailure } from "@animaquill/core";
import {
  describeMissing,
  describeMissingEffect,
  describeUnsupported,
  describeValueIssue,
  type EffectMissing,
  type TransitionMedia,
  type TransitionMissing,
  type TransitionUse,
  type ValueIssue,
} from "@animaquill/schema";
import type { TFunction } from "i18next";
import zhCN from "./zh-CN.json";

/**
 * Why a change did not happen, in words for people: from its code and parameters, see `FAILURES`
 * of the core. The words are `failures.*` of the texts. What the format says about a value has its
 * words in the format, which the problems of a project use as well.
 */

/** Looks up a text and fills it in, the way i18next's `t` does. */
export type Translate = (key: string, values?: Readonly<Record<string, unknown>>) => string;

/**
 * The texts without i18next, for what has none at hand, such as the folder session: Chinese, which
 * is the only language so far.
 */
export const plainTranslate: Translate = (key, values = {}) => {
  let text: unknown = zhCN;
  for (const part of key.split(".")) {
    text = typeof text === "object" && text !== null ? (text as Record<string, unknown>)[part] : "";
  }
  if (typeof text !== "string") return key;
  return text.replaceAll(/\{\{(\w+)\}\}/g, (_, name: string) => String(values[name] ?? ""));
};

type Params = Readonly<Record<string, unknown>>;

const str = (value: unknown) => (typeof value === "string" ? value : String(value ?? ""));

function invalidValue(t: Translate, params: Params): string {
  const rule = str(params.rule);
  switch (rule) {
    case "type":
    case "min":
    case "max":
    case "choice":
      return describeValueIssue(params as unknown as ValueIssue);
    case "retired-property": {
      if (params.path === "time.speed") return t("failures.invalid-value.retired-speed", params);
      const text = str(params.path).startsWith("caption.") ? "text" : "crop";
      return t(`failures.invalid-value.${rule}.${text}`, params);
    }
    case "format":
      return params.path
        ? t("failures.invalid-value.format", params)
        : t("failures.invalid-value.formatPlain", params);
    case "replace-same":
      return t(`failures.invalid-value.${rule}`, {
        ...params,
        kind: t(`failures.kinds.${str(params.kind)}`),
      });
    case "speed-kind":
    case "freeze-kind":
      return t(`failures.invalid-value.${rule}`, { name: params.name ?? params.clip });
    case "one-of":
      return t("failures.invalid-value.one-of", {
        paths: (params.paths as readonly string[]).join("、"),
      });
    case "source-kind":
      return params.version === undefined
        ? t("failures.invalid-value.source-kind", params)
        : t("failures.invalid-value.source-kind-version", params);
    default:
      return t(`failures.invalid-value.${rule}`, params);
  }
}

function notFound(t: Translate, params: Params): string {
  const kind = str(params.kind);
  if (kind === "effect" && params.why !== undefined) {
    return describeMissingEffect(params.why as EffectMissing);
  }
  if (kind === "effect" && params.clip !== undefined) {
    return t("failures.not-found.effectOfClip", params);
  }
  return t(`failures.not-found.${kind}`, params);
}

const namesOf = (params: Params) =>
  ((params.clips ?? []) as readonly { readonly id: string; readonly name?: string }[]).map(
    (clip) => clip.name ?? clip.id,
  );

/**
 * A failure with the names that people see for its clips. Commands only know a name that somebody
 * gave a clip, and most are called what their file or their words are.
 */
export function withClipNames(
  failure: CommandFailure,
  nameOf: (clip: string) => string | undefined,
): CommandFailure {
  const params: Params = failure.params;
  const named = <T extends { readonly name?: unknown }>(one: T, id: unknown): T => {
    const name = one.name === undefined && typeof id === "string" ? nameOf(id) : undefined;
    return name === undefined ? one : { ...one, name };
  };
  const { clips } = params;
  const all = Array.isArray(clips)
    ? { clips: clips.map((one) => (typeof one === "object" ? named(one, one.id) : one)) }
    : {};
  return { ...failure, params: { ...named(params, params.clip), ...all } } as CommandFailure;
}

/** What a failure says, without the code. */
export function failureMessage(failure: CommandFailure, t: Translate = plainTranslate): string {
  const { code, params } = failure;
  const key = `failures.${code}`;
  switch (code) {
    case "invalid-params": {
      const issues = (params.issues ?? []) as readonly { path: string; message: string }[];
      const [first] = issues;
      const message = first ? t(key, first) : "";
      return issues.length > 1
        ? t("failures.more", { message, count: issues.length - 1 })
        : message;
    }
    case "user-only":
      if (params.param !== undefined) return t(`${key}.param`, params);
      return params.command !== undefined ? t(`${key}.command`, params) : t(`${key}.tags`);
    case "not-found":
      return notFound(t, params);
    case "id-taken":
      if (params.kind === "effect") return t(`${key}.effect`, params);
      return t(`${key}.plain`, { ...params, by: t(`failures.kinds.${str(params.by)}`) });
    case "wrong-track":
    case "not-adjacent":
    case "asset-in-use":
    case "not-text":
    case "entry-in-use":
    case "missing-entry":
    case "path-taken":
    case "transition-too-long":
    case "conflict-not-taken":
    case "merge-would-break": {
      const which = str(params.holds ?? params.why ?? params.by ?? params.kind);
      return t(`${key}.${which}`, params);
    }
    case "caption-overlap": {
      const [first] = params.overlaps as readonly {
        readonly first: { readonly text: string };
        readonly second: { readonly text: string };
        readonly by: string;
      }[];
      const count = Number(params.count);
      return t(count > 1 ? `${key}.more` : `${key}.plain`, {
        first: first?.first.text,
        second: first?.second.text,
        by: first?.by,
        count,
      });
    }
    case "unknown-text-style":
    case "unknown-font":
      return t(key, {
        ...params,
        known: ((params.known ?? []) as readonly string[]).join("、"),
      });
    case "font-unavailable":
      return t(`${key}.${str(params.reason)}`, {
        fonts: ((params.fonts ?? []) as readonly string[]).join("、"),
        paths: ((params.paths ?? []) as readonly string[]).join("、"),
      });
    case "overlap": {
      const names = namesOf(params);
      return params.moved
        ? t(`${key}.moved`, { names: names.join("、") })
        : t(`${key}.plain`, { names: names[0] ?? "" });
    }
    case "ripple-blocked": {
      const names = namesOf(params);
      const shown = names.slice(0, 3).join("、");
      return names.length > 3
        ? t(`${key}.more`, { names: shown, count: names.length })
        : t(`${key}.plain`, { names: shown });
    }
    case "would-vanish": {
      const names = namesOf(params);
      const shown = names.slice(0, 3).join("、");
      return names.length > 3
        ? t(`${key}.more`, { names: shown, count: names.length })
        : t(`${key}.plain`, { names: shown });
    }
    case "source-start":
    case "source-end":
      return t(key, { name: params.name ?? params.clip });
    case "transition-missing":
      return describeMissing(params.why as TransitionMissing);
    case "transition-unsupported":
      return describeUnsupported(
        str(params.type),
        params.media as TransitionMedia,
        params.use as TransitionUse,
      );
    case "file-too-large":
      return t(key, { ...params, size: Number(params.limit) / 1024 ** 2 });
    case "not-in-use":
      return t(key, { ...params, kind: t(`failures.kinds.${str(params.kind)}`) });
    case "undo-blocked":
      return t(`${key}.${failure.obstacle ?? "changed"}`);
    case "invalid-batch":
      return t(params.path === undefined ? `${key}.plain` : `${key}.path`, params);
    case "not-animatable":
      return t(params.track === undefined ? `${key}.plain` : `${key}.track`, params);
    case "invalid-value":
      return invalidValue(t, params);
    default:
      return t(key, params);
  }
}

/** The `t` of i18next as a `Translate`. */
export const translateWith =
  (t: TFunction): Translate =>
  (key, values) =>
    String(t(key as never, values as never));

/** The notice for a change that did not happen. */
export const commandFailedText = (t: TFunction, failure: CommandFailure): string =>
  t("notice.commandFailed", { message: failureMessage(failure, translateWith(t)) });
