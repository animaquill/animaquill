/**
 * Changes the speed of sounds for the preview, away from the page: where the grains of each sound
 * go is worked out here and kept for as long as this runs, see `Stretcher`.
 */
import type { MixPort } from "@animaquill/audio";
import { memoryCache, serveStretch } from "@animaquill/audio/time";

serveStretch(self as unknown as MixPort, memoryCache());
