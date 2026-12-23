import type { ModelRef } from "@animaquill/agent";
import type { WindowMemory } from "@animaquill/host";
import type { FORMAT_SHAPES } from "@animaquill/schema";
import { linkOf, type ChatRef } from "../chat/refs.ts";
import { Emitter } from "../workbench/emitter.ts";

/**
 * What people write on the start page to have a video made: their words, files that go with them,
 * the shape and how long it is. Kept in the memory of the window until a project was made of it,
 * so that nothing they wrote goes with a reload or with something that went wrong. Making the
 * project is for the workbench, see `Workbench.startFromAsk`.
 */

export type AskShape = keyof typeof FORMAT_SHAPES;
export const ASK_SHAPES: readonly AskShape[] = ["landscape", "portrait", "square"];

/** How long the video is, in seconds; undefined for as long as it takes. */
export const ASK_LENGTHS = [undefined, 30, 60, 180] as const;
export type AskLength = (typeof ASK_LENGTHS)[number];

export interface AskSnapshot {
  readonly text: string;
  readonly files: readonly File[];
  readonly shape: AskShape;
  readonly length: AskLength;
  /** The model people chose for it; undefined for the one new conversations use. */
  readonly model: ModelRef | undefined;
  /** A project is being made of it. */
  readonly starting: boolean;
}

/** A script people wrote elsewhere: its words go to AI, as it is no asset of a video. */
export interface Script {
  readonly name: string;
  readonly text: string;
}

const MEMORY_KEY = "start.ask";
const EMPTY = {
  text: "",
  files: [],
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

function readKept(text: string | undefined): Partial<AskSnapshot> {
  if (text === undefined) return {};
  try {
    const kept = JSON.parse(text) as Partial<Record<keyof AskSnapshot, unknown>> | null;
    return {
      ...(typeof kept?.text === "string" && { text: kept.text }),
      ...(ASK_SHAPES.includes(kept?.shape as AskShape) && { shape: kept?.shape as AskShape }),
      ...(ASK_LENGTHS.includes(kept?.length as AskLength) && {
        length: kept?.length as AskLength,
      }),
    };
  } catch {
    return {};
  }
}

export class StartAsk {
  readonly #memory: WindowMemory;
  readonly #emitter = new Emitter();
  #snapshot: AskSnapshot;
  /** The shape people chose; without one it goes by their words, see `shapeIn`. */
  #chosen: AskShape | undefined;

  constructor(memory: WindowMemory) {
    this.#memory = memory;
    const kept = readKept(memory.read(MEMORY_KEY));
    this.#chosen = kept.shape;
    this.#snapshot = { ...EMPTY, ...kept, shape: this.#shapeFor(kept.text ?? "") };
  }

  #shapeFor(text: string): AskShape {
    return this.#chosen ?? shapeIn(text) ?? EMPTY.shape;
  }

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): AskSnapshot => this.#snapshot;

  #set(change: Partial<AskSnapshot>): void {
    this.#snapshot = { ...this.#snapshot, ...change };
    const { text, length } = this.#snapshot;
    this.#memory.write(MEMORY_KEY, JSON.stringify({ text, shape: this.#chosen, length }));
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

  /** The same file chosen twice goes once. */
  addFiles(files: readonly File[]): void {
    const same = (one: File, other: File) =>
      one.name === other.name && one.size === other.size && one.lastModified === other.lastModified;
    const added = files.filter(
      (file, index) =>
        ![...this.#snapshot.files, ...files.slice(0, index)].some((each) => same(each, file)),
    );
    if (added.length > 0) this.#set({ files: [...this.#snapshot.files, ...added] });
  }

  removeFile(file: File): void {
    this.#set({ files: this.#snapshot.files.filter((each) => each !== file) });
  }

  /** Whether there is anything to make a video of. */
  get isReady(): boolean {
    const { text, files, starting } = this.#snapshot;
    return !starting && (text.trim() !== "" || files.length > 0);
  }

  /** Runs what makes a project of it, once at a time. It goes only once that says it did. */
  async start(make: (asked: AskSnapshot) => Promise<boolean>): Promise<boolean> {
    if (!this.isReady) return false;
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
