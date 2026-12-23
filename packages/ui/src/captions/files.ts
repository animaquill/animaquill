import {
  decodeSubtitles,
  readSubtitles,
  subtitlesOf,
  writeSubtitles,
  type CommandCall,
  type CommandResult,
  type Skipped,
  type SubtitleFormat,
  type WhichText,
} from "@animaquill/core";
import { formatTime, newId, type Rational } from "@animaquill/schema";
import type { TFunction } from "i18next";
import { cleanFileName } from "../export/choice.ts";
import { commandFailedText } from "../i18n/failures.ts";
import type { RunWithFonts } from "../text/with-fonts.ts";
import type { TimelineEditor } from "../timeline/editor.ts";
import { Emitter } from "../workbench/emitter.ts";
import type { Notifications } from "../workbench/notifications.ts";
import type { ProjectSession } from "../workbench/session.ts";
import type { CaptionEditor } from "./editor.ts";

/** What the file picker offers for them. */
export const SUBTITLE_FILES = ".srt,.vtt";

export const isSubtitleFile = (name: string): boolean => /\.(srt|vtt)$/iu.test(name);

/** The most items one operation takes. */
const MOST_ITEMS = 1000;
/** More of what was left out of a file is counted and not listed. */
const MOST_LISTED = 50;

export interface SubtitleFile {
  readonly name: string;
  bytes(): Promise<Uint8Array>;
}

/** Where the zero of the files goes, and on which track where there is room. */
export interface SubtitlePlace {
  readonly start: Rational;
  readonly track?: string | undefined;
}

/** A script that becomes captions over a stretch of time. */
export interface ScriptToSpread {
  readonly text: string;
  readonly from: Rational;
  readonly to: Rational;
  readonly maxChars: number;
  /** Whether every other line is the one before it in another language. */
  readonly bilingual: boolean;
  /** What to do with captions that are in that stretch: they stay, on another track, or go. */
  readonly over: "beside" | "replace";
}

interface CaptionFilesOptions {
  readonly t: TFunction;
  readonly session: Pick<ProjectSession, "store">;
  readonly timeline: TimelineEditor;
  readonly captions: CaptionEditor;
  readonly run: RunWithFonts;
  readonly notifications: Notifications;
  readonly saveFile: (file: Blob, name: string) => void;
  /** Shows the list of captions. */
  readonly show: () => void;
}

const plain = { interpolation: { escapeValue: false } } as const;

/** Captions out of files and scripts, and files out of captions. */
export class CaptionFiles {
  readonly #options: CaptionFilesOptions;

  readonly #emitter = new Emitter();
  #script = "";
  #pasting: string | undefined;

  constructor(options: CaptionFilesOptions) {
    this.#options = options;
  }

  subscribe = this.#emitter.subscribe;

  /** The text the dialog for a script starts with; undefined while it is closed. */
  getPasting = (): string | undefined => this.#pasting;

  /** Opens the dialog that makes captions of a script, or closes it without a text. */
  paste(text: string | undefined): void {
    this.#pasting = text;
    this.#emitter.emit();
  }

  /** What people typed as a script and did not make captions of yet. */
  get script(): string {
    return this.#script;
  }

  keepScript(text: string): void {
    this.#script = text;
  }

  get #open() {
    const { store } = this.#options.session;
    const model = this.#options.timeline.model;
    const timeline = store && model ? store.getState().timelines[model.id] : undefined;
    return store && model && timeline ? { store, id: model.id, timeline } : undefined;
  }

  /** The first format of the project, which says how much fits in a line. */
  get format() {
    return this.#options.session.store?.getState().manifest.formats[0];
  }

  /** Brings files in as one step. Whatever did not come in, or not whole, is told. */
  async import(files: readonly SubtitleFile[], place?: SubtitlePlace): Promise<void> {
    const { t, notifications } = this.#options;
    const open = this.#open;
    if (!open || files.length === 0) return;
    const failed: { name: string; text: string }[] = [];
    const read: { name: string; text: string; bilingual: boolean }[] = [];
    for (const file of files) {
      const bytes = await file.bytes().catch(() => undefined);
      const text = bytes && decodeSubtitles(bytes);
      const found = text === undefined ? undefined : readSubtitles(text);
      if (text !== undefined && found && found.subtitles.length > 0)
        read.push({ name: file.name, text, bilingual: found.bilingual });
      else {
        const why = bytes ? "failures.not-subtitles" : "mediaImport.why.not-read";
        failed.push({ name: file.name, text: t(why) });
      }
    }
    const calls = (track: string | undefined) =>
      read.map(({ text }): CommandCall => {
        const start = place && { start: formatTime(place.start) };
        const params = { timeline: open.id, text, ...start, ...(track && { track }) };
        return { type: "caption.import", params };
      });
    let result = read.length > 0 ? await this.#write(calls(place?.track)) : undefined;
    // No room there: they go where there is some, and never over what is there.
    if (result && !result.ok && place?.track !== undefined)
      result = await this.#write(calls(undefined));
    if (result && !result.ok) {
      notifications.push(commandFailedText(t, result.error));
      return;
    }
    const done = (result?.results ?? []) as readonly {
      readonly tracks: readonly string[];
      readonly count: number;
      readonly skipped: readonly Skipped[];
    }[];
    const count = done.reduce((sum, one) => sum + one.count, 0);
    const left = done.flatMap(({ skipped }, index) =>
      skipped.map(({ line, why }) => ({
        name: t("captions.import.line", {
          line,
          name: read.length > 1 ? read[index]?.name : "",
          ...plain,
        }),
        text: t(`captions.import.why.${why}`),
      })),
    );
    if (count === 0) {
      if (failed.length > 0)
        notifications.push(
          failed.length === 1 && failed[0]
            ? t("mediaImport.one", { ...failed[0], ...plain, text: failed[0].text })
            : t("mediaImport.count.failed", { count: failed.length }),
          { details: failed.length > 1 ? failed : [], stays: true },
        );
      return;
    }
    const before = open.timeline.clips;
    const now = this.#open?.timeline.clips ?? {};
    const fresh = Object.keys(now).filter((id) => before[id] === undefined);
    this.#reveal(done[0]?.tracks[0], fresh);
    const said = [
      t("captions.import.done", { count }),
      ...(left.length > 0 ? [t("captions.import.skipped", { count: left.length })] : []),
      ...(failed.length > 0 ? [t("mediaImport.count.failed", { count: failed.length })] : []),
    ].join(t("captions.import.and"));
    const details = [...failed, ...left.slice(0, MOST_LISTED)];
    notifications.push(said, {
      details,
      stays: details.length > 0,
      ...(read.some(({ bilingual }) => bilingual) && {
        actions: [
          { label: t("captions.import.notBilingual"), run: () => this.#joinLanguages(fresh) },
        ],
      }),
    });
  }

  async #write(calls: readonly CommandCall[]): Promise<CommandResult | undefined> {
    const { store } = this.#options.session;
    return store && this.#options.run(store, calls);
  }

  #reveal(track: string | undefined, clips: readonly string[]): void {
    const { captions, timeline, show } = this.#options;
    if (track !== undefined) captions.showTrack(track);
    show();
    timeline.flash({ clips: new Set(clips) });
  }

  /** What was taken for a second language is another line of the same text after all. */
  #joinLanguages(ids: readonly string[]): void {
    const open = this.#open;
    if (!open) return;
    const items = ids.flatMap((id) => {
      const source = open.timeline.clips[id]?.source as
        { readonly text?: unknown; readonly second?: unknown } | undefined;
      const { text, second } = source ?? {};
      return typeof text === "string" && typeof second === "string"
        ? [{ id, text: `${text}\n${second}`, second: "" }]
        : [];
    });
    const calls: CommandCall[] = [];
    for (let at = 0; at < items.length; at += MOST_ITEMS) {
      const part = items.slice(at, at + MOST_ITEMS);
      calls.push({ type: "caption.update", params: { timeline: open.id, items: part } });
    }
    if (calls.length > 0) void this.#write(calls);
  }

  /** Makes captions of a script. Resolves to whether they are there. */
  async spread({ text, from, to, maxChars, bilingual, over }: ScriptToSpread): Promise<boolean> {
    const { t, notifications, captions } = this.#options;
    const open = this.#open;
    if (!open) return false;
    const { track } = captions.getSnapshot();
    const there = over === "replace" ? captions.within({ from, to }).map(({ id }) => id) : [];
    const timeline = open.id;
    const make = (on: string | undefined): readonly CommandCall[] => [
      ...(there.length > 0 ? [{ type: "clip.remove", params: { timeline, clips: there } }] : []),
      {
        type: "caption.fromScript",
        params: {
          timeline,
          text,
          start: formatTime(from),
          end: formatTime(to),
          maxChars,
          bilingual,
          ...(on !== undefined && { track: on }),
        },
      },
    ];
    const isBeside = over === "beside" && captions.within({ from, to }).length > 0;
    const id = newId("track");
    const calls = isBeside
      ? [{ type: "track.add", params: { timeline, id, kind: "caption" } }, ...make(id)]
      : make(track);
    const result = await this.#write(calls);
    if (!result) return false;
    if (!result.ok) {
      notifications.push(commandFailedText(t, result.error));
      return false;
    }
    const made = result.results.at(-1) as { readonly track: string; readonly count: number };
    const clips = Object.keys(this.#open?.timeline.clips ?? {});
    this.#reveal(
      made.track,
      clips.filter((clip) => open.timeline.clips[clip] === undefined),
    );
    return true;
  }

  /** Saves the captions of the track that is shown as a file. */
  save(format: SubtitleFormat, which: WhichText): void {
    const { t, captions, saveFile } = this.#options;
    captions.commit();
    const open = this.#open;
    const { track } = captions.getSnapshot();
    if (!open || track === undefined) return;
    const state = open.store.getState();
    const text = writeSubtitles(subtitlesOf(state, open.timeline, [track]), { format, which });
    const { name } = state.manifest;
    const full = which === "second" ? `${name}-${t("captions.export.second")}` : name;
    const type = format === "srt" ? "application/x-subrip" : "text/vtt";
    saveFile(new Blob([text], { type }), `${cleanFileName(full) || "captions"}.${format}`);
  }
}
