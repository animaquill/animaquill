import { NEW_FRAME_RATES, newFormat, type FormatShape, type NewProject } from "@animaquill/schema";
import type { LocalFolder } from "@animaquill/host";
import { Emitter } from "./emitter.ts";

/** The format a new project is made in, see `newFormat`. */
export type NewFormat = NonNullable<NewProject["format"]>;
export type NewFrameRate = (typeof NEW_FRAME_RATES)[number];

/** Where a new project goes: in this browser, or in a folder of its own in one people chose. */
export type NewPlace = "browser" | "folder";

export interface NewProjectSnapshot {
  /** What the project is called. */
  readonly name: string;
  /** The shape it is made in, and for "custom" the size people typed, as they typed it. */
  readonly shape: FormatShape;
  readonly width: string;
  readonly height: string;
  readonly fps: NewFrameRate;
  readonly place: NewPlace;
  /** The folder people chose for it, or the one the last project went to. */
  readonly folder: LocalFolder | undefined;
}

export interface NewProjectOptions {
  /** What the project is called at first. */
  readonly name: string;
  /** Where the last project went, where that was a folder: the next one goes there too. */
  readonly folder?: LocalFolder;
  /**
   * Makes it in the folder the dialog shows, or in this browser without one, and resolves to whether
   * it did: "elsewhere" where that folder cannot have it. Called right as people press: the browser
   * only asks for a folder then.
   */
  readonly make: (
    name: string,
    format: NewFormat,
    folder: LocalFolder | undefined,
  ) => Promise<boolean | "elsewhere">;
}

/** What people choose in "新建项目", without the DOM: what it is called, its format, and its place. */
export class NewProjectDraft {
  readonly #make: NewProjectOptions["make"];
  readonly #emitter = new Emitter();
  #snapshot: NewProjectSnapshot;
  #making: Promise<boolean> | undefined;

  constructor({ name, folder, make }: NewProjectOptions) {
    this.#make = make;
    this.#snapshot = {
      name,
      shape: "landscape",
      width: "1920",
      height: "1080",
      fps: "30",
      place: folder ? "folder" : "browser",
      folder,
    };
  }

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): NewProjectSnapshot => this.#snapshot;

  /** It is being made: nothing can be changed or pressed until that is over. */
  isMaking = (): boolean => this.#making !== undefined;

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

  setPlace(place: NewPlace): void {
    this.#set({ place });
  }

  /** People chose a folder for it, and so that it goes into one. */
  setFolder(folder: LocalFolder): void {
    this.#set({ place: "folder", folder });
  }

  /** The folder cannot have it: people choose another, and nothing goes there meanwhile. */
  #dropFolder(): void {
    this.#set({ folder: undefined });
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
    const { name, place, folder } = this.#snapshot;
    return (
      this.#making === undefined &&
      name.trim() !== "" &&
      this.format !== undefined &&
      (place === "browser" || folder !== undefined)
    );
  }

  /** Makes the project. Where that did not work out, people can change something and go on again. */
  submit(): Promise<boolean | undefined> {
    const { format } = this;
    if (this.canSubmit && format) {
      const { name, place, folder } = this.#snapshot;
      const making = this.#make(name.trim(), format, place === "folder" ? folder : undefined).then(
        (made) => {
          if (made === "elsewhere") this.#dropFolder();
          return made === true;
        },
      );
      this.#making = making;
      this.#emitter.emit();
      const over = () => {
        if (this.#making === making) this.#making = undefined;
        this.#emitter.emit();
      };
      void making.then(over, over);
    }
    return this.made();
  }

  /** Whether the project was made, once that is known; undefined where people did not go on. */
  async made(): Promise<boolean | undefined> {
    return this.#making;
  }
}
