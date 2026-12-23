import { SOUND_TEMPLATES } from "./templates/sounds.ts";
import { withValues, type TemplateIssue, type TemplateParam } from "./templates.ts";

export { SOUND_TEMPLATES };

/** A sound made by code that is ready to be used: `sounds/<id>/`, which is copied into the project. */
export interface SoundTemplate {
  readonly id: string;
  /** In Chinese, for people. */
  readonly name: string;
  /** What it is among the others: "music", "effects". */
  readonly group: string;
  /** What it sounds like, and what each choice is, in English, for AI. */
  readonly about: string;
  /** The parameter that says which of its sounds plays: each of its choices is one for people. */
  readonly by: string;
  /** How long each choice takes, in seconds. Without it, it is as long as its clip. */
  readonly lengths?: Readonly<Record<string, number>>;
  /** The names of its files, without `sound.json`. */
  readonly files: readonly string[];
  /** Its `sound.json`. */
  readonly manifest: {
    readonly name: string;
    readonly entry: string;
    readonly runtime: number;
    readonly params: readonly TemplateParam[];
  };
}

export const soundTemplateOf = (id: string): SoundTemplate | undefined =>
  SOUND_TEMPLATES.find((template) => template.id === id);

/** What the sounds of a template are called, as its parameter takes them. */
export const choicesOf = ({ by, manifest }: SoundTemplate): readonly string[] =>
  manifest.params.find(({ id }) => id === by)?.options ?? [];

export type TemplateSound =
  | {
      readonly ok: true;
      /** What `sound.add` takes. */
      readonly manifest: SoundTemplate["manifest"] & { readonly template: string };
      readonly files: Readonly<Record<string, string>>;
    }
  | { readonly ok: false; readonly issues: readonly TemplateIssue[] };

/** The sound that a template makes with these values, which become the defaults of its parameters. */
export async function soundOfTemplate(
  { id, manifest }: SoundTemplate,
  values: Readonly<Record<string, unknown>> = {},
): Promise<TemplateSound> {
  const { params, issues } = withValues(manifest.params, values);
  if (issues.length > 0) return { ok: false, issues };
  const { SOUND_FILES } = await import("./templates/sound-files.ts");
  return {
    ok: true,
    manifest: { ...manifest, params, template: id },
    files: SOUND_FILES[id] ?? {},
  };
}
