import { NEW_FRAME_RATES, newFormat, type FormatShape, type NewProject } from "@animaquill/schema";
import { Emitter } from "./emitter.ts";

/** The format a new project is made in, see `newFormat`. */
export type NewFormat = NonNullable<NewProject["format"]>;
export type NewFrameRate = (typeof NEW_FRAME_RATES)[number];

export interface NewProjectSnapshot {
  /** What the project is called. */
  readonly name: string;
  /** The shape it is made in, and for "custom" the size people typed, as they typed it. */
  readonly shape: FormatShape;
  readonly width: string;
  readonly height: string;
  readonly fps: NewFrameRate;
}

export interface NewProjectOptions {
  /** What the project is called at first. */
  readonly name: string;
  /** Makes it. Called right as people press: the browser only asks for a folder then. */
  readonly make: (name: string, format: NewFormat) => Promise<void>;
}

/** What people choose in "新建项目", without the DOM: what it is called, and its format. */
export class NewProjectDraft {
  readonly #make: NewProjectOptions["make"];
  readonly #emitter = new Emitter();
  #snapshot: NewProjectSnapshot;
  #making: Promise<void> | undefined;

  constructor({ name, make }: NewProjectOptions) {
    this.#make = make;
    this.#snapshot = { name, shape: "landscape", width: "1920", height: "1080", fps: "30" };
  }

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): NewProjectSnapshot => this.#snapshot;

  #set(change: Partial<NewProjectSnapshot>): void {
    this.#snapshot = { ...this.#snapshot, ...change };
    this.#emitter.emit();
  }

  setName(name: string): void {
    this.#set({ name });
  }

  setShape(shape: FormatShape): void {
    this.#set({ shape });
  }

  /** A size of people's own, as they type it: see `format` for whether it can be. */
  setSize(width: string, height: string): void {
    this.#set({ shape: "custom", width, height });
  }

  setFps(fps: NewFrameRate): void {
    this.#set({ fps });
  }

  /** The format people chose, or undefined where the format of a project does not take it. */
  get format(): NewFormat | undefined {
    const { shape, width, height, fps } = this.#snapshot;
    const size = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text.trim()) : Number.NaN);
    return newFormat(
      shape,
      fps,
      shape === "custom" ? { width: size(width), height: size(height) } : undefined,
    );
  }

  /** Whether what people chose can go on now. */
  get canSubmit(): boolean {
    return (
      this.#making === undefined && this.#snapshot.name.trim() !== "" && this.format !== undefined
    );
  }

  /** Makes the project, once: whoever makes it says how it goes. */
  submit(): Promise<void> {
    const { format } = this;
    if (this.canSubmit && format) this.#making = this.#make(this.#snapshot.name.trim(), format);
    return this.made();
  }

  /** Resolves once the project is made, or at once where people did not go on. */
  made(): Promise<void> {
    return this.#making ?? Promise.resolve();
  }
}
