import { usesOf, type CommandFailure, type ProjectState, type ResourceUse } from "@animaquill/core";
import type { Unreadable } from "@animaquill/media";
import type { TFunction } from "i18next";
import type { FontProblem } from "../text/read-font.ts";
import { commandFailedText } from "../i18n/failures.ts";

/** Why a file did not get into the project folder. */
export type CopyFailure =
  /** The path is too long for the system, see `FolderFailure`. */
  | "too-long"
  /** The disk is full. */
  | "full"
  /** The editor may not write the folder now: the folder itself says why. */
  | "folder"
  | "other";

/** Why a file did not come into the project, or not in the place of another one. */
export type FileProblem =
  | Unreadable
  | FontProblem
  /** Larger than what this browser can keep, see `MAX_FILE_BYTES`. */
  | { readonly reason: "too-large" }
  /** This browser could not keep it, most likely for lack of room. */
  | { readonly reason: "not-kept" }
  | { readonly reason: "not-copied"; readonly why: CopyFailure }
  /** It could not be opened, such as one that went away meanwhile. */
  | { readonly reason: "not-read" }
  /** A folder with nothing in it that a project can use. */
  | { readonly reason: "empty-folder" }
  /** A picture on a page that does not let others have it. */
  | { readonly reason: "not-fetched" }
  | { readonly reason: "refused"; readonly failure: CommandFailure };

export interface FailedFile {
  readonly name: string;
  readonly problem: FileProblem;
}

/** An asset as a report names it. */
export interface ReportedAsset {
  readonly id: string;
  readonly name: string;
}

/** What became of the files people brought in at once. */
export interface ImportReport {
  readonly added: readonly ReportedAsset[];
  /** Files the project has already, by their content. */
  readonly known: readonly (ReportedAsset & { readonly file: string })[];
  /** Files of assets that were missing, which are back. */
  readonly restored: readonly ReportedAsset[];
  /** Came in under a name of its own, since `other` has the same one with another content. */
  readonly sameName: readonly (ReportedAsset & { readonly other: string })[];
  /** Videos that came in, whose sound this browser cannot decode. */
  readonly silent: readonly (ReportedAsset & { readonly codec: string })[];
  readonly failed: readonly FailedFile[];
}

/** A name that nothing else has: "片头.mp4" becomes "片头 (2).mp4" where there is one. */
export function freeName(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(name)) return name;
  const dot = name.lastIndexOf(".");
  const [stem, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  for (let number = 2; ; number += 1) {
    const next = `${stem} (${number})${extension}`;
    if (!taken.has(next)) return next;
  }
}

/** Where the sound of a video plays by itself: those places go silent with a file without sound. */
export function soundUsesOf(state: ProjectState, asset: string): readonly ResourceUse[] {
  if (state.assets?.[asset]?.kind !== "video") return [];
  return usesOf(state, { kind: "asset", id: asset }).filter(
    ({ timeline, clip, version, effect }) => {
      if (clip === undefined || effect !== undefined) return false;
      const on = state.timelines[timeline];
      const source =
        version === undefined
          ? on?.clips[clip]?.source
          : (on?.overrides[version]?.clips?.[clip]?.source?.value as { kind?: string } | undefined);
      return source?.kind === "audio";
    },
  );
}

/**
 * Whether an asset can take the file of another without anything of what uses it breaking: the same
 * kind of media, as clips of a video cannot play a sound file, and with sound where clips play the
 * sound of a video.
 */
export function canTakeFileOf(state: ProjectState, asset: string, by: string): boolean {
  const old = state.assets?.[asset];
  const next = state.assets?.[by];
  if (!old || !next || old.kind !== next.kind) return false;
  if (old.kind !== "video" || next.info?.hasAudio !== false) return true;
  return soundUsesOf(state, asset).length === 0;
}

/** What is wrong with a file, and what people can do about it, in one line. */
export function fileProblemText(t: TFunction, problem: FileProblem): string {
  switch (problem.reason) {
    case "format":
      return t(`mediaImport.why.format.${problem.kind}`, { format: problem.format });
    case "codec":
      return t(`mediaImport.why.codec.${problem.track}`, { codec: problem.codec });
    case "not-copied":
      return t(`mediaImport.why.not-copied.${problem.why}`);
    case "refused":
      return commandFailedText(t, problem.failure);
    default:
      return t(`mediaImport.why.${problem.reason}`);
  }
}

/** What to tell people about files they brought in: one line, and more of it by file. */
export interface ImportNews {
  readonly message: string;
  readonly details: readonly { readonly name: string; readonly text: string }[];
}

const plain = { interpolation: { escapeValue: false } } as const;

/**
 * One message for everything that people should know about, or none where all of it just came in:
 * they see that in the panel.
 */
export function importNews(t: TFunction, report: ImportReport): ImportNews | undefined {
  const { added, known, restored, sameName, silent, failed } = report;
  const details = [
    ...failed.map(({ name, problem }) => ({ name, text: fileProblemText(t, problem) })),
    ...silent.map(({ name, codec }) => ({ name, text: t("mediaImport.silent", { codec }) })),
    ...sameName.map(({ name }) => ({ name, text: t("mediaImport.sameName") })),
    ...restored.map(({ name }) => ({ name, text: t("mediaImport.restored") })),
    ...known.map(({ name, file }) => ({
      name: file,
      text: name === file ? t("mediaImport.known") : t("mediaImport.knownAs", { name, ...plain }),
    })),
  ];
  const [only, more] = details;
  if (!only) return undefined;
  if (!more) {
    return { message: t("mediaImport.one", { ...only, ...plain }), details: [] };
  }
  const parts = [
    ...(failed.length > 0 ? [t("mediaImport.count.failed", { count: failed.length })] : []),
    ...(silent.length > 0 ? [t("mediaImport.count.silent", { count: silent.length })] : []),
    ...(sameName.length > 0 ? [t("mediaImport.count.sameName", { count: sameName.length })] : []),
    ...(restored.length > 0 ? [t("mediaImport.count.restored", { count: restored.length })] : []),
    ...(known.length > 0 ? [t("mediaImport.count.known", { count: known.length })] : []),
  ];
  return {
    message:
      added.length > 0
        ? t("mediaImport.some", { count: added.length, rest: parts.join("，"), ...plain })
        : `${parts.join("，")}。`,
    details,
  };
}
