import { usesOf, withId, type ProjectProblem, type ProjectState } from "@animaquill/core";
import { pictureFormatIn, readSvg, type SvgFacts } from "@animaquill/media/pictures";

/** What of a drawing people should know: which fonts its text asks for, and what it leaves out. */
export type DrawingFacts = Pick<SvgFacts, "fonts" | "moves" | "outside">;

export interface DrawingNotesParts {
  state(): ProjectState | undefined;
  /** The file of an asset of the open project, by its content. */
  file(hash: string): Promise<Blob | undefined>;
  /** Whether this computer has a font. A drawing is drawn as an image, which has no others. */
  hasFont(name: string): boolean;
  report(problems: readonly ProjectProblem[]): void;
  /** For tests, which have no parser. */
  read?(bytes: Uint8Array): DrawingFacts | undefined;
}

/** Of a picture that is no drawing: there is nothing to say about it. */
const NOTHING: DrawingFacts = { fonts: [], moves: false, outside: false };

/**
 * What the drawings (SVG) that a project shows say wrong things about: text in a font that is not
 * here, which another font takes the place of, and movement and other files, which an image does not
 * have. The file says so, and that it is a drawing at all, not the project or its name, so each
 * content is read once.
 */
export class DrawingNotes {
  readonly #parts: DrawingNotesParts;
  /** By hash. */
  readonly #facts = new Map<string, DrawingFacts>();
  readonly #reading = new Set<string>();

  constructor(parts: DrawingNotesParts) {
    this.#parts = parts;
  }

  /** The project changed, or a file came back. */
  update(): void {
    const state = this.#parts.state();
    const problems: ProjectProblem[] = [];
    for (const [id, asset] of Object.entries(state?.assets ?? {})) {
      const { hash } = asset;
      if (!state || asset.kind !== "image" || hash === undefined) continue;
      const [use] = usesOf(state, { kind: "asset", id });
      if (!use?.clip) continue;
      const facts = this.#facts.get(hash);
      if (!facts) {
        void this.#read(hash);
        continue;
      }
      const subject = { kind: "clip" as const, id: use.clip, timeline: use.timeline };
      const about = { source: "runtime" as const, severity: "warning" as const, subject };
      const missing = facts.fonts.filter(
        (names) => !names.some((name) => this.#parts.hasFont(name)),
      );
      for (const [font] of missing) {
        const params = { asset: id, font: font as string };
        problems.push(withId({ ...about, code: "drawing-font", params }));
      }
      if (facts.outside)
        problems.push(withId({ ...about, code: "drawing-outside", params: { asset: id } }));
      if (facts.moves)
        problems.push(withId({ ...about, code: "drawing-moves", params: { asset: id } }));
    }
    this.#parts.report(problems);
  }

  async #read(hash: string): Promise<void> {
    if (this.#reading.has(hash)) return;
    this.#reading.add(hash);
    try {
      const file = await this.#parts.file(hash);
      // The next change of the project looks again: it may be here by then.
      if (!file) return;
      if ((await pictureFormatIn(file)) !== "svg") {
        this.#facts.set(hash, NOTHING);
        return;
      }
      const read = this.#parts.read ?? readSvg;
      const facts = read(new Uint8Array(await file.arrayBuffer()));
      this.#facts.set(hash, facts ?? NOTHING);
      this.update();
    } catch (error) {
      // The preview says that the file cannot be read.
      console.warn("A drawing could not be looked at", error);
    } finally {
      this.#reading.delete(hash);
    }
  }
}

const SAMPLE = "mmmmmmmmmmlliWQ@永和九年";

/**
 * Whether this computer has a font. Browsers do not say so, but text in a font that is not there is
 * as wide as in the one named after it, whichever that is.
 */
export function hasFontHere(name: string): boolean {
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return true;
  const widthIn = (fonts: string) => {
    context.font = `72px ${fonts}`;
    return context.measureText(SAMPLE).width;
  };
  const quoted = JSON.stringify(name);
  return ["monospace", "serif"].some((other) => widthIn(`${quoted}, ${other}`) !== widthIn(other));
}
