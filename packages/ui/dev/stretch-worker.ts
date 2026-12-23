/** Changes the speed of sounds for `stretch-lab.ts`. */
import type { MixPort } from "@animaquill/audio";
import { serveStretch } from "@animaquill/audio/time";

serveStretch(self as unknown as MixPort);
