import {
  clipEnd,
  clipStart,
  deepEqual,
  effectiveProperties,
  projectFrameRate,
  type ClipPropertyEdit,
  type CommandCall,
  type ProjectState,
} from "@animaquill/core";
import { add, compare, formatTime, newId, parseTime, toSeconds } from "@animaquill/schema";
import {
  SOUND_TEMPLATES,
  choicesOf,
  soundOfTemplate,
  soundTemplateOf,
  type SoundTemplate,
  type TemplateSound,
} from "@animaquill/scene-kit";
import type { TFunction } from "i18next";
import type { Audition, AuditionPlayer } from "../audition/player.ts";
import type { DropPlace, MediaAdded, MediaPick, TimelineEditor } from "../timeline/editor.ts";
import { frameAt, frameRate, frameTime, type FrameRate } from "../timeline/frames.ts";
import type { Notifications } from "../workbench/notifications.ts";
import type { ProjectSession } from "../workbench/session.ts";

/** One of the sounds of a template, which people pick on its own: one mood, or one effect. */
export interface SoundChoice {
  /** The template and the choice. */
  readonly id: string;
  readonly template: SoundTemplate;
  readonly choice: string;
  /** How long it is, in seconds. Without it, it is as long as people want. */
  readonly seconds: number | undefined;
}

/** All of them, in the order they show. */
export const SOUND_CHOICES: readonly SoundChoice[] = SOUND_TEMPLATES.flatMap((template) =>
  choicesOf(template).map((choice) => ({
    id: `${template.id}/${choice}`,
    template,
    choice,
    seconds: template.lengths?.[choice],
  })),
);

/** What a clip with it is called: an effect by itself, and music as the music it is. */
export const clipNameOf = ({ manifest, lengths }: SoundTemplate, choice: string): string =>
  lengths ? choice : `${manifest.name} · ${choice}`;

/** How long people hear music in the list, in seconds: what its picture shows. */
const HEARD = 12;
/** How loud music is on its own, and under somebody who speaks, in dB. */
const ALONE = -4;
const UNDER_VOICE = -18;

type Ready = Extract<TemplateSound, { ok: true }>;

interface SoundTemplatesOptions {
  readonly session: ProjectSession;
  readonly timeline: TimelineEditor;
  readonly audition: Pick<Audition, "open">;
  readonly notifications: Pick<Notifications, "push">;
  readonly t: TFunction;
}

/**
 * Music and sound effects that come with the editor: hearing one, and putting one on the timeline.
 * The project gets one sound for all clips of a template, which say themselves what they play. No DOM.
 */
export class SoundTemplates {
  readonly #with: SoundTemplatesOptions;
  /** The files of each template, once they came in. */
  readonly #ready = new Map<string, Ready>();

  constructor(options: SoundTemplatesOptions) {
    this.#with = options;
  }

  /** The files come in, for hearing them without waiting. Resolves to whether they did. */
  async load(): Promise<boolean> {
    try {
      for (const template of SOUND_TEMPLATES) {
        const made = this.#ready.has(template.id) ? undefined : await soundOfTemplate(template);
        if (made?.ok) this.#ready.set(template.id, made);
      }
      return true;
    } catch (error) {
      console.warn("The files of the sounds could not be loaded", error);
      return false;
    }
  }

  failed(): void {
    this.#with.notifications.push(this.#with.t("soundTemplates.failed"));
  }

  /** Plays one as it will sound, without the project having it. Nothing before `load`. */
  open({ template, choice, seconds }: SoundChoice): AuditionPlayer | undefined {
    const state = this.#with.session.store?.getState();
    const ready = this.#ready.get(template.id);
    if (!state || !ready) return undefined;
    const { id, by } = template;
    const { manifest } = ready;
    const params = [
      ...manifest.params.map((param) => (param.id === by ? { ...param, default: choice } : param)),
      { id: "duration", name: "duration", type: "number" as const, default: seconds ?? HEARD },
    ];
    const own = `ready-${id}`;
    const heard = {
      ...state,
      sounds: { [own]: { ...manifest, params } as ProjectState["sounds"][string] },
      files: { ...filesOf(own, ready.files) },
    };
    return this.#with.audition.open({ kind: "sound", id: own }, { state: heard });
  }

  /** What the timeline shows while one is dragged over it. */
  pickOf({ id, template, choice, seconds }: SoundChoice): MediaPick {
    const name = clipNameOf(template, choice);
    return { kind: "ready-sound", id, makes: { name, duration: seconds, template: template.id } };
  }

  /**
   * Puts one on the timeline: at a place, or at the playhead. Music goes on to the end of the film,
   * quieter where somebody speaks.
   */
  async add(id: string, place?: DropPlace): Promise<MediaAdded | undefined> {
    const { session, timeline } = this.#with;
    const { store } = session;
    const found = SOUND_CHOICES.find((one) => one.id === id);
    if (!found || !store) return undefined;
    const loaded = await this.load();
    const { template, choice, seconds } = found;
    const ready = this.#ready.get(template.id);
    if (session.store !== store) return undefined;
    if (!loaded || !ready) {
      this.failed();
      return undefined;
    }
    const state = store.getState();
    const same = soundLike(state, template, ready);
    const free = !state.sounds[template.id];
    const sound = same ?? (free ? template.id : newId("sound"));
    const { manifest, files } = ready;
    const adding = { type: "sound.add", params: { id: sound, manifest, files } };
    return timeline.addReadySound(
      {
        template: template.id,
        sound,
        before: same === undefined ? [adding] : [],
        name: clipNameOf(template, choice),
        properties: {
          [`param.${template.by}`]: choice,
          ...(seconds === undefined && {
            "audio.volume": hasVoice(state, timeline.model?.id) ? UNDER_VOICE : ALONE,
          }),
        },
        duration: seconds,
      },
      place,
    );
  }
}

const filesOf = (sound: string, files: Ready["files"]) =>
  Object.fromEntries(
    Object.entries(files).map(([name, text]) => [`sounds/${sound}/${name}`, text]),
  );

/** The sound of the project that is the template as it is: nobody changed its code or its values. */
function soundLike(state: ProjectState, { id, by }: SoundTemplate, ready: Ready) {
  // A clip says itself which one it plays: what the sound plays without that makes no difference.
  const values = (params: readonly { readonly id: string; readonly default?: unknown }[] = []) =>
    params.flatMap((param) => (param.id === by ? [] : [[param.id, param.default]]));
  return Object.keys(state.sounds).find((sound) => {
    const known = state.sounds[sound];
    if (known?.template !== id || known.entry !== ready.manifest.entry) return false;
    const files = Object.entries(filesOf(sound, ready.files));
    return (
      deepEqual(values(known.params), values(ready.manifest.params)) &&
      files.every(([path, text]) => state.files[path] === text)
    );
  });
}

/** Whether a timeline has recorded sound, which music goes under. */
const hasVoice = (state: ProjectState, timeline: string | undefined): boolean =>
  Object.values((timeline && state.timelines[timeline]?.clips) || {}).some(
    ({ source }) => source.kind === "audio",
  );

/**
 * What goes with giving a clip another sound of its template, in the same step: its name, where that
 * was the one of the sound before, and its length, where it was as long as that takes. It ends at
 * the next clip at the latest.
 */
export function soundFollows(
  state: ProjectState | undefined,
  timeline: string,
  edits: readonly ClipPropertyEdit[],
): readonly CommandCall[] {
  const target = state?.timelines[timeline];
  if (!state || !target) return [];
  const rate = frameRate(projectFrameRate(state.manifest));
  return edits.flatMap((edit): readonly CommandCall[] => {
    const clip = target.clips[edit.owner.clip];
    if (!clip || clip.source.kind !== "sound" || !("value" in edit)) return [];
    const manifest = state.sounds[String(clip.source.sound)];
    const template =
      manifest?.template === undefined ? undefined : soundTemplateOf(manifest.template);
    const next = edit.value;
    if (!template || edit.path !== `param.${template.by}` || typeof next !== "string") return [];
    const before =
      effectiveProperties(clip)[edit.path] ??
      manifest?.params?.find(({ id }) => id === template.by)?.default;
    if (typeof before !== "string" || !choicesOf(template).includes(next)) return [];
    const calls: CommandCall[] = [];
    if (clip.name === clipNameOf(template, before)) {
      const changes = { name: clipNameOf(template, next) };
      calls.push({ type: "clip.update", params: { timeline, clip: clip.id, changes } });
    }
    const [was, now] = [before, next].map((choice) => template.lengths?.[choice]);
    const frames = frameAt(toSeconds(parseTime(clip.duration)), rate);
    if (was !== undefined && now !== undefined && frames === framesOf(was, rate)) {
      const start = clipStart(clip);
      const wanted = add(start, frameTime(framesOf(now, rate), rate));
      const nextUp = Object.values(target.clips).flatMap((other) =>
        other.track === clip.track && compare(clipStart(other), start) > 0
          ? [clipStart(other)]
          : [],
      );
      const end = nextUp.reduce((least, one) => (compare(one, least) < 0 ? one : least), wanted);
      if (compare(end, clipEnd(clip)) !== 0)
        calls.push({
          type: "clip.trim",
          params: { timeline, clip: clip.id, end: formatTime(end) },
        });
    }
    return calls;
  });
}

/** As the timeline makes a clip so many seconds long: whole frames, and at least one. */
const framesOf = (seconds: number, rate: FrameRate) => Math.max(frameAt(seconds, rate), 1);
