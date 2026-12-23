import { OUTPUT_FITS, type OutputFit } from "@animaquill/core";
import type { SettingsStore } from "@animaquill/host";
import {
  encodable,
  firstChoice,
  formatOfChoice,
  isQualityChoice,
  isRate,
  type ExportChoice,
  type Format,
  type PlaceId,
  type QualityChoice,
} from "./choice.ts";
import type { CaptionsChoice } from "./request.ts";

/** What this browser remembers of exports: what was chosen for each project, and people's presets. */

const KEY = "export.choices";
/** The quality of before the choices of each project were kept. */
const OLD_KEY = "export.video";
/** Projects whose choices are kept, those used last. */
const MOST_PROJECTS = 60;
const MOST_PRESETS = 24;

/** What is kept of a choice. Which part, the name and the cover belong to one export. */
export interface KeptChoice extends ExportChoice {
  readonly place?: PlaceId;
  readonly captions?: CaptionsChoice;
}

/** An output people gave a name. It is of whatever project is open, so it has no version. */
export interface OwnPreset {
  readonly id: string;
  readonly name: string;
  readonly width: number;
  readonly height: number;
  /** Nothing for the rate of the project. */
  readonly fps?: string;
  readonly fit: OutputFit;
  readonly quality: QualityChoice;
  readonly loudness: boolean;
}

interface Stored {
  readonly version: 1;
  /** The last ones first. */
  readonly projects: readonly { readonly project: string; readonly choice: KeptChoice }[];
  readonly presets: readonly OwnPreset[];
}

const PLACES: readonly PlaceId[] = ["project", "folder", "ask", "download"];
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;
const isFit = (value: unknown): value is OutputFit =>
  (OUTPUT_FITS as readonly unknown[]).includes(value);

/** What was kept, as far as it can be read: it comes from the disk and may be of another version. */
function choiceFrom(value: unknown): KeptChoice | undefined {
  if (!isRecord(value)) return undefined;
  const { format, width, height, fps, fit, quality, loudness, place, captions } = value;
  if (typeof format !== "string" || !isRate(fps) || !isFit(fit) || !isQualityChoice(quality)) {
    return undefined;
  }
  const size = encodable(width, height);
  if (!size) return undefined;
  return {
    format,
    ...size,
    fps,
    fit,
    quality,
    loudness: loudness !== false,
    ...(PLACES.includes(place as PlaceId) && { place: place as PlaceId }),
    ...(isRecord(captions) && {
      captions: { inPicture: captions["inPicture"] !== false, file: captions["file"] === true },
    }),
  };
}

function presetFrom(value: unknown): OwnPreset | undefined {
  if (!isRecord(value)) return undefined;
  const { id, name, width, height, fps, fit, quality, loudness } = value;
  const size = encodable(width, height);
  if (typeof id !== "string" || typeof name !== "string" || !size) return undefined;
  if (!isFit(fit) || !isQualityChoice(quality)) return undefined;
  return {
    id,
    name: name.slice(0, 40),
    ...size,
    ...(isRate(fps) && { fps }),
    fit,
    quality,
    loudness: loudness !== false,
  };
}

export class ExportSettings {
  readonly #settings: SettingsStore;

  constructor(settings: SettingsStore) {
    this.#settings = settings;
  }

  async #load(): Promise<Stored> {
    const saved = await this.#settings.load(KEY).catch(() => undefined);
    const { projects, presets } = isRecord(saved) ? saved : {};
    return {
      version: 1,
      projects: (Array.isArray(projects) ? projects : []).flatMap((each: unknown) => {
        const choice = isRecord(each) ? choiceFrom(each["choice"]) : undefined;
        const project = isRecord(each) ? each["project"] : undefined;
        return choice && typeof project === "string" ? [{ project, choice }] : [];
      }),
      presets: (Array.isArray(presets) ? presets : []).flatMap(
        (each: unknown) => presetFrom(each) ?? [],
      ),
    };
  }

  async #save(stored: Stored): Promise<void> {
    await this.#settings.save(KEY, stored).catch(() => {});
  }

  /**
   * What the dialog starts with for a project: what was chosen for it last, as long as its versions
   * are still those; otherwise the project as it is, with the quality, the sound and the place of the
   * last export of any project.
   */
  async choiceFor(project: string, formats: readonly Format[]): Promise<KeptChoice | undefined> {
    const first = firstChoice(formats);
    if (!first) return undefined;
    const { projects } = await this.#load();
    const own = projects.find((each) => each.project === project)?.choice;
    if (own && formatOfChoice(formats, own)?.id === own.format) return own;
    const last = projects[0]?.choice;
    if (last) {
      const { loudness, quality, place } = last;
      return {
        ...first,
        loudness,
        // Megabits are for one size: another project may have another.
        quality: typeof quality === "string" ? quality : first.quality,
        ...(place && { place }),
      };
    }
    const old = await this.#settings.load(OLD_KEY).catch(() => undefined);
    const quality = isRecord(old) ? old["quality"] : undefined;
    return { ...first, ...(isQualityChoice(quality) && { quality }) };
  }

  async keep(project: string, choice: KeptChoice): Promise<void> {
    const stored = await this.#load();
    const others = stored.projects.filter((each) => each.project !== project);
    await this.#save({
      ...stored,
      projects: [{ project, choice }, ...others].slice(0, MOST_PROJECTS),
    });
  }

  async presets(): Promise<readonly OwnPreset[]> {
    return (await this.#load()).presets;
  }

  /** One of the same name goes: people meant to change it. */
  async addPreset(preset: Omit<OwnPreset, "id">): Promise<readonly OwnPreset[]> {
    const stored = await this.#load();
    const others = stored.presets.filter(({ name }) => name !== preset.name);
    const presets = [...others, { ...preset, id: crypto.randomUUID() }].slice(-MOST_PRESETS);
    await this.#save({ ...stored, presets });
    return presets;
  }

  async removePreset(id: string): Promise<readonly OwnPreset[]> {
    const stored = await this.#load();
    const presets = stored.presets.filter((each) => each.id !== id);
    await this.#save({ ...stored, presets });
    return presets;
  }
}
