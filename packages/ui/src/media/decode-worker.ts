/**
 * Decodes the sounds that play, away from the page: see `Decoder`. A worker of its own: the one that
 * changes speeds works on its tables for long stretches, and what plays would wait for that.
 */
import type { MixPort } from "@animaquill/audio";
import { serveDecoder } from "@animaquill/audio/decode";

serveDecoder(self as unknown as MixPort);
