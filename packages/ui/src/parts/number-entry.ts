import { Emitter } from "../workbench/emitter.ts";
import { sumOf } from "./sum.ts";

/** Moving less than this is a click, as on the timeline. */
const CLICK_REACH = 4;
/** Enough for anything a person means, without the noise of sums in binary. */
const KEPT_DIGITS = 6;

export interface StepKeys {
  /** Ten times as far. */
  readonly shift: boolean;
  /** A tenth. */
  readonly alt: boolean;
}

/** How a kind of number reads and moves. */
export interface NumberScale {
  readonly min?: number | undefined;
  readonly max?: number | undefined;
  format(value: number): string;
  /** What people typed, or undefined when it is no number. */
  parse(text: string): number | undefined;
  /** Where dragging so many pixels from a value gets to. */
  dragged(start: number, pixels: number, keys: StepKeys): number;
  /** Where one press of an arrow key gets to. */
  stepped(start: number, direction: 1 | -1, keys: StepKeys): number;
}

export interface PlainScale {
  readonly min?: number;
  readonly max?: number;
  /** One press of an arrow key. */
  readonly step?: number;
  /** One pixel of dragging, where that is not the step. */
  readonly perPixel?: number;
  /** How many digits show after the point. */
  readonly digits?: number;
  /** After the number, such as `%` or ` px`. People can leave it out. */
  readonly unit?: string;
  /** How many the value is per one that shows, such as 0.01 for a share as a percentage. */
  readonly per?: number;
}

const escaped = (text: string) => text.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`);

/** The scale of an ordinary number, between its limits and with its unit. */
export function plainScale(options: PlainScale = {}): NumberScale {
  const { min, max, step = 1, digits = 2, unit = "", per = 1 } = options;
  const { perPixel = step } = options;
  const speed = ({ shift, alt }: StepKeys) => (shift ? 10 : 1) * (alt ? 0.1 : 1);
  const kept = (value: number) => {
    const limited = Math.min(Math.max(value, min ?? -Infinity), max ?? Infinity);
    return Number(limited.toFixed(KEPT_DIGITS));
  };
  const suffix = unit.trim() === "" ? undefined : new RegExp(`${escaped(unit.trim())}\\s*$`, "iu");
  return {
    min,
    max,
    format: (value) => `${Number((value / per).toFixed(digits))}${unit}`,
    parse(text) {
      const plain = text.normalize("NFKC").trim();
      const number = sumOf(suffix ? plain.replace(suffix, "") : plain);
      return number === undefined ? undefined : kept(number * per);
    },
    dragged: (start, pixels, keys) => kept(start + pixels * perPixel * speed(keys)),
    stepped: (start, direction, keys) => kept(start + direction * step * speed(keys)),
  };
}

/** What a field shows and whom it tells. */
export interface NumberEntryProps {
  readonly scale: NumberScale;
  /** Undefined where there is none to show, such as of several that differ. */
  readonly value: number | undefined;
  /** What dragging and the arrow keys start from without a value. */
  readonly from: number;
  readonly readOnly: boolean;
  readonly onPreview: ((value: number) => void) | undefined;
  readonly onCommit: (value: number) => void;
  readonly onCancel: (() => void) | undefined;
}

export interface NumberEntryState {
  /** What is being typed. */
  readonly typed: string | undefined;
  /** Where a drag, or an arrow key that is held, is right now. */
  readonly moved: number | undefined;
}

interface Drag {
  readonly pointer: number;
  readonly x: number;
  readonly start: number;
  moved: boolean;
  latest: number | undefined;
}

const IDLE: NumberEntryState = { typed: undefined, moved: undefined };

/**
 * How a number gets changed. Dragging only shows, and letting go writes once. A click, or getting
 * there with Tab, starts typing, which writes on Enter or when leaving. While typing, the arrow keys
 * go up and down, and a key that comes up writes. Escape takes back what is not written yet.
 * What does not change anything writes nothing, so it leaves nothing to undo.
 */
export class NumberEntry {
  readonly #emitter = new Emitter();
  #props: NumberEntryProps;
  #snapshot = IDLE;
  #drag: Drag | undefined;
  /** What arrow keys do until one of them comes up, which is one step. */
  #held: { readonly start: number; latest: number } | undefined;
  /** What typing started with, or an arrow key wrote: leaving that as it is changes nothing. */
  #before = "";
  /** The value that text stands for, with the digits it does not show. */
  #exact = 0;

  constructor(props: NumberEntryProps) {
    this.#props = props;
  }

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): NumberEntryState => this.#snapshot;

  /** Props change with every render, and a gesture goes on with the latest. */
  update(props: NumberEntryProps): void {
    this.#props = props;
  }

  #show(snapshot: NumberEntryState): void {
    this.#snapshot = snapshot;
    this.#emitter.emit();
  }

  get #now(): number {
    return this.#props.value ?? this.#props.from;
  }

  /** Whether this press is for dragging. A field that is being typed in is an ordinary text box. */
  press(pointer: number, x: number, overName = false): boolean {
    if (this.#props.readOnly || (!overName && this.#snapshot.typed !== undefined)) return false;
    this.#drag = { pointer, x, start: this.#now, moved: false, latest: undefined };
    return true;
  }

  move(pointer: number, x: number, keys: StepKeys): void {
    const drag = this.#drag;
    if (drag?.pointer !== pointer) return;
    const pixels = x - drag.x;
    if (!drag.moved && Math.abs(pixels) < CLICK_REACH) return;
    drag.moved = true;
    const next = this.#props.scale.dragged(drag.start, pixels, keys);
    if (next === drag.latest) return;
    drag.latest = next;
    this.#show({ typed: undefined, moved: next });
    this.#props.onPreview?.(next);
  }

  /** Says whether it was a click after all. */
  release(pointer: number): boolean {
    const drag = this.#drag;
    if (drag?.pointer !== pointer) return false;
    this.#drag = undefined;
    if (!drag.moved) return true;
    this.#show(IDLE);
    if (drag.latest === undefined || drag.latest === this.#props.value) this.#props.onCancel?.();
    else this.#props.onCommit(drag.latest);
    return false;
  }

  /** Escape, or the pointer got lost. */
  cancelDrag(): void {
    const drag = this.#drag;
    this.#drag = undefined;
    if (!drag?.moved) return;
    this.#show(IDLE);
    this.#props.onCancel?.();
  }

  startTyping(): void {
    const { readOnly, value, scale } = this.#props;
    if (readOnly || this.#snapshot.typed !== undefined) return;
    this.#before = value === undefined ? "" : scale.format(value);
    this.#exact = this.#now;
    this.#show({ typed: this.#before, moved: undefined });
  }

  type(text: string): void {
    if (this.#snapshot.typed === undefined) return;
    this.#held = undefined;
    this.#show({ typed: text, moved: undefined });
  }

  /** An arrow key, up to however often it repeats: each only shows, see `letGo`. */
  nudge(direction: 1 | -1, keys: StepKeys): void {
    const { typed } = this.#snapshot;
    const { readOnly, scale } = this.#props;
    if (typed === undefined || readOnly) return;
    if (!this.#held) {
      const written = typed === this.#before ? undefined : scale.parse(typed);
      this.#held = { start: this.#exact, latest: written ?? this.#exact };
    }
    const next = scale.stepped(this.#held.latest, direction, keys);
    if (next === this.#held.latest) return;
    this.#held.latest = next;
    this.#show({ typed: scale.format(next), moved: next });
    this.#props.onPreview?.(next);
  }

  /** The arrow key came up, or the field is left: what it came to is one step. */
  letGo(): void {
    const held = this.#held;
    this.#held = undefined;
    if (!held || this.#snapshot.typed === undefined) return;
    this.#before = this.#props.scale.format(held.latest);
    this.#exact = held.latest;
    this.#show({ typed: this.#before, moved: undefined });
    if (held.latest === held.start) this.#props.onCancel?.();
    else this.#props.onCommit(held.latest);
  }

  get isInvalid(): boolean {
    const { typed } = this.#snapshot;
    return Boolean(typed) && this.#props.scale.parse(typed as string) === undefined;
  }

  /** Writes what was typed. Something that is no number changes nothing. */
  finishTyping(): void {
    this.letGo();
    const { typed } = this.#snapshot;
    if (typed === undefined) return;
    this.#show(IDLE);
    if (typed === this.#before) return;
    const number = this.#props.scale.parse(typed);
    if (number !== undefined) this.#props.onCommit(number);
  }

  discardTyping(): void {
    if (this.#held) this.#props.onCancel?.();
    this.#held = undefined;
    if (this.#snapshot.typed !== undefined) this.#show(IDLE);
  }

  /** The field goes away: a drag is taken back, and what was typed is written, as when leaving. */
  dispose(): void {
    this.cancelDrag();
    this.finishTyping();
  }
}
