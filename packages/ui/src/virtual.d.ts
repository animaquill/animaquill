/** Where the files of the built-in libraries and fonts are, see `sceneKit` of the scene kit. */
declare module "virtual:animaquill-scene-kit" {
  /** The address of the folder they are in, which changes with what is in them. */
  export const base: string;
  /** The names of the files, by the id of the library or font. */
  export const files: Readonly<Record<string, readonly string[]>>;
}
