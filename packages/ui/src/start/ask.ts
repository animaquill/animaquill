import type { ModelRef } from "@animaquill/agent";
import {
  UNSENT_START,
  unsentFileKey,
  type UnsentFiles,
  type UnsentWords,
  type WindowMemory,
} from "@animaquill/host";
import type { FORMAT_SHAPES } from "@animaquill/schema";
import { linkOf, type ChatRef } from "../chat/refs.ts";
import { Emitter } from "../workbench/emitter.ts";

/**
 * What people write on the start page to have a video made: their words, files that go with them,
 * the shape and how long it is. Kept until a project was made of it, so that nothing they wrote goes
 * with a reload, with something that went wrong or with the window: each window has its own, and a
 * new one goes on with the last that was written (`Host.unsent`). Making the project is for the
 * workbench, see `Workbench.startFromAsk`.
 */

export type AskShape = keyof typeof FORMAT_SHAPES;
export const ASK_SHAPES: readonly AskShape[] = ["landscape", "portrait", "square"];

/** How long the video is, in seconds; undefined for as long as it takes. */
export const ASK_LENGTHS = [undefined, 30, 60, 180] as const;
export type AskLength = (typeof ASK_LENGTHS)[number];

export interface AskSnapshot {
  readonly text: string;
  readonly files: readonly File[];
  /** Files that went with the words before a reload and could not be kept, for people to choose again. */
  readonly lost: readonly LostFile[];
  readonly shape: AskShape;
  readonly length: AskLength;
  /** The model people chose for it; undefined for the one new conversations use. */
  readonly model: ModelRef | undefined;
  /** A project is being made of it. */
  readonly starting: boolean;
}

/** What is left of a file that is not here any more. */
export type LostFile = Pick<File, "name" | "size" | "lastModified">;

/** A script people wrote elsewhere: its words go to AI, as it is no asset of a video. */
export interface Script {
  readonly name: string;
  readonly text: string;
}

const MEMORY_KEY = "start.ask";
/** Larger files are not kept through a reload: writing them would take as long as copying them. */
const MAX_KEPT_FILE_BYTES = 200_000_000;
const EMPTY = {
  text: "",
  files: [],
  lost: [],
  shape: "landscape",
  length: undefined,
  model: undefined,
  starting: false,
} as const satisfies AskSnapshot;

const SCRIPT_NAME = /\.(txt|md|markdown|srt|vtt)$/i;
/** Words that say a shape by themselves. */
const SAYS_SHAPE: readonly (readonly [AskShape, RegExp])[] = [
  ["portrait", /竖[屏版]|竖着|9\s*[:：比]\s*16/],
  ["square", /方形|正方|1\s*[:：比]\s*1(?!\d)/],
  ["landscape", /横[屏版]|16\s*[:：比]\s*9/],
];

/** The shape that people's words ask for, where they say one and no other. */
export function shapeIn(text: string): AskShape | undefined {
  const said = SAYS_SHAPE.filter(([, words]) => words.test(text));
  return said.length === 1 ? said[0]?.[0] : undefined;
}

/** What the dialog that chooses files lists. */
export const ASK_ACCEPT = "image/*,audio/*,video/*,.txt,.md,.markdown,.srt,.vtt";
/** The same for people who have a voice or a script already. */
export const SCRIPT_ACCEPT = "audio/*,video/*,.txt,.md,.markdown,.srt,.vtt";
export const isScript = (file: Pick<File, "name">): boolean => SCRIPT_NAME.test(file.name);

/** How many characters of what people wrote the name of the project gets. */
export const NAME_LENGTH = 12;

const WORD = /[\p{Script=Latin}\d]/u;

/** Words that were cut off, without what the cut left of a clause or of a word with spaces around. */
function tidyEnd(cut: string, next: string): string {
  const clause = /^(.{4,})[，,：:]/u.exec(cut)?.[1];
  if (clause !== undefined) return clause;
  return WORD.test(next) && WORD.test(cut.at(-1) ?? "") ? cut.replace(/\s\S*$/u, "") : cut;
}

/**
 * What the project is called at first: how the words begin, up to where their first sentence ends
 * or `NAME_LENGTH` characters, or the name of the first file where there are none.
 */
export function nameFor(text: string, files: readonly Pick<File, "name">[]): string | undefined {
  const line = text
    .split("\n")
    .map((each) => each.trim())
    .find((each) => each !== "");
  const [sentence = ""] = (line ?? "").split(/[。！？!?；;]/).filter((each) => each.trim() !== "");
  const whole = [...sentence.replace(/\s+/g, " ").trim()];
  const cut = whole.slice(0, NAME_LENGTH).join("");
  const name = whole.length > NAME_LENGTH ? tidyEnd(cut, whole[NAME_LENGTH] ?? "") : cut;
  const clean = name.replace(/[\s，,、：:。.]+$/u, "");
  if (clean) return clean;
  return files[0]?.name.replace(/\.[^.]+$/, "").trim() || undefined;
}

/** Words of the interface that go into what AI gets. */
export interface AskWords {
  length(seconds: number): string;
  assets(list: string): string;
  script(name: string): string;
}

/** What goes to AI: what people wrote, how long it is to be, the assets, and the scripts. */
export function messageOf(
  { text, length }: Pick<AskSnapshot, "text" | "length">,
  scripts: readonly Script[],
  assets: readonly ChatRef[],
  words: AskWords,
): string {
  return [
    text.trim(),
    length === undefined ? "" : words.length(length),
    assets.length > 0 ? words.assets(assets.map(linkOf).join(" ")) : "",
    ...scripts.map((script) => `${words.script(script.name)}\n${script.text.trim()}`),
  ]
    .filter((part) => part !== "")
    .join("\n\n");
}

const isLostFile = (value: unknown): value is LostFile => {
  const file = value as Partial<Record<keyof LostFile, unknown>> | null;
  return (
    typeof file?.name === "string" &&
    typeof file.size === "number" &&
    typeof file.lastModified === "number"
  );
};

const isModelRef = (value: unknown): value is ModelRef => {
  const ref = value as Partial<Record<keyof ModelRef, unknown>> | null | undefined;
  return typeof ref?.service === "string" && typeof ref.model === "string";
};

type Kept = Partial<Pick<AskSnapshot, "text" | "shape" | "length" | "model">> & {
  readonly files?: readonly LostFile[];
};

function readKept(text: string | undefined): Kept {
  if (text === undefined) return {};
  try {
    const kept = JSON.parse(text) as Partial<Record<keyof Kept, unknown>> | null;
    return {
      ...(typeof kept?.text === "string" && { text: kept.text }),
      ...(ASK_SHAPES.includes(kept?.shape as AskShape) && { shape: kept?.shape as AskShape }),
      ...(ASK_LENGTHS.includes(kept?.length as AskLength) && {
        length: kept?.length as AskLength,
      }),
      ...(isModelRef(kept?.model) && { model: kept.model }),
      ...(Array.isArray(kept?.files) && { files: kept.files.filter(isLostFile) }),
    };
  } catch {
    return {};
  }
}

const isSame = (one: LostFile, other: LostFile) => unsentFileKey(one) === unsentFileKey(other);

/** Where what people write is kept: for this window, and for when it is gone. */
export interface AskPlaces {
  readonly memory: WindowMemory;
  readonly unsent?: UnsentWords;
  readonly files?: UnsentFiles;
}

export class StartAsk {
  readonly #places: AskPlaces;
  readonly #emitter = new Emitter();
  #snapshot: AskSnapshot;
  /** The shape people chose; without one it goes by their words, see `shapeIn`. */
  #chosen: AskShape | undefined;
  /** What this window wrote last for when it is gone: what another wrote since is not its to clear. */
  #left: string | undefined;

  constructor(places: AskPlaces) {
    this.#places = places;
    const here = places.memory.read(MEMORY_KEY);
    const left = places.unsent?.read(UNSENT_START);
    if (here === undefined || here === left) this.#left = left;
    const { files = [], shape, ...kept } = readKept(here ?? left);
    this.#chosen = shape;
    this.#snapshot = {
      ...EMPTY,
      ...kept,
      lost: files,
      shape: this.#shapeFor(kept.text ?? ""),
    };
  }

  /** Gets back the files that were kept: the others stay `lost`. */
  async load(): Promise<void> {
    const { lost } = this.#snapshot;
    if (lost.length === 0) return;
    const found =
      (await this.#places.files?.read(lost.map(unsentFileKey)).catch((error: unknown) => {
        console.warn("The files of the start page could not be read", error);
        return [];
      })) ?? [];
    this.#take(found);
  }

  #shapeFor(text: string): AskShape {
    return this.#chosen ?? shapeIn(text) ?? EMPTY.shape;
  }

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): AskSnapshot => this.#snapshot;

  #set(change: Partial<AskSnapshot>): void {
    this.#snapshot = { ...this.#snapshot, ...change };
    const { text, length, model, files, lost } = this.#snapshot;
    const kept = JSON.stringify({
      text,
      shape: this.#chosen,
      length,
      model,
      files: [...files, ...lost].map(({ name, size, lastModified }) => ({
        name,
        size,
        lastModified,
      })),
    });
    const { memory, unsent } = this.#places;
    memory.write(MEMORY_KEY, kept);
    if (text !== "" || files.length > 0 || lost.length > 0) {
      if (kept !== this.#left) unsent?.write(UNSENT_START, kept);
      this.#left = kept;
    } else if (this.#left !== undefined) {
      if (unsent?.read(UNSENT_START) === this.#left) unsent.write(UNSENT_START, undefined);
      this.#left = undefined;
    }
    this.#emitter.emit();
  }

  write(text: string): void {
    this.#set({ text, shape: this.#shapeFor(text) });
  }

  setShape(shape: AskShape): void {
    this.#chosen = shape;
    this.#set({ shape });
  }

  setLength(length: AskLength): void {
    this.#set({ length });
  }

  setModel(model: ModelRef | undefined): void {
    this.#set({ model });
  }

  #take(files: readonly File[]): readonly File[] {
    const { files: before, lost } = this.#snapshot;
    const added = files.filter(
      (file, index) => ![...before, ...files.slice(0, index)].some((each) => isSame(each, file)),
    );
    if (added.length === 0) return added;
    this.#set({
      files: [...before, ...added],
      lost: lost.filter((each) => !added.some((file) => isSame(each, file))),
    });
    return added;
  }

  /** The same file chosen twice goes once. */
  addFiles(files: readonly File[]): void {
    const added = this.#take(files).filter(({ size }) => size <= MAX_KEPT_FILE_BYTES);
    this.#places.files?.add(added).catch((error: unknown) => {
      console.warn("A file of the start page could not be kept", error);
    });
  }

  /** What people chose for a file that was lost, whatever it is, in its place. */
  replaceLost(lost: LostFile, files: readonly File[]): void {
    if (files.length === 0) return;
    this.removeFile(lost);
    this.addFiles(files);
  }

  removeFile(file: LostFile): void {
    const { files, lost } = this.#snapshot;
    this.#set({
      files: files.filter((each) => !isSame(each, file)),
      lost: lost.filter((each) => !isSame(each, file)),
    });
    this.forgetFiles([file]);
  }

  /** Files that went into a project, or that people took away, are kept no longer. */
  forgetFiles(files: readonly LostFile[]): void {
    this.#places.files?.remove(files.map(unsentFileKey)).catch((error: unknown) => {
      console.warn("A file of the start page could not be taken away", error);
    });
  }

  /** Whether all of what people chose is here, and no project is being made of it. */
  get isWhole(): boolean {
    return !this.#snapshot.starting && this.#snapshot.lost.length === 0;
  }

  /** Whether there is anything to make a video of, and all of it is here. */
  get isReady(): boolean {
    const { text, files } = this.#snapshot;
    return this.isWhole && (text.trim() !== "" || files.length > 0);
  }

  /** Runs what makes a project of it, once at a time. It goes only once that says it did. */
  async start(
    make: (asked: AskSnapshot) => Promise<boolean>,
    { evenBlank = false } = {},
  ): Promise<boolean> {
    if (!(evenBlank ? this.isWhole : this.isReady)) return false;
    const asked = this.#snapshot;
    this.#set({ starting: true });
    let made = false;
    try {
      made = await make(asked);
      return made;
    } finally {
      if (made) this.#chosen = undefined;
      this.#set(made ? EMPTY : { starting: false });
    }
  }
}
