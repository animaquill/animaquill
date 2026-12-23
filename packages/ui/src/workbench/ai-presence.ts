import {
  USER,
  isFileBatch,
  objectKey,
  objectOfPath,
  type ObjectRef,
  type Origin,
  type Path,
  type ProjectStore,
} from "@animaquill/core";
import {
  clipsWith,
  elementOf,
  ownerOfFile,
  propertyAt,
  touchedBy,
  type AiDoing,
  type AiTouch,
  type AiView,
} from "./ai-touch.ts";
import { Emitter } from "./emitter.ts";

/** What AI does on an object, or did: see `AiPresence`. */
export interface AiMark {
  readonly ref: ObjectRef;
  /** What it does there now; nothing once it only left something changed. */
  readonly doing?: AiDoing;
  /** It changed this lately, and people did not touch it since. */
  readonly changed?: true;
  /** Who, by the id of the conversation, or `mcp:` and the session of a tool. */
  readonly worker: string;
  /** Who, as a tag says it. */
  readonly label: string;
  /** The elements of its scene that this is about, where it is not about all of the clip. */
  readonly elements?: readonly string[];
}

/** A property that AI changed lately, which people can take back on its own. */
export interface AiChange {
  readonly origin: Origin;
  readonly worker: string;
  /** Where it wrote: any path of a part stands for it in `undoOriginPart`. */
  readonly path: Path;
}

/** Where a worker changed the timeline last, while that is news. */
export interface AiPlace {
  readonly worker: string;
  readonly label: string;
  readonly timeline: string;
  readonly clips: ReadonlySet<string>;
}

export interface AiPresenceSnapshot {
  /** By `objectKey`. */
  readonly marks: ReadonlyMap<string, AiMark>;
  /** By `changeKey`. */
  readonly changes: ReadonlyMap<string, AiChange>;
  readonly places: readonly AiPlace[];
  /** Clips that were written just now, and a number that tells two times apart. */
  readonly written: { readonly clips: ReadonlySet<string>; readonly serial: number };
  /**
   * People went on to something else since AI changed anything: the timeline and the rows keep
   * saying what it changed, and the picture does not any more.
   */
  readonly quiet: boolean;
}

/** The key of a property of a clip or a track, as the rows of properties and keys look it up. */
export const changeKey = (owner: string, property: string): string => `${owner}\n${property}`;

export interface AiPresenceOptions {
  /** What the editor shows now. */
  readonly view: () => AiView;
  /**
   * What the tag of a worker says. `alone` while no other conversation is at work, when there is
   * nobody to tell it apart from.
   */
  readonly labelOf: (worker: string, alone: boolean) => string;
  readonly now?: () => number;
}

/** Whatever shows, shows this long, so that a call of a few milliseconds is no flicker. */
export const SHOWN_MS = 1200;
/**
 * How long after its last call an AI tool on this computer still counts as at work: it thinks
 * between its calls, and nothing says when it is done.
 */
export const TOOL_REST_MS = 20_000;
/** How long after its turn the place that a worker changed is still news. */
export const PLACE_MS = 8000;
/** The most clips a place keeps: enough to say where, and little to look at while people scroll. */
const MOST_PLACED = 500;

/** Workers that are AI tools on this computer, by their session. */
export const toolWorker = (session: string): string => `mcp:${session}`;
export const isToolWorker = (worker: string): boolean => worker.startsWith("mcp:");

interface Live {
  readonly ref: ObjectRef;
  /** It is changed once something was written: a call that says it will can still be refused. */
  readonly how: AiDoing;
  readonly since: number;
  /** When it is only looked at again, unless something more is written there before. */
  readonly easesAt?: number | undefined;
  /** Part of what the worker does now. What is not stays until it showed for `SHOWN_MS`. */
  held: boolean;
  readonly elements: readonly string[] | undefined;
}

/** One turn of a worker, by what it changes the project as. */
interface Turn {
  readonly worker: string;
  /** Its place in the order of all that began and ended, see `#tick`. */
  readonly began: number;
  over: number | undefined;
}

interface Worker {
  readonly id: string;
  /** What it changes the project as. */
  origin: Origin | undefined;
  /** Its turn runs, or it is taken to go on, see `TOOL_REST_MS`. */
  busy: boolean;
  /** When a tool is taken to be done, where nothing of it runs. */
  restsAt: number | undefined;
  readonly live: Map<string, Live>;
  place: { readonly timeline: string; readonly clips: ReadonlySet<string> } | undefined;
  placeUntil: number | undefined;
}

interface ChangedObject {
  readonly ref: ObjectRef;
  /** Undefined once something about it was changed that is of no element of its scene. */
  elements: Set<string> | undefined;
}

/** What a task or a batch changed, as far as it still stands and is news. */
interface Changed {
  readonly worker: string;
  readonly objects: Map<string, ChangedObject>;
  readonly properties: Map<string, AiChange>;
  /** Objects that people changed since, which are not news any more, whatever goes back later. */
  readonly touched: Set<string>;
}

const EMPTY: AiPresenceSnapshot = {
  marks: new Map(),
  changes: new Map(),
  places: [],
  written: { clips: new Set(), serial: 0 },
  quiet: false,
};

const overlaps = (a: Path, b: Path): boolean => {
  const length = Math.min(a.length, b.length);
  for (let index = 0; index < length; index++) if (a[index] !== b[index]) return false;
  return true;
};

/**
 * Where AI is in the project, for people to see while they work on it too: what it looks at and
 * what it changes now, and what it changed last. The conversations of the chat and the AI tools on
 * this computer say what they call; what they wrote comes from the project itself, so it is right
 * whatever a call said: what a call is about counts as looked at until something is written there,
 * so a change that waits for people, or is refused, never shows as made. A step shows until the next
 * one that is about something, also while the model thinks: that is when people wonder where it is.
 * What was changed is news until people touch it, it is taken back, or a turn that began after it
 * was over changes something. Without the DOM: the timeline, the preview, the rows of properties and
 * the lists all draw this one snapshot.
 */
export class AiPresence {
  readonly #options: AiPresenceOptions;
  readonly #now: () => number;
  readonly #emitter = new Emitter();
  readonly #workers = new Map<string, Worker>();
  /** By origin, the one that changed something last at the end. */
  readonly #changed = new Map<Origin, Changed>();
  readonly #turns = new Map<Origin, Turn>();
  #tick = 0;
  #store: ProjectStore | undefined;
  #unsubscribe: (() => void) | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #written = EMPTY.written;
  #quiet = false;
  #snapshot = EMPTY;

  constructor(options: AiPresenceOptions) {
    this.#options = options;
    this.#now = options.now ?? Date.now;
  }

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): AiPresenceSnapshot => this.#snapshot;

  /** Another project is open, or none. */
  follow(store: ProjectStore | undefined): void {
    if (store === this.#store) return;
    this.#unsubscribe?.();
    this.#store = store;
    this.#workers.clear();
    this.#changed.clear();
    this.#turns.clear();
    this.#quiet = false;
    this.#unsubscribe = store?.subscribe(() => this.#heard(store));
    this.#update();
  }

  dispose(): void {
    this.#unsubscribe?.();
    clearTimeout(this.#timer);
  }

  #workerOf(id: string): Worker {
    const known = this.#workers.get(id);
    if (known) return known;
    const made: Worker = {
      id,
      origin: undefined,
      busy: false,
      restsAt: undefined,
      live: new Map(),
      place: undefined,
      placeUntil: undefined,
    };
    this.#workers.set(id, made);
    return made;
  }

  /** A worker is at work as an origin from now on. */
  #begin(id: string, origin: Origin): Worker {
    const worker = this.#workerOf(id);
    if (worker.origin !== origin) this.#turnOver(worker);
    worker.origin = origin;
    worker.busy = true;
    worker.restsAt = undefined;
    const known = this.#turns.get(origin);
    // A tool that rested goes on with the same batch.
    if (known) known.over = undefined;
    else this.#turns.set(origin, { worker: id, began: ++this.#tick, over: undefined });
    return worker;
  }

  #turnOver({ origin }: Worker): void {
    const turn = origin === undefined ? undefined : this.#turns.get(origin);
    if (turn) turn.over ??= ++this.#tick;
  }

  /** A turn of a conversation starts: `origin` is what it changes the project as. */
  start(id: string, origin: Origin): void {
    const known = this.#workers.get(id);
    if (known?.busy && known.origin === origin) return;
    this.#begin(id, origin);
    // People said something new: what is on the picture from before is behind them.
    if (!isToolWorker(id)) this.#quiet = true;
    this.#update();
  }

  /** A worker calls a tool. */
  call(id: string, origin: Origin, tool: string, parameters: unknown): void {
    const store = this.#store;
    if (!store) return;
    const worker = this.#begin(id, origin);
    const touch = touchedBy(tool, parameters, store.getState(), this.#options.view());
    // A call about nothing in particular leaves it where it was.
    if (touch) this.#step(worker, touch);
    this.#update();
  }

  /** The call of an AI tool on this computer has its answer: it thinks now, or is done. */
  rest(id: string): void {
    const worker = this.#workers.get(id);
    if (!worker) return;
    worker.restsAt = this.#now() + TOOL_REST_MS;
    this.#update();
  }

  /** The turn of a worker is over. Where people stopped it, it is gone at once. */
  end(id: string, stopped = false): void {
    const worker = this.#workers.get(id);
    if (!worker || (!worker.busy && !stopped)) return;
    this.#over(worker, stopped);
    this.#update();
  }

  #over(worker: Worker, stopped: boolean): void {
    this.#turnOver(worker);
    worker.busy = false;
    worker.restsAt = undefined;
    if (stopped) {
      worker.live.clear();
      worker.place = undefined;
      return;
    }
    for (const live of worker.live.values()) live.held = false;
    worker.placeUntil = this.#now() + PLACE_MS;
  }

  /** People went on to something else, such as another clip. */
  goOn(): void {
    if (this.#quiet || this.#changed.size === 0) return;
    if ([...this.#workers.values()].some(({ busy }) => busy)) return;
    this.#quiet = true;
    this.#update();
  }

  /** Who a worker is, as its tag says it now. */
  nameOf(id: string): string {
    return this.#options.labelOf(id, this.#chatsBesides(id).length === 0);
  }

  /** The other conversations at work. */
  #chatsBesides(id: string): readonly Worker[] {
    return [...this.#workers.values()].filter(
      (other) => other.busy && other.id !== id && !isToolWorker(other.id),
    );
  }

  /** What tags say may have changed, as when a conversation got its title. */
  refresh(): void {
    const said = new Map<string, string>();
    const { marks, places } = this.#snapshot;
    for (const { worker, label } of [...marks.values(), ...places]) said.set(worker, label);
    for (const [worker, label] of said) {
      if (this.nameOf(worker) !== label) {
        this.#update();
        return;
      }
    }
  }

  /**
   * What an origin changed is news still, as after the page loaded again, when its undo log is all
   * there is of it. The picture stays as people left it.
   */
  restore(origin: Origin, id: string): void {
    if (!this.#store || this.#changed.size > 0) return;
    const at = ++this.#tick;
    this.#turns.set(origin, { worker: id, began: at, over: at });
    this.#changed.set(origin, this.#standing(origin, id, new Set()));
    this.#quiet = true;
    this.#update();
  }

  /** The object with what goes along with it: a file with its scene, a scene with its clips. */
  #with(ref: ObjectRef): readonly ObjectRef[] {
    const state = this.#store?.getState();
    if (!state) return [ref];
    const owner = ref.kind === "file" ? ownerOfFile(state, ref.id) : undefined;
    const made = owner ?? ref;
    const clips = made.kind === "scene" || made.kind === "sound" ? clipsWith(state, made) : [];
    return [ref, ...(owner ? [owner] : []), ...clips];
  }

  #step(worker: Worker, touch: AiTouch): void {
    for (const live of worker.live.values()) live.held = false;
    for (const object of touch.objects) {
      const elements = object.kind === "clip" ? touch.elements.get(object.id) : undefined;
      for (const ref of this.#with(object)) this.#holdCalled(worker, ref, touch.how, elements);
    }
  }

  /** A call is about an object: that is looking at it, also where it says it will change it. */
  #holdCalled(
    worker: Worker,
    ref: ObjectRef,
    says: AiDoing,
    elements: readonly string[] | undefined,
  ): void {
    const key = objectKey(ref);
    const known = worker.live.get(key);
    const now = this.#now();
    if (known?.how === "changing") {
      // What it just changed shows as that for as long as anything does, also when it reads it right
      // after; and where it says it goes on changing it, there is time for that to be written.
      const easesAt = Math.max(known.since, says === "changing" ? now : 0) + SHOWN_MS;
      if (now < easesAt) {
        const about = elements ?? known.elements;
        worker.live.set(key, { ...known, held: true, easesAt, elements: about });
        return;
      }
    }
    const since = known?.how === "looking" ? known.since : now;
    worker.live.set(key, { ref, how: "looking", since, held: true, elements });
  }

  /** It wrote something about an object. */
  #holdWritten(worker: Worker, ref: ObjectRef): void {
    const key = objectKey(ref);
    const known = worker.live.get(key);
    const since = known?.how === "changing" ? known.since : this.#now();
    worker.live.set(key, { ref, how: "changing", since, held: true, elements: undefined });
  }

  /** The project changed: AI wrote, people did, or something went back. */
  #heard(store: ProjectStore): void {
    const { change } = store;
    if (!change) return;
    const { origin, takesBack } = change;
    const { paths, partial } = store.keptChanges().at(-1) ?? { paths: [] };
    if (origin === USER) {
      if (takesBack || this.#changed.size === 0) return;
      this.#touchedByPeople(paths);
      if (partial) queueMicrotask(() => this.#lookAgain(store, [...this.#changed.keys()]));
      return;
    }
    if (!origin.startsWith("ai:") || isFileBatch(origin)) return;
    if (takesBack) {
      // The undo log has it right after those who listen heard of it.
      queueMicrotask(() => this.#wentBack(store, origin));
      return;
    }
    this.#wrote(origin, paths);
    // Which objects, it knows; the rest of the properties of each only its undo log has.
    if (partial) queueMicrotask(() => this.#lookAgain(store, [origin]));
  }

  /** Something of what an origin changed went back, or is there again. */
  #wentBack(store: ProjectStore, origin: Origin): void {
    if (store !== this.#store) return;
    const before = this.#changed.get(origin);
    const id = before?.worker ?? this.#turns.get(origin)?.worker;
    if (id === undefined || (!before && this.#changed.size > 0)) return;
    this.#changed.set(origin, this.#standing(origin, id, before?.touched ?? new Set()));
    this.#update();
  }

  /**
   * Works out what is left of what origins changed from their undo logs, after a change of so many
   * places that its record only says which objects.
   */
  #lookAgain(store: ProjectStore, origins: readonly Origin[]): void {
    if (store !== this.#store) return;
    for (const origin of origins) {
      const before = this.#changed.get(origin);
      if (!before) continue;
      const changed = this.#standing(origin, before.worker, before.touched);
      this.#changed.set(origin, changed);
      const worker = this.#workers.get(before.worker);
      if (worker?.origin !== origin) continue;
      for (const { ref, how } of worker.live.values()) {
        if (how === "changing") this.#holdElements(worker, ref, changed);
      }
    }
    this.#update();
  }

  #wrote(origin: Origin, paths: readonly Path[]): void {
    let turn = this.#turns.get(origin);
    if (!turn) {
      // Nobody said it began, so nobody says when it is over either.
      const at = ++this.#tick;
      turn = { worker: origin, began: at, over: at };
      this.#turns.set(origin, turn);
    }
    const id = turn.worker;
    let changed = this.#changed.get(origin);
    if (!changed) {
      // A later turn that changes something takes the place of those that were over when it began.
      // What ran along with it stays: people have not seen the end of that yet.
      for (const other of this.#changed.keys()) {
        const over = this.#turns.get(other)?.over;
        if (over !== undefined && over < turn.began) this.#changed.delete(other);
      }
      changed = { worker: id, objects: new Map(), properties: new Map(), touched: new Set() };
    }
    // Last, so that it wins where another one changed the same.
    this.#changed.delete(origin);
    this.#changed.set(origin, changed);
    this.#quiet = false;
    const clips = new Map<string, Set<string>>();
    const worker = this.#workerOf(id);
    for (const path of paths) {
      const object = objectOfPath(path);
      changed.touched.delete(objectKey(object));
      const element = this.#note(changed, origin, path);
      for (const ref of this.#with(object)) {
        if (worker.busy) this.#holdWritten(worker, ref);
        if (ref.kind !== "clip" || ref.timeline === undefined) continue;
        const on = clips.get(ref.timeline) ?? new Set();
        if (on.size < MOST_PLACED) on.add(ref.id);
        clips.set(ref.timeline, on);
      }
      if (element !== undefined && worker.busy) this.#holdElements(worker, object, changed);
    }
    this.#place(worker, clips);
    this.#update();
  }

  /** While a clip is only changed at elements of its scene, that is where it shows. */
  #holdElements(worker: Worker, ref: ObjectRef, changed: Changed): void {
    const key = objectKey(ref);
    const live = worker.live.get(key);
    const elements = changed.objects.get(key)?.elements;
    if (live) worker.live.set(key, { ...live, elements: elements && [...elements] });
  }

  #place(worker: Worker, clips: ReadonlyMap<string, ReadonlySet<string>>): void {
    const state = this.#store?.getState();
    const there = [...clips].flatMap(([timeline, ids]) => {
      const known = state?.timelines[timeline]?.clips ?? {};
      const left = new Set([...ids].filter((id) => Object.hasOwn(known, id)));
      return left.size > 0 ? [{ timeline, clips: left }] : [];
    });
    if (there.length === 0) return;
    const shown = this.#options.view().timeline;
    worker.place = there.find(({ timeline }) => timeline === shown) ?? there[0];
    worker.placeUntil = this.#now() + PLACE_MS;
    const written = new Set(there.flatMap((each) => [...each.clips]));
    this.#written = { clips: written, serial: this.#written.serial + 1 };
  }

  /** Notes a place that an origin wrote. Gives the element of a scene it is about, if it is. */
  #note(changed: Changed, origin: Origin, path: Path): string | undefined {
    const object = objectOfPath(path);
    if (object.kind === "project" || object.kind === "timeline") return undefined;
    const place = propertyAt(path);
    const element = place && elementOf(place.property);
    if (place) {
      const { id, property } = place;
      changed.properties.set(changeKey(id, property), { origin, worker: changed.worker, path });
    }
    // People went on with the object: a property of it that they left alone is all there is to say.
    if (changed.touched.has(objectKey(object))) return element;
    for (const ref of this.#with(object)) {
      const key = objectKey(ref);
      const known = changed.objects.get(key);
      if (!known) {
        changed.objects.set(key, {
          ref,
          elements: element === undefined ? undefined : new Set([element]),
        });
      } else if (element === undefined) known.elements = undefined;
      else known.elements?.add(element);
    }
    return element;
  }

  /** What still stands of what an origin changed, from its undo log. */
  #standing(origin: Origin, worker: string, touched: Set<string>): Changed {
    const changed: Changed = { worker, objects: new Map(), properties: new Map(), touched };
    for (const { state, blocked, paths } of this.#store?.partsOf(origin) ?? []) {
      if (state !== "done" || blocked === "changed") continue;
      for (const path of paths) this.#note(changed, origin, path);
    }
    return changed;
  }

  /** What people change is theirs from then on: it is no news of AI any more. */
  #touchedByPeople(paths: readonly Path[]): void {
    let any = false;
    for (const changed of this.#changed.values()) {
      for (const path of paths) {
        const object = objectOfPath(path);
        if (object.kind === "project" || object.kind === "timeline") continue;
        for (const ref of this.#with(object)) {
          const key = objectKey(ref);
          if (!changed.objects.delete(key)) continue;
          changed.touched.add(key);
          any = true;
        }
        for (const [key, each] of changed.properties) {
          if (overlaps(each.path, path)) any = changed.properties.delete(key) || any;
        }
      }
    }
    if (any) this.#update();
  }

  /** Works out what shows now, and looks again when some of it is over. */
  #update(): void {
    const now = this.#now();
    let next = Number.POSITIVE_INFINITY;
    for (const worker of this.#workers.values()) {
      if (worker.restsAt !== undefined) {
        if (now >= worker.restsAt) this.#over(worker, false);
        else next = Math.min(next, worker.restsAt);
      }
      for (const [key, live] of worker.live) {
        const { held, since, easesAt } = live;
        if (held) {
          if (easesAt === undefined) continue;
          if (now < easesAt) next = Math.min(next, easesAt);
          else {
            const { ref, elements } = live;
            worker.live.set(key, { ref, how: "looking", since: now, held, elements });
          }
        } else if (now >= since + SHOWN_MS) worker.live.delete(key);
        else next = Math.min(next, since + SHOWN_MS);
      }
      if (worker.place && !worker.busy && worker.placeUntil !== undefined) {
        if (now >= worker.placeUntil) worker.place = undefined;
        else next = Math.min(next, worker.placeUntil);
      }
      if (!worker.busy && worker.live.size === 0 && !worker.place) this.#workers.delete(worker.id);
    }
    clearTimeout(this.#timer);
    this.#timer =
      next === Number.POSITIVE_INFINITY
        ? undefined
        : setTimeout(() => this.#update(), Math.max(next - now, 0));
    this.#snapshot = this.#picture();
    this.#emitter.emit();
  }

  #picture(): AiPresenceSnapshot {
    const labels = new Map<string, string>();
    const labelOf = (id: string) => {
      const known = labels.get(id);
      if (known !== undefined) return known;
      const label = this.nameOf(id);
      labels.set(id, label);
      return label;
    };
    const marks = new Map<string, AiMark>();
    const changes = new Map<string, AiChange>();
    for (const { worker, objects, properties } of this.#changed.values()) {
      for (const [key, { ref, elements }] of objects) {
        marks.set(key, {
          ref,
          changed: true,
          worker,
          label: labelOf(worker),
          ...(elements && { elements: [...elements] }),
        });
      }
      for (const [key, change] of properties) changes.set(key, change);
    }
    const doing: Live["how"][] = ["looking", "changing"];
    // What is changed goes over what is only looked at.
    for (const how of doing) {
      for (const { id, live } of this.#workers.values()) {
        for (const [key, each] of live) {
          if (each.how !== how) continue;
          const elements = each.elements;
          marks.set(key, {
            ref: each.ref,
            doing: how,
            ...(marks.get(key)?.changed && { changed: true as const }),
            worker: id,
            label: labelOf(id),
            ...(elements && elements.length > 0 && { elements }),
          });
        }
      }
    }
    const places = [...this.#workers.values()].flatMap(({ id, place }): AiPlace[] =>
      place ? [{ worker: id, label: labelOf(id), ...place }] : [],
    );
    return {
      marks: marks.size === 0 ? EMPTY.marks : marks,
      changes: changes.size === 0 ? EMPTY.changes : changes,
      places: places.length === 0 ? EMPTY.places : places,
      written: this.#written,
      quiet: this.#quiet,
    };
  }
}

/** The marks of the clips of a timeline, by their id. */
export function clipMarksOn(
  marks: ReadonlyMap<string, AiMark>,
  timeline: string | undefined,
): ReadonlyMap<string, AiMark> {
  const clips = new Map<string, AiMark>();
  if (timeline === undefined) return clips;
  for (const mark of marks.values()) {
    if (mark.ref.kind === "clip" && mark.ref.timeline === timeline) clips.set(mark.ref.id, mark);
  }
  return clips;
}
