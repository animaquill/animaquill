import type { ClipState } from "@animaquill/core";

/** Whether a track of captions can say this for all of them. */
export const isTrackLook = (path: string): boolean => /^(?:text|transform)\.|^opacity$/u.test(path);

/** Whether a caption says something about its look itself. */
export const hasOwnLook = ({ enter, exit, properties = {} }: ClipState): boolean =>
  (enter ?? exit) !== undefined || Object.keys(properties).some(isTrackLook);
