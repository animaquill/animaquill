import type { ProjectState } from "@animaquill/core";
import type { PropertySpec } from "@animaquill/schema";
import type { TimelineModel } from "../timeline/model.ts";
import {
  inspectBlocked,
  goesByOthers,
  inspectorOf,
  lookWith,
  type Blocked,
  type InspectedProperty,
  type TrialLook,
  type SizeOfText,
} from "./inspect.ts";
import type { PreviewedValues } from "./trial.ts";

/** What rows go by, as far as they need it. */
export interface RowSources {
  readonly timeline: {
    readonly model: TimelineModel | undefined;
    /** The frame that shows, as in the preview: `TimelineEditor.shownFrame`. */
    readonly frame: number;
    subscribe(listener: () => void): () => void;
    /** Up to once per frame while playing. */
    subscribeView(listener: () => void): () => void;
  };
  readonly trials: {
    readonly look: TrialLook | undefined;
    getSnapshot(): { readonly comparing: boolean };
    subscribe(listener: () => void): () => void;
  };
  /** What people move on the picture right now: `PropertyWriter.getOnPicture`. */
  readonly onPicture?: {
    get(): PreviewedValues;
    subscribe(listener: () => void): () => void;
  };
  readonly state: () => ProjectState | undefined;
  readonly textSizes?: {
    readonly of: SizeOfText;
    getVersion(): number;
    subscribe(listener: () => void): () => void;
  };
}

/**
 * What each row of the properties tab looks at for itself: the playhead moves with every frame
 * while playing, and a row draws again only when what it shows changes. That keeps a clip with
 * hundreds of properties as quick as one with a few, also because only rows near the screen are
 * there to look.
 */
export class PropertyRows {
  readonly #sources: RowSources;
  readonly #resting = new Resting(() => this.#sources.timeline);
  /** What everything was looked up for, and what was looked up: see `#now`. */
  #moment: Moment | undefined;
  readonly #settled = new Lookups();
  /** The same with what is moved on the picture, which changes with every move of the pointer. */
  readonly #moved = new Lookups();
  #movedFor: PreviewedValues | undefined;
  /** Whether properties have keys, which does not change with the playhead: see `keyed`. */
  #keyedMoment: Omit<Moment, "frame"> | undefined;
  readonly #keyed = new Map<string, WeakMap<readonly PropertySpec[], boolean>>();

  constructor(sources: RowSources) {
    this.#sources = sources;
  }

  /** Anything that changes what rows show: the playhead, the project, what is being tried. */
  subscribe = (listener: () => void): (() => void) => {
    const { timeline, trials, textSizes, onPicture } = this.#sources;
    const stops = [
      timeline.subscribeView(listener),
      timeline.subscribe(listener),
      trials.subscribe(listener),
      ...(onPicture ? [onPicture.subscribe(listener)] : []),
      ...(textSizes ? [textSizes.subscribe(listener)] : []),
    ];
    return () => {
      for (const stop of stops) stop();
    };
  };

  /**
   * The same for a row that is about `count` properties, one of each clip. One about many looks at
   * each of them, which is too much for every frame while playing or scrubbing: it hears of the
   * playhead once that rests.
   */
  subscribeFor = (count: number): ((listener: () => void) => () => void) =>
    count > MANY ? this.#subscribeResting : this.subscribe;

  #subscribeResting = (listener: () => void): (() => void) => {
    const { timeline, trials, textSizes, onPicture } = this.#sources;
    const stops = [
      this.#resting.subscribe(listener),
      timeline.subscribe(listener),
      trials.subscribe(listener),
      ...(onPicture ? [onPicture.subscribe(listener)] : []),
      ...(textSizes ? [textSizes.subscribe(listener)] : []),
    ];
    return () => {
      for (const stop of stops) stop();
    };
  };

  /**
   * Where everything is now. A row asks several times for each change, and each row of a clip the
   * same, so what was looked up stays until something changes.
   */
  #now(): Moment | undefined {
    const state = this.#sources.state();
    const { model, frame } = this.#sources.timeline;
    const { trials, textSizes } = this.#sources;
    const sizes = textSizes?.getVersion();
    const tried = trials.getSnapshot();
    const { look } = trials;
    const last = this.#moment;
    const same =
      last !== undefined &&
      last.state === state &&
      last.model === model &&
      last.frame === frame &&
      last.tried === tried &&
      last.look === look &&
      last.sizes === sizes;
    if (!same) {
      this.#moment = { state, model, frame, tried, look, sizes };
      this.#settled.clear();
      this.#moved.clear();
    }
    return this.#moment;
  }

  /** One property of a clip at the playhead, if the clip is still there. */
  inspect = (clip: string, spec: PropertySpec): InspectedProperty | undefined => {
    return this.#look(clip, spec)?.inspected;
  };

  /** Whether an effect of a clip hides the very color that it goes by, as a green screen does. */
  keysOut(clip: string, effect: string): boolean {
    const now = this.#now();
    const found = now?.model && now.state?.timelines[now.model.id]?.clips[clip];
    return found?.effects?.[effect]?.type === "chroma-key";
  }

  /**
   * What is moved on the picture changes a few properties of a clip and what goes by them: all
   * others stay looked up, however many there are.
   */
  #look(clip: string, spec: PropertySpec): Looked | undefined {
    const now = this.#now();
    const settled = this.#lookIn(this.#settled, now, now?.look, clip, spec);
    const values = this.#sources.onPicture?.get();
    const held = values?.get(clip);
    if (!settled || !values || !held) return settled;
    const box = now?.model?.boxes.get(clip);
    if (!box || !(held.has(spec.path) || goesByOthers(box.clip, settled.inspected.row))) {
      return settled;
    }
    if (values !== this.#movedFor) {
      this.#movedFor = values;
      this.#moved.clear();
    }
    return this.#lookIn(this.#moved, now, lookWith(now?.look, values), clip, spec);
  }

  #lookIn(
    { looked, inspectors }: Lookups,
    now: Moment | undefined,
    look: TrialLook | undefined,
    clip: string,
    spec: PropertySpec,
  ): Looked | undefined {
    const box = now?.model?.boxes.get(clip);
    if (!now?.state || !now.model || !box) return undefined;
    let own = looked.get(clip);
    if (!own) looked.set(clip, (own = new WeakMap()));
    const known = own.get(spec);
    if (known) return known;
    const { state, model, frame, tried } = now;
    let inspector = inspectors.get(clip);
    if (!inspector) {
      const sizeOfText = this.#sources.textSizes?.of;
      const view = { look, comparing: tried.comparing, sizeOfText };
      inspector = inspectorOf(state, model, box, frame, view);
      inspectors.set(clip, inspector);
    }
    const inspected = inspector(spec);
    const found = { inspected, signature: signatureOf(inspected) };
    own.set(spec, found);
    return found;
  }

  /**
   * Whether any of these properties of a clip has keys, as a group that is folded up says. The
   * same list for as long as the project stays the same, also while the playhead moves.
   */
  keyed(clip: string, specs: readonly PropertySpec[]): boolean {
    const now = this.#now();
    if (!now) return false;
    const last = this.#keyedMoment;
    const same =
      last !== undefined &&
      last.state === now.state &&
      last.model === now.model &&
      last.tried === now.tried &&
      last.look === now.look;
    if (!same) {
      this.#keyedMoment = { state: now.state, model: now.model, tried: now.tried, look: now.look };
      this.#keyed.clear();
    }
    let own = this.#keyed.get(clip);
    if (!own) this.#keyed.set(clip, (own = new WeakMap()));
    let keyed = own.get(specs);
    if (keyed === undefined) {
      keyed = specs.some(
        (spec) =>
          this.#lookIn(this.#settled, now, now.look, clip, spec)?.inspected.row.animated === true,
      );
      own.set(specs, keyed);
    }
    if (keyed) return true;
    // Automatic keys give what is moved on the picture its first ones.
    const held = this.#sources.onPicture?.get().get(clip);
    return (
      held !== undefined &&
      specs.some((spec) => held.has(spec.path) && this.inspect(clip, spec)?.row.animated === true)
    );
  }

  /** What a row shows, as text: the same as long as nothing it shows changed. */
  signatureOf(clip: string, spec: PropertySpec): string {
    return this.#look(clip, spec)?.signature ?? "";
  }

  /** Why a clip cannot change right now, if it cannot. */
  blockedOf(clip: string): Blocked | undefined {
    const now = this.#now();
    const box = now?.model?.boxes.get(clip);
    if (!now?.model || !box) return undefined;
    return inspectBlocked(now.model, box, { comparing: now.tried.comparing });
  }
}

/** With more properties than this, a row does not follow the playhead in every frame. */
const MANY = 50;
/** How long the playhead stays where it is until it rests. */
const REST_MS = 150;

/** Says when the playhead came to rest somewhere else, to all of its listeners in one go. */
class Resting {
  readonly #timeline: () => RowSources["timeline"];
  readonly #listeners = new Set<() => void>();
  #stop: (() => void) | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #frame = -1;

  constructor(timeline: () => RowSources["timeline"]) {
    this.#timeline = timeline;
  }

  subscribe(listener: () => void): () => void {
    // Each its own, also when one function subscribes twice.
    const own = () => listener();
    this.#listeners.add(own);
    if (!this.#stop) {
      this.#frame = this.#timeline().frame;
      this.#stop = this.#timeline().subscribeView(this.#moved);
    }
    return () => {
      this.#listeners.delete(own);
      if (this.#listeners.size > 0) return;
      this.#stop?.();
      this.#stop = undefined;
      clearTimeout(this.#timer);
    };
  }

  #moved = () => {
    // The view also changes by scrolling, which is nothing to a row.
    const { frame } = this.#timeline();
    if (frame === this.#frame) return;
    this.#frame = frame;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      for (const listener of this.#listeners) listener();
    }, REST_MS);
  };
}

interface Moment {
  readonly state: ProjectState | undefined;
  readonly model: TimelineModel | undefined;
  readonly frame: number;
  /** What is being tried changes with this, also where `look` stays the same object. */
  readonly tried: { readonly comparing: boolean };
  readonly look: TrialLook | undefined;
  /** The version of the sizes of texts. */
  readonly sizes?: number | undefined;
}

/** What was looked up at a moment, by clip. */
class Lookups {
  readonly looked = new Map<string, WeakMap<PropertySpec, Looked>>();
  readonly inspectors = new Map<string, ReturnType<typeof inspectorOf>>();

  clear(): void {
    this.looked.clear();
    this.inspectors.clear();
  }
}

interface Looked {
  readonly inspected: InspectedProperty;
  readonly signature: string;
}

function signatureOf({ row, blocked, away }: InspectedProperty): string {
  return JSON.stringify([
    row.value,
    row.stored === undefined,
    row.automatic,
    row.animated,
    row.keyTime,
    row.previousKey,
    row.nextKey,
    row.tried,
    row.changedElsewhere,
    blocked,
    away,
  ]);
}
