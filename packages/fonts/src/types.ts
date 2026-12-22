/** A font that comes with the editor. Only what there is: its file is in `files/`. */
export interface CatalogFont {
  /** With its version, such as `smiley-sans@1`: of one id, the file never changes. */
  readonly id: string;
  /** What projects and scenes write, once a name of it is known, see `builtInFont`. */
  readonly family: string;
  /** What people see in lists. */
  readonly label: string;
  /** Other names it goes by, such as in English. */
  readonly aliases: readonly string[];
  /** The weights it can have: from and to, the same one twice for a font with only one. */
  readonly weight: readonly [number, number];
  /** Its file in `files/`. */
  readonly file: string;
  /** Of the file, as assets have it. */
  readonly hash: string;
  readonly size: number;
  /** As SPDX writes it. */
  readonly license: string;
  /** For emoji: used by itself where a text has some, and not in lists. */
  readonly emoji?: true;
}
