import { TEMPLATE_PICTURES } from "./templates/pictures.ts";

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
