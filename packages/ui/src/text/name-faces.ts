import { Emitter } from "../workbench/emitter.ts";

/**
 * The fonts people brought in, for writing their names in lists: each comes from its own file, by a
 * name nothing else has, so the page never takes one of the computer.
 */
class NameFaces {
  readonly #emitter = new Emitter();
  /** By the file: what it is called on the page once it is there. */
  readonly #names = new Map<string, string | undefined>();

  subscribe = this.#emitter.subscribe;

  /** The family to write the name of a font in, once it is there. */
  nameOf(hash: string | undefined): string | undefined {
    return hash === undefined ? undefined : this.#names.get(hash);
  }

  /** Gets the file of a font, once. */
  ask(hash: string | undefined, fileOf: (hash: string) => Promise<Blob | undefined>): void {
    if (hash === undefined || this.#names.has(hash)) return;
    const name = `aq-name-${this.#names.size}`;
    this.#names.set(hash, undefined);
    void fileOf(hash)
      .then(async (blob) => {
        if (!blob) {
          this.#names.delete(hash);
          return;
        }
        const face = new FontFace(name, await blob.arrayBuffer(), { weight: "1 1000" });
        document.fonts.add(await face.load());
        this.#names.set(hash, name);
        this.#emitter.emit();
      })
      .catch(() => {
        // It cannot be read, and its name shows in the font of the editor.
      });
  }
}

export const nameFaces = new NameFaces();
