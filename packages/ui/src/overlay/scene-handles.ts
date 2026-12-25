import { readHandles, type ObjectHandles, type Registration } from "@animaquill/core";
import { Emitter } from "../workbench/emitter.ts";
import { readCover, type Cover } from "./cover.ts";

/** What a scene said last about where its objects are. Only ever data, read by `readHandles`. */
interface Answer {
  readonly revision: string;
  /** The frame of the scene it is true of. */
  readonly frame: number;
  readonly raw: unknown;
}

/** What the overlay looks for: the state of the scene of a clip, on the frame it shows. */
type Expected = Omit<Answer, "raw">;

/** What is known of the scene of one clip. */
interface Known {
  expected?: Expected;
  answer?: Answer;
  /** Where its picture has something, as the compositor said it of a frame. */
  covered?: Expected & { readonly cover: Cover };
  read?: {
    readonly answer: Answer;
    readonly registration: Registration;
    readonly reach: number | undefined;
    readonly objects: readonly ObjectHandles[];
  };
  /** How many more answers it can give now, see `ANSWER_RULES`, and when that was worked out. */
  room: number;
  filled: number;
}

export interface SceneHandlesOptions {
  /** Runs something before the next frame of the screen. Gives what stops that. */
  readonly schedule?: (run: () => void) => () => void;
  readonly now?: () => number;
  /** A scene says where its objects are more often than it does by itself. Said once a state. */
  readonly tooMany?: (layer: string, revision: string) => void;
}

/**
 * How many answers the scene of a clip gets to give at once, and in a second. The runtime gives one
 * every 40 milliseconds at most, so only a scene that sends them itself gets near this.
 */
export const ANSWER_RULES = { burst: 40, perSecond: 40 } as const;

/** How many clips that are not asked any more keep what they said last. */
const KEPT = 8;

const NO_HANDLES: readonly ObjectHandles[] = [];

function nextFrame(run: () => void): () => void {
  if (typeof requestAnimationFrame === "function") {
    const frame = requestAnimationFrame(run);
    return () => cancelAnimationFrame(frame);
  }
  const timer = setTimeout(run, 16);
  return () => clearTimeout(timer);
}

const isExpected = ({ expected }: Known, about: Expected | undefined): boolean =>
  expected !== undefined && about?.revision === expected.revision && about.frame === expected.frame;

/**
 * The handles of code objects, as the scenes of clips say where they are. A scene only works that out
 * for a clip that wants it, while nothing plays: see `want`. What it says stays raw until the overlay
 * looks at it, against what the scene registered, so that a handle can only ever reach the numbers of
 * its own object. Code of a project can send as many answers as it likes, so only the last one of
 * each clip is kept, and the overlay looks again once a frame of the screen at most, and only for an
 * answer about what it shows. What the pictures of these clips cover comes along, see `noteCover`.
 */
export class SceneHandles {
  readonly #emitter = new Emitter();
  readonly #wantedEmitter = new Emitter();
  readonly #schedule: (run: () => void) => () => void;
  readonly #now: () => number;
  readonly #tooMany: (layer: string, revision: string) => void;
  #wanted: readonly string[] = [];
  /** By clip. Those that were asked last are at the end. */
  readonly #known = new Map<string, Known>();
  #version = 0;
  /** The overlay is going to hear about an answer before the next frame of the screen. */
  #scheduled = false;
  /** The states of scenes that heard that they say too much. */
  readonly #told = new Set<string>();

  constructor({ schedule = nextFrame, now, tooMany }: SceneHandlesOptions = {}) {
    this.#schedule = schedule;
    this.#now = now ?? (() => performance.now());
    this.#tooMany = tooMany ?? (() => {});
  }

  /** For what draws them. */
  subscribe = this.#emitter.subscribe;
  /** For what asks scenes for them. */
  subscribeWanted = this.#wantedEmitter.subscribe;

  getVersion = (): number => this.#version;

  /** The clips whose scenes are asked to say where their objects are. The same list until it changes. */
  get wanted(): readonly string[] {
    return this.#wanted;
  }

  /**
   * Asks the scenes of these clips to say where their objects are, from now on, and no other ones.
   * What another one said before stays for when it is asked again, as a pointer that goes back and
   * forth between two clips does: what it is on shows right away then, and its next answer corrects
   * that where it moved meanwhile.
   */
  want(layers: readonly string[]): void {
    const was = this.#wanted;
    if (layers.length === was.length && layers.every((layer) => was.includes(layer))) return;
    this.#wanted = [...layers];
    for (const layer of layers) {
      const known = this.#knownOf(layer);
      this.#known.delete(layer);
      this.#known.set(layer, known);
    }
    let spare = this.#known.size - layers.length - KEPT;
    for (const layer of this.#known.keys()) {
      if (spare <= 0) break;
      if (layers.includes(layer)) continue;
      this.#known.delete(layer);
      spare -= 1;
    }
    this.#wantedEmitter.emit();
  }

  /**
   * What a scene said. Only a clip that is asked counts, only the last answer of it is kept, and the
   * overlay hears about one about what it shows before the next frame of the screen.
   */
  note(layer: string, revision: string, frame: number, raw: unknown): void {
    if (!this.#wanted.includes(layer)) return;
    const known = this.#knownOf(layer);
    if (!this.#take(known)) {
      this.#sayTooMany(layer, revision);
      return;
    }
    known.answer = { revision, frame, raw };
    if (isExpected(known, known.answer)) this.#soon();
  }

  /**
   * Where the compositor says that the picture of a clip has something, on a frame of its scene, or
   * that there is no picture. It comes along with the handles, for the clips that are asked, and is
   * kept like them. It is not from the scene, whose code could say it more often than is good.
   */
  noteCover(layer: string, revision: string, frame: number, raw: unknown): void {
    if (!this.#wanted.includes(layer)) return;
    const known = this.#knownOf(layer);
    const before = known.covered?.revision;
    const cover = readCover(raw);
    if (cover) known.covered = { revision, frame, cover };
    else if (known.covered) delete known.covered;
    else return;
    // The first one of a state counts on whichever frame, see `hasPicture`.
    const isNews = known.covered?.revision !== before;
    if (isNews || isExpected(known, { revision, frame })) this.#soon();
  }

  /**
   * Where the picture of a clip has something, on this frame of its scene in this state. Nothing
   * until that is known, and from now on the overlay hears of it, as with `of`.
   */
  coverOf(layer: string, revision: string, frame: number): Cover | undefined {
    const known = this.#expect(layer, revision, frame);
    return isExpected(known, known.covered) ? known.covered?.cover : undefined;
  }

  /**
   * The handles of the objects of a clip, as its scene in this state said where they are on this
   * frame, within `reach` of its middle, from the back to the front. Nothing when it has not said so
   * yet, or said it of another frame. This is also what an answer of that clip has to be about from
   * now on to be heard of.
   */
  of(
    layer: string,
    revision: string,
    frame: number,
    registration: Registration | undefined,
    reach?: number,
  ): readonly ObjectHandles[] {
    const known = this.#expect(layer, revision, frame);
    const { answer, read } = known;
    if (!answer || !registration || !isExpected(known, answer)) return NO_HANDLES;
    if (read?.answer === answer && read.registration === registration && read.reach === reach) {
      return read.objects;
    }
    const { objects } = readHandles(answer.raw, registration.objects, reach);
    known.read = { answer, registration, reach, objects };
    return objects;
  }

  /** Whether the scene of a clip has said where its objects are, on the frame that it shows. */
  hasSaid(layer: string): boolean {
    const known = this.#known.get(layer);
    return known !== undefined && isExpected(known, known.answer);
  }

  /**
   * Whether it is known what people see of the scene of a clip in this state, on whichever frame:
   * its picture is there, or it got there without one.
   */
  hasPicture(layer: string, revision: string): boolean {
    return this.#known.get(layer)?.covered?.revision === revision;
  }

  /** What is known of a clip, whose answers are about this from now on. */
  #expect(layer: string, revision: string, frame: number): Known {
    const known = this.#knownOf(layer);
    const { expected } = known;
    if (expected?.revision !== revision || expected.frame !== frame) {
      known.expected = { revision, frame };
    }
    return known;
  }

  #knownOf(layer: string): Known {
    let known = this.#known.get(layer);
    if (!known) {
      known = { room: ANSWER_RULES.burst, filled: this.#now() };
      this.#known.set(layer, known);
    }
    return known;
  }

  /** Whether there is room for another answer of a clip. Room comes back with time. */
  #take(known: Known): boolean {
    const now = this.#now();
    const elapsed = Math.max(now - known.filled, 0);
    known.filled = now;
    const room = known.room + (elapsed / 1000) * ANSWER_RULES.perSecond;
    known.room = Math.min(room, ANSWER_RULES.burst);
    if (known.room < 1) return false;
    known.room -= 1;
    return true;
  }

  #sayTooMany(layer: string, revision: string): void {
    const key = `${layer}\n${revision}`;
    if (this.#told.has(key)) return;
    this.#told.add(key);
    this.#tooMany(layer, revision);
  }

  /**
   * Something came that counts from now on: a pointer may move, or go up, before the next frame of
   * the screen. Only the looking again waits for that.
   */
  #soon(): void {
    this.#version += 1;
    if (this.#scheduled) return;
    this.#scheduled = true;
    this.#schedule(() => {
      this.#scheduled = false;
      this.#emitter.emit();
    });
  }
}
