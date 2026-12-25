import type { HandleProblemCode } from "../handles.ts";
import type { RegistrationProblemCode } from "../registration.ts";

/**
 * What a scene can say is wrong, by code: what its loader could not follow (`scene-loader`), and
 * what cannot work in a scene (`scene-api`). The runtime can only report what is in here, and each
 * of them has words for people and for AI that also say what works instead; a test looks for both.
 */

export const SCENE_LOADER_CODES = [
  "above-root",
  "bad-import-map",
  "bad-path",
  "bare-import",
  "base-tag",
  "css-import-cycle",
  "external-url",
  "font-missing",
  "frameset",
  "import-map-scopes",
  "library-missing",
  "missing-entry",
  "missing-file",
  "unclosed-script",
  "worker-import-cycle",
] as const;

export type SceneLoaderCode = (typeof SCENE_LOADER_CODES)[number];

/** Each code of what code registers and of its handles has to be in the list below. */
const REGISTERED: Readonly<Record<RegistrationProblemCode | HandleProblemCode, true>> = {
  "handle-bind": true,
  "handle-bounds": true,
  "handle-id": true,
  "handle-kind": true,
  "handle-object": true,
  "handle-point": true,
  "handles-too-many": true,
  "object-alias": true,
  "object-components": true,
  "object-default": true,
  "object-id": true,
  "object-parent": true,
  "object-presence": true,
  "object-property": true,
  "object-property-twice": true,
  "object-range": true,
  "object-spans": true,
  "object-too-many": true,
  "object-twice": true,
};

const OTHERS = [
  "canvas-background",
  "canvas-hidden",
  "canvas-layer",
  "canvas-style",
  "capture-failed",
  "capture-timeout",
  "content-timeout",
  "element-inline",
  "focus",
  "frame-scripts",
  "handles-flood",
  "missing-asset",
  "missing-param",
  "object-churn",
  "object-late",
  "object-unstable",
  "page-style",
  "param-read-once",
  "slow-work",
  "too-many-problems",
  "top-layer",
  "worker-timing",
  "worklet",
] as const;

export type SceneApiCode = (typeof OTHERS)[number] | keyof typeof REGISTERED;

export const SCENE_API_CODES: readonly SceneApiCode[] = [
  ...OTHERS,
  ...(Object.keys(REGISTERED) as (keyof typeof REGISTERED)[]),
];
