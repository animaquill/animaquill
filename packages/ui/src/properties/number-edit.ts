import type { PropertySpec } from "@animaquill/schema";
import { Emitter } from "../workbench/emitter.ts";
import { formatNumber, parseNumber, scrubbed, stepped, type ScrubKeys } from "./scrub.ts";

/** Moving less than this is a click, as on the timeline. */
const CLICK_REACH = 4;

/** What a field shows and whom it tells. */
export interface NumberEditProps {
  readonly spec: PropertySpec;
  /** What dragging starts from. */
  readonly value: number;
  /** The value is not its own but follows something else, so there is nothing to start typing from. */
  readonly automatic: boolean;
  readonly readOnly: boolean;
  /**
   * The field is about several things with values of their own, which `value` is only the first of:
   * dragging and the arrow keys say how far each of them goes, as `by`, and typing gives them all
   * the same. With "times", `by` is how many times its own value each of them comes to, and dragging
   * and the arrow keys start from once.
   */
  readonly several?: boolean | "times" | undefined;
  /** Their values differ, so there is none to show or to start typing from. */
  readonly mixed?: boolean | undefined;
  readonly onPreview: (value: number, by?: number) => void;
  readonly onCommit: (value: number, by?: number) => void;
  readonly onCancel: () => void;
}

export interface NumberEditState {
  /** What is being typed. */
  readonly typed: string | undefined;
  /** Where a drag, or an arrow key that is held, is right now. */
  readonly dragged: number | undefined;
  /** What it comes to for each of several, as they are told; none where they all get the same. */
  readonly by: number | undefined;
}

interface Drag {
  readonly pointer: number;
  readonly x: number;
  readonly start: number;
  moved: boolean;
  latest: number | undefined;
}

/** What arrow keys do until one of them comes up, which is one step. */
interface Nudge {
  readonly start: number;
  /** It started from a number that was typed and not written yet, which goes for all of several. */
  readonly typed: boolean;
  latest: number;
}

const IDLE: NumberEditState = { typed: undefined, dragged: undefined, by: undefined };

/** Without the limits, which each of several values has for itself. */
function unlimited({ min: _min, max: _max, softMin: _low, softMax: _high, ...spec }: PropertySpec) {
  return spec;
}

/**
 * How a number gets changed. Dragging only shows, and letting go writes once. A click, or getting
 * there with Tab, starts typing, which writes on Enter or when leaving. While typing, the arrow keys
 * go up and down, and a key that comes up writes. Escape takes back what is not written yet.
 * What does not change anything writes nothing, so it leaves nothing to undo.
 */
export class NumberEdit {
  readonly #emitter = new Emitter();
  #props: NumberEditProps;
  #snapshot = IDLE;
  #drag: Drag | undefined;
  #nudge: Nudge | undefined;
  /** What typing started with, or an arrow key wrote: leaving that as it is changes nothing. */
  #before = "";
  /** The value that text stands for, with the digits it does not show. */
  #exact = 0;

  constructor(props: NumberEditProps) {
    this.#props = props;
  }

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): NumberEditState => this.#snapshot;

  /** Props change with every render, and a gesture goes on with the latest. */
  update(props: NumberEditProps): void {
    this.#props = props;
  }

  #show(snapshot: NumberEditState): void {
    this.#snapshot = snapshot;
    this.#emitter.emit();
  }

  #tell(what: "onPreview" | "onCommit", value: number, start: number, typed = false): void {
    if (this.#props.several && !typed) this.#props[what](value, this.#by(value, start));
    else this.#props[what](value);
  }

  get #isTimes(): boolean {
    return this.#props.several === "times";
  }

  /** Where a gesture starts. */
  get #start(): number {
    return this.#isTimes ? 1 : this.#props.value;
  }

  #by(value: number, start: number): number {
    return this.#isTimes ? value / start : value - start;
  }

  /** What steps and limits go by. */
  get #spec(): PropertySpec {
    const { spec, several } = this.#props;
    // So many times has limits as well: never nothing at all, or less.
    return several && !this.#isTimes ? unlimited(spec) : spec;
  }

  /** Whether this press is for dragging. A field that is being typed in is an ordinary text box. */
  press(pointer: number, x: number): boolean {
    if (this.#props.readOnly || this.#snapshot.typed !== undefined) return false;
    this.#drag = { pointer, x, start: this.#start, moved: false, latest: undefined };
    return true;
  }

  move(pointer: number, x: number, keys: ScrubKeys): void {
    const drag = this.#drag;
    if (drag?.pointer !== pointer) return;
    const pixels = x - drag.x;
    if (!drag.moved && Math.abs(pixels) < CLICK_REACH) return;
    drag.moved = true;
    const next = scrubbed(this.#spec, drag.start, pixels, keys);
    if (next === drag.latest) return;
    drag.latest = next;
    this.#show({ ...this.#snapshot, dragged: next, by: this.#by(next, drag.start) });
    this.#tell("onPreview", next, drag.start);
  }

  /** Says whether it was a click after all. */
  release(pointer: number): boolean {
    const drag = this.#drag;
    if (drag?.pointer !== pointer) return false;
    this.#drag = undefined;
    if (!drag.moved) return true;
    this.#show(IDLE);
    if (drag.latest === undefined || drag.latest === drag.start) this.#props.onCancel();
    else this.#tell("onCommit", drag.latest, drag.start);
    return false;
  }

  /** Escape, or the pointer got lost. */
  cancelDrag(): void {
    const drag = this.#drag;
    this.#drag = undefined;
    if (!drag?.moved) return;
    this.#show(IDLE);
    this.#props.onCancel();
  }

  startTyping(): void {
    const { readOnly, automatic, mixed, value, spec } = this.#props;
    if (readOnly || this.#snapshot.typed !== undefined) return;
    this.#before = automatic || mixed ? "" : formatNumber(value, spec);
    this.#exact = this.#start;
    this.#show({ ...IDLE, typed: this.#before });
  }

  type(text: string): void {
    if (this.#snapshot.typed === undefined) return;
    this.#nudge = undefined;
    this.#show({ ...IDLE, typed: text });
  }

  /** An arrow key, up to however often it repeats: each only shows, see `finishNudge`. */
  nudge(direction: 1 | -1, keys: ScrubKeys): void {
    const { typed } = this.#snapshot;
    if (typed === undefined || this.#props.readOnly) return;
    if (!this.#nudge) {
      const written = parseNumber(typed, this.#props.spec);
      const own = typed === this.#before || written === undefined;
      const from = own ? this.#exact : written;
      this.#nudge = { start: from, typed: !own, latest: from };
    }
    const { start, latest, typed: ofTyped } = this.#nudge;
    const spec = this.#spec;
    const next = stepped(spec, latest, direction, keys);
    if (next === latest) return;
    this.#nudge.latest = next;
    const by = ofTyped ? undefined : this.#by(next, start);
    this.#show({ typed: formatNumber(next, spec), dragged: next, by });
    this.#tell("onPreview", next, start, ofTyped);
  }

  /** The arrow key came up, or the field is left: what it came to is one step. */
  finishNudge(): void {
    const nudge = this.#nudge;
    this.#nudge = undefined;
    if (!nudge || this.#snapshot.typed === undefined) return;
    const { start, typed, latest } = nudge;
    const { mixed, spec, value } = this.#props;
    // What was typed is the same for all of them now, and the next key goes on from there.
    this.#before = mixed && !typed ? "" : formatNumber(latest, spec);
    this.#exact = typed ? latest : this.#isTimes ? 1 : latest;
    this.#show({ ...IDLE, typed: this.#before });
    // What people typed before the key counts as well, so that goes by what is there.
    const same = typed ? !mixed && latest === value : latest === start;
    if (same) this.#props.onCancel();
    else this.#tell("onCommit", latest, start, typed);
  }

  get isInvalid(): boolean {
    const { typed } = this.#snapshot;
    return Boolean(typed) && parseNumber(typed as string, this.#props.spec) === undefined;
  }

  /** Writes what was typed. Something that is no number changes nothing. */
  finishTyping(): void {
    this.finishNudge();
    const { typed } = this.#snapshot;
    if (typed === undefined) return;
    this.#show(IDLE);
    if (typed === this.#before) return;
    const number = parseNumber(typed, this.#props.spec);
    if (number !== undefined) this.#props.onCommit(number);
  }

  discardTyping(): void {
    if (this.#nudge) this.#props.onCancel();
    this.#nudge = undefined;
    if (this.#snapshot.typed !== undefined) this.#show(IDLE);
  }

  /**
   * The field goes away, for example because another clip got selected. A drag is taken back, and
   * what was typed still goes to the clip it was typed for: leaving the field would have written it.
   */
  dispose(): void {
    this.cancelDrag();
    this.finishTyping();
  }
}
