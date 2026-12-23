import { TEMPLATE_PICTURES } from "./templates/pictures.ts";
import { SOUND_PEAKS } from "./templates/sound-peaks.ts";

export { TEMPLATE_PICTURES };

/** Where the picture of a template is, and the short video of it moving, without a sound. */
export interface TemplatePicture {
  readonly cover: string;
  readonly motion: string;
}

/** For projects that are wide, and for upright ones: a template lays itself out for each. */
export interface TemplatePictures {
  readonly wide: TemplatePicture;
  readonly tall: TemplatePicture;
}

/**
 * How loud each sound of the templates is along its length, 0 to 255, by the template and the choice.
 */
export const soundPeaks = (template: string, choice: string): Uint8Array | undefined => {
  const peaks = SOUND_PEAKS[template]?.[choice];
  return peaks === undefined ? undefined : Uint8Array.from(atob(peaks), (one) => one.charCodeAt(0));
};
