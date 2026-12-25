import {
  USER,
  entryOf,
  folderBatch,
  type Origin,
  type ProjectState,
  type ProjectStore,
} from "@animaquill/core";
import type { About, Describe } from "../chat/change-value.ts";
import { Emitter } from "./emitter.ts";
import type { RestoredUndo } from "./undo-keeper.ts";

/** Who an operation comes from, as this window sees it. */
export type OperationSource = "you" | "ai" | "folder" | "other";

/** What of texts something changed, where it changed nothing else. */
export type TextPart = "words" | "enter" | "exit" | "motion";

/** One thing that changed the project, as the list of what happened shows it. */
export interface Operation {
  /** Unique in this window, for keys. */
  readonly id: number;
  readonly source: OperationSource;
  /** Where it came from: an AI task or a batch of files, which undo takes back as a whole. */
  readonly origin: Origin | undefined;
  /** The commands it ran, in order. Empty for what another window did. */
  readonly commands: readonly string[];
  /** The properties it changed, by path, as the project keeps them. */
  readonly properties: readonly string[];
  /**
   * The clip that has all the properties people changed, which its scene and its effects name, or
   * the text whose words they changed.
   */
  readonly about?: About;
  /** Only texts changed, and only this of them: it says more than the command does. */
  readonly text?: TextPart;
  /** How many changes an AI task made, or how many files a batch from the folder brought. */
  readonly count: number;
  /** When it happened, or last happened for an AI task, in milliseconds since 1970. */
  readonly time: number;
  /** It was taken back, and can be done again. */
  readonly undone: boolean;
  /**
   * For what people did here: the step of the store that stands for it, see
   * `ProjectStore.lastStep`. Undo and redo give it a new one.
   */
  readonly step: number;
  /** What people asked AI for, for a task from before the page was loaded. */
  readonly label?: string;
  /** The AI tool on this computer that wrote a batch from before the page was loaded. */
  readonly tool?: string;
  /** When a batch from before the page was loaded began, where it took a while. */
  readonly from?: number;
}

/** Undo logs that came back from before the page was loaded, see `UndoKeeper`. */
export interface RestoredSource {
  subscribe(listener: () => void): () => void;
  getSnapshot(): { readonly restored: readonly RestoredUndo[] };
}

/** How many operations the list keeps. */
export const OPERATIONS_SHOWN = 30;

/** Where the store comes from: the project session, or anything with the same shape in a test. */
export interface StoreSource {
  subscribe(listener: () => void): () => void;
  getSnapshot(): { readonly store?: ProjectStore | undefined };
}

/** The file a change of a path is written to, near enough to count the files of a batch. */
function fileOf(path: readonly string[]): string {
  const [top = "", id = ""] = path;
  return ["files", "timelines", "scenes", "sounds", "transitions", "effects"].includes(top)
    ? `${top}/${id}`
    : top;
}

/** The properties that some changes are about, by the path that follows `properties`. */
function propertiesOf(paths: readonly (readonly string[])[]): readonly string[] {
  const found = new Set<string>();
  for (const path of paths) {
    const at = path.indexOf("properties");
    const property = at >= 0 ? path[at + 1] : undefined;
    if (property !== undefined) found.add(property);
  }
  return [...found];
}

/** The clip some changes of a field are about, where it is one, as it is described now. */
function clipChanged(
  state: ProjectState,
  paths: readonly (readonly string[])[],
  changed: "properties" | "source",
  describe: Describe | undefined,
): About | undefined {
  const clips = new Map<string, readonly [timeline: string, id: string]>();
  for (const [top, timeline = "", list, id = "", field] of paths) {
    if (top !== "timelines" || field !== changed) continue;
    // What changed on a track as well is not all of one clip.
    clips.set(`${list}/${timeline}/${id}`, [timeline, list === "clips" ? id : ""]);
  }
  const [only] = clips.values();
  if (!only || clips.size !== 1 || only[1] === "") return undefined;
  const [timeline, id] = only;
  const clip = entryOf(entryOf(state.timelines, timeline)?.clips, id);
  const described = clip && describe?.(clip);
  return {
    change: { kind: "clip", id, timeline },
    state,
    ...(described && { describe: () => described }),
  };
}

/** What of texts and tracks of captions some changes are about, where they are about nothing else. */
function textPartOf(
  state: ProjectState,
  paths: readonly (readonly string[])[],
): TextPart | undefined {
  const parts = new Set<TextPart>();
  let hasLook = false;
  for (const [top, timeline = "", list, id = "", field, property = ""] of paths) {
    // The font of a text comes along with the first change of it, and is not what people did.
    if (top === "assets") continue;
    const target = top === "timelines" ? state.timelines[timeline] : undefined;
    const isText =
      (list === "clips" && target?.clips[id]?.source.kind === "text") ||
      (list === "tracks" && target?.tracks[id]?.kind === "caption");
    if (!isText) return undefined;
    if (field === "source") parts.add("words");
    else if (field === "enter" || field === "exit") parts.add(field);
    else if (field === "properties" && /^text\.(?:enter|exit)$/u.test(property))
      parts.add(property === "text.enter" ? "enter" : "exit");
    // Its colors go along with words that stand out.
    else if (field === "properties" && property.startsWith("text.")) hasLook = true;
    else return undefined;
  }
  const [only] = parts;
  if (parts.size === 1) return hasLook && only !== "words" ? undefined : only;
  return parts.size > 1 && !parts.has("words") && !hasLook ? "motion" : undefined;
}

const sourceOf = (origin: Origin): OperationSource =>
  origin === USER ? "you" : origin.startsWith(folderBatch("")) ? "folder" : "ai";

/**
 * What changed the open project lately, newest first, for the status bar: what people did here,
 * one at a time; each AI task and each batch of files from the folder as one; and what other
 * windows did. It follows undo and redo, which take back what people did here one step at a time,
 * so that the list says what can still be taken back and done again. It goes by what the store
 * tells its listeners, and starts afresh with every project. Nothing of it is saved itself: AI
 * tasks and batches whose undo logs were kept come back with them, see `UndoKeeper`.
 */
export class OperationLog {
  readonly #emitter = new Emitter();
  #store: ProjectStore | undefined;
  #unsubscribe: (() => void) | undefined;
  #revision = 0;
  #next = 1;
  /** Oldest first. */
  #operations: Operation[] = [];
  #snapshot: readonly Operation[] = [];
  #pending = false;
  readonly #restored: RestoredSource | undefined;
  readonly #describe: Describe | undefined;

  constructor(source: StoreSource, restored?: RestoredSource, describe?: Describe) {
    this.#restored = restored;
    this.#describe = describe;
    const follow = () => this.#attach(source.getSnapshot().store);
    source.subscribe(follow);
    restored?.subscribe(() => this.#takeRestored());
    follow();
  }

  /**
   * AI tasks and batches whose undo logs came back after a reload, or from another window: in the
   * list where they happened, each as one, as long as the store can still take them back.
   */
  #takeRestored(): void {
    const store = this.#store;
    if (!store || !this.#restored) return;
    let added = false;
    for (const { origin, about } of this.#restored.getSnapshot().restored) {
      if (this.#operations.some((known) => known.origin === origin)) continue;
      this.#operations.push({
        id: this.#next++,
        source: about.kind === "folder" ? "folder" : "ai",
        origin,
        commands: [],
        properties: [],
        count: about.count,
        time: about.to,
        undone: !store.canUndoOrigin(origin) && store.canRedoOrigin(origin),
        step: 0,
        ...(about.label !== undefined && { label: about.label }),
        ...(about.tool !== undefined && { tool: about.tool }),
        ...(about.from !== about.to && { from: about.from }),
      });
      added = true;
    }
    if (!added) return;
    this.#operations.sort((a, b) => a.time - b.time);
    this.#show();
  }

  subscribe = this.#emitter.subscribe;

  /** Newest first, at most `OPERATIONS_SHOWN`. */
  getSnapshot = (): readonly Operation[] => this.#snapshot;

  #attach(store: ProjectStore | undefined): void {
    if (store === this.#store) return;
    this.#unsubscribe?.();
    this.#store = store;
    this.#operations = [];
    this.#revision = store?.revision ?? 0;
    this.#unsubscribe = store?.subscribe(() => this.#heard(store));
    this.#takeRestored();
    this.#show();
  }

  #heard(store: ProjectStore): void {
    if (store.revision === this.#revision) return;
    this.#revision = store.revision;
    const { change } = store;
    if (!change) {
      this.#add({ source: "other", origin: undefined, commands: [], properties: [], count: 1 });
      return;
    }
    const { origin, takesBack, step, back } = change;
    const source = sourceOf(origin);
    if (takesBack) {
      const undone = takesBack === "undo";
      const operation =
        source === "you"
          ? this.#operations.find((known) => known.source === "you" && known.step === back)
          : this.#operations.findLast((known) => known.origin === origin);
      if (operation) this.#replace(operation, { ...operation, undone, step });
      // Of a task, `#show` says it, once the store has it down: some of it can have stayed.
      this.#show();
      return;
    }
    // A new step of a person leaves nothing to do again, as the store forgets it too.
    if (source === "you") {
      this.#operations = this.#operations.filter(
        (known) => known.source !== "you" || !known.undone,
      );
    }
    // The history has the commands only once the change is written, after the listeners.
    const revision = store.revision;
    this.#later(() => {
      const entry = store.history.findLast((known) => known.revision === revision);
      const commands = entry?.commands ?? [];
      const paths = entry?.patches.map(({ path }) => path) ?? [];
      const properties = propertiesOf(paths);
      if (source === "you") {
        const state = store.getState();
        const text = textPartOf(state, paths);
        const about = clipChanged(
          state,
          paths,
          text === "words" ? "source" : "properties",
          this.#describe,
        );
        const words = { ...(text && { text }), ...(about && { about }) };
        this.#add({ source, origin, commands, properties, count: 1, step, ...words });
        return;
      }
      const known = this.#operations.findLast((operation) => operation.origin === origin);
      const files = new Set(paths.map(fileOf)).size;
      const count = source === "folder" ? files : commands.length;
      if (known) {
        this.#operations = this.#operations.filter((operation) => operation !== known);
        const merged = new Set([...known.properties, ...properties]);
        this.#add({
          source,
          origin,
          commands: [...known.commands, ...commands],
          properties: [...merged],
          count: known.count + count,
        });
      } else {
        this.#add({ source, origin, commands, properties, count });
      }
    });
  }

  /** After the store has finished writing down the change it tells about. */
  #later(run: () => void): void {
    const store = this.#store;
    queueMicrotask(() => {
      if (this.#store === store) run();
    });
  }

  #add(fields: Omit<Operation, "id" | "time" | "undone" | "step"> & { step?: number }): void {
    this.#operations.push({
      step: 0,
      ...fields,
      id: this.#next++,
      time: Date.now(),
      undone: false,
    });
    // What was done and taken back is kept a while longer than the list shows, for redo.
    if (this.#operations.length > OPERATIONS_SHOWN * 2) {
      this.#operations = this.#operations.slice(-OPERATIONS_SHOWN * 2);
    }
    this.#show();
  }

  #replace(old: Operation, next: Operation): void {
    this.#operations = this.#operations.map((operation) => (operation === old ? next : operation));
  }

  #show(): void {
    if (this.#pending) return;
    this.#pending = true;
    // One change can be heard several times over; the list changes once.
    queueMicrotask(() => {
      this.#pending = false;
      const store = this.#store;
      this.#operations = this.#operations.map((known) => {
        const { origin } = known;
        if (known.source === "you" || origin === undefined || !store) return known;
        const undone = !store.canUndoOrigin(origin) && store.canRedoOrigin(origin);
        return undone === known.undone ? known : { ...known, undone };
      });
      this.#snapshot = this.#operations.toReversed().slice(0, OPERATIONS_SHOWN);
      this.#emitter.emit();
    });
  }

  /**
   * Whether what people did here can be taken back from the list: it has not been undone, the
   * store still has it, and nothing between it and now is gone.
   */
  canUndoTo(operation: Operation): boolean {
    const store = this.#store;
    if (!store || operation.source !== "you" || operation.undone) return false;
    return store.canUndo && operation.step <= store.lastStep;
  }

  /** What people did here in a step of the store, see `Operation.step`. */
  ofStep(step: number): Operation | undefined {
    return this.#operations.find((known) => known.source === "you" && known.step === step);
  }

  /** The step of people here that redo would do again: the one taken back last. */
  get redoable(): Operation | undefined {
    if (this.#store?.canRedo !== true) return undefined;
    const taken = this.#operations.filter(({ source, undone }) => source === "you" && undone);
    return taken.reduce<Operation | undefined>(
      (last, operation) => (last && last.step > operation.step ? last : operation),
      undefined,
    );
  }

  /** Whether an AI task or a batch of files can be taken back, or done again, as a whole. */
  canUndoOrigin(operation: Operation): boolean {
    const { origin } = operation;
    return origin !== undefined && this.#store?.canUndoOrigin(origin) === true;
  }

  canRedoOrigin(operation: Operation): boolean {
    const { origin } = operation;
    return origin !== undefined && this.#store?.canRedoOrigin(origin) === true;
  }

  /** The newest operation, which the status bar names. */
  get last(): Operation | undefined {
    return this.#snapshot[0];
  }

  destroy(): void {
    this.#unsubscribe?.();
  }
}
