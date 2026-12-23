import {
  channelOf,
  effectiveProperties,
  entryOf,
  isCaption,
  numberAt,
  sample,
  type GrabHandle,
  type RenderLayer,
} from "@animaquill/core";
import {
  CAPTION_TRACK_PATHS,
  isPathAmong,
  type ObjectDescriptor,
  type PropertySpec,
  type PropertyValue,
} from "@animaquill/schema";
import { trackClipId } from "../mixer/track-clip.ts";
import { inspectProperty, writeEdit } from "../properties/inspect.ts";
import type { CaptionScope } from "../timeline/editor.ts";
import type { ClipBox, TimelineModel } from "../timeline/model.ts";
import type { Binder } from "./extension.ts";
import type { Bound, Live } from "./gestures.ts";
import type { OverlaySources } from "./scene-of.ts";

/** Which clip a drag changes, and at which moment. */
export interface BindPlace {
  readonly box: ClipBox;
  /** The frame of the timeline. */
  readonly frame: number;
  /** What the clock of the clip reads then, in seconds. */
  readonly clock: number;
  /** Of a text: all that it goes by, of which it can have some from its track. */
  readonly channels?: RenderLayer["channels"];
}

/** The parts of the workbench that writing goes by. */
type BindSources = Pick<OverlaySources, "properties" | "session" | "timeline" | "trials">;

/** A number of a property at a reading of the clock of its clip, or its default. */
export function numberIn(
  properties: Readonly<Record<string, PropertyValue>>,
  spec: PropertySpec,
  clock: number,
): number | undefined {
  const value = entryOf(properties, spec.path);
  const channel = value === undefined ? undefined : channelOf(value, spec.type);
  const found = channel ? sample(channel, clock) : spec.default;
  return typeof found === "number" ? found : undefined;
}

/** The properties of an object by their paths. */
export function specsOf(object: ObjectDescriptor): (path: string) => PropertySpec | undefined {
  const specs = new Map(object.properties.map((spec) => [spec.path, spec]));
  return (path) => specs.get(path);
}

/** What a handle binds, by the names it uses for them. */
export function bindsOf(handle: GrabHandle): readonly string[] {
  const { bind } = handle;
  if (typeof bind === "string") return [bind];
  return [bind.x, bind.y].filter((name): name is string => name !== undefined);
}

/**
 * The track that a change of a caption on the picture is for, where it is not for the caption
 * itself: people change all captions of a track together, unless they chose otherwise, as in the
 * properties. A caption that has a place of its own keeps going its own way.
 */
export function trackBehind(
  model: TimelineModel,
  clip: string,
  path: string,
  scope: CaptionScope,
): string | undefined {
  const box = model.boxes.get(clip);
  if (scope !== "track" || !box || !isCaption(model.state, box.clip)) return undefined;
  if (!isPathAmong(CAPTION_TRACK_PATHS, path)) return undefined;
  const group = path.startsWith("transform.") ? "transform." : path;
  const own = Object.keys(box.clip.properties ?? {}).some((one) => one.startsWith(group));
  return own ? undefined : box.clip.track;
}

/** Says how a drag on the picture writes the properties of a clip: the way the properties tab does. */
export class PropertyBinds {
  readonly #sources: BindSources;

  constructor(sources: BindSources) {
    this.#sources = sources;
  }

  /** How a drag writes the properties of one object of a clip: see `Binder`. */
  binder(place: BindPlace, object: ObjectDescriptor): Binder {
    const specs = specsOf(object);
    return (path, start) => {
      const known = specs(path);
      // What a text has without a value of its own depends on it, such as its anchor on its place.
      const spec =
        known && place.channels && entryOf(effectiveProperties(place.box.clip), path) === undefined
          ? { ...known, default: start }
          : known;
      return spec && this.#bound(place, spec, start);
    };
  }

  /**
   * What a handle of a kind that says what a drag does binds, ready to be written, by the names the
   * handle uses: each from the value the picture shows right now. Nothing when any of it cannot be.
   */
  binds(
    place: BindPlace,
    handle: GrabHandle,
    specOf: (name: string) => PropertySpec | undefined,
    properties: Readonly<Record<string, PropertyValue>>,
  ): ReadonlyMap<string, Bound> | undefined {
    const binds = new Map<string, Bound>();
    for (const name of bindsOf(handle)) {
      const spec = specOf(name);
      const own = place.channels?.[name];
      const start = own
        ? numberAt(own, place.clock, 0)
        : spec && numberIn(properties, spec, place.clock);
      const bound = spec && start !== undefined && this.#bound(place, spec, start);
      if (!bound) return undefined;
      binds.set(name, bound);
    }
    return binds;
  }

  /**
   * How a property of a clip gets written from here, the way the properties tab writes it. Nothing
   * when the clip cannot change now.
   */
  #bound({ box, frame }: BindPlace, spec: PropertySpec, start: number): Bound | undefined {
    const now = (): Live | undefined => {
      const { trials, session, timeline } = this.#sources;
      const state = session.store?.getState();
      const { model } = timeline;
      const current = model?.boxes.get(box.id);
      if (!state || !model || !current) return undefined;
      const view = { look: trials.look, comparing: trials.getSnapshot().comparing };
      const inspected = inspectProperty(state, model, current, spec, frame, view);
      const { row, blocked, time } = inspected;
      if (blocked) return undefined;
      const { captionScope } = timeline.getSnapshot();
      const track = trackBehind(model, box.id, spec.path, captionScope);
      if (track !== undefined) {
        // What is for all of them has no keys: it holds what the picture shows.
        const owner = { clip: trackClipId(track) };
        const write = (value: number) => ({ owner, path: spec.path, op: "set", value }) as const;
        return { stored: start, write };
      }
      return {
        stored: row.stored,
        write: (value) => writeEdit(box.id, row, time, value),
        recorded: (edits) => this.#sources.properties.recorded(edits),
      };
    };
    return now() && { path: spec.path, spec, start, now };
  }
}
