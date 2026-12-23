import type { MediaPick } from "../timeline/editor.ts";
import { Emitter } from "../workbench/emitter.ts";

/** What people marked of a file to use, in its own seconds. */
export interface SourceMarks {
  readonly in?: number;
  readonly out?: number;
}

const NONE: SourceMarks = {};

/**
 * The in and out people set on files of the project, by asset: what goes on the timeline from the
 * panel, the details or with `,` and `.` is only what is between them. This is the state of the
 * window: the file is whole, and clips can be made longer again.
 */
export class SourceMarksState {
  readonly #emitter = new Emitter();
  readonly #marks = new Map<string, SourceMarks>();

  subscribe = this.#emitter.subscribe;

  of(asset: string): SourceMarks {
    return this.#marks.get(asset) ?? NONE;
  }

  /** The other end goes where it would come out the wrong way round. */
  setIn(asset: string, seconds: number): void {
    const { out } = this.of(asset);
    this.#set(asset, { in: seconds, ...(out !== undefined && out > seconds && { out }) });
  }

  setOut(asset: string, seconds: number): void {
    const { in: from } = this.of(asset);
    this.#set(asset, { out: seconds, ...(from !== undefined && from < seconds && { in: from }) });
  }

  clear(asset: string): void {
    if (this.#marks.delete(asset)) this.#emitter.emit();
  }

  /** Another project opened: its assets have none. */
  forget(): void {
    if (this.#marks.size === 0) return;
    this.#marks.clear();
    this.#emitter.emit();
  }

  /** What putting something on the timeline takes of it, with what is marked. */
  pickOf(pick: MediaPick, length: number | undefined): MediaPick {
    const { in: from, out: to } = pick.kind === "asset" ? this.of(pick.id) : NONE;
    if (length === undefined || (from === undefined && to === undefined)) return pick;
    return { ...pick, range: { from: from ?? 0, to: to ?? length } };
  }

  #set(asset: string, marks: SourceMarks): void {
    this.#marks.set(asset, marks);
    this.#emitter.emit();
  }
}
