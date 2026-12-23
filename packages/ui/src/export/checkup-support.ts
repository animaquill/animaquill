import { SoundMeter } from "@animaquill/audio";
import { GLIMPSE_SIZE, ProjectStore, orderedTracks } from "@animaquill/core";
import { StillFailed } from "@animaquill/render";
import { createProject } from "@animaquill/schema";
import { Checkup, type CheckupOptions } from "./checkup.ts";

/** A project to look over, and a checkup without a browser, for the tests of both. */

const FORMAT = { id: "small", name: "小屏", width: 640, height: 360, fps: "30" };
export const CELLS = GLIMPSE_SIZE.width * GLIMPSE_SIZE.height;

export function project(sound = true): ProjectStore {
  const store = ProjectStore.create(createProject({ name: "片子", format: FORMAT }));
  const tracks = orderedTracks(store.getState().timelines["main"] as never);
  const trackOf = (kind: string) => tracks.find((each) => each.kind === kind)?.id;
  const run = (type: string, params: object) => {
    const done = store.execute({ type, params } as never);
    if (!done.ok) throw new Error(done.error.code);
  };
  const clip = { id: "c", start: "0", duration: "20", source: { kind: "color", color: "#ff0000" } };
  run("clip.add", { timeline: "main", track: trackOf("video"), ...clip });
  if (sound) {
    const asset = { kind: "audio", path: "assets/tone.wav", storage: "local", hash: "sha256-tone" };
    run("asset.add", { id: "tone", asset });
    const source = { kind: "audio", media: { asset: "tone" } };
    const tone = { id: "tone-clip", start: "0", duration: "20", source };
    run("clip.add", { timeline: "main", track: trackOf("audio"), ...tone });
  }
  return store;
}

/** A second of a tone at a level, as a mixer gives it. */
const toneMixer: CheckupOptions["mixer"] = () => ({
  mix: async (from: number, frames: number) => {
    const samples = Float32Array.from({ length: frames }, (_, index) =>
      from >= 10 ? 0 : 0.1 * Math.sin((2 * Math.PI * 440 * index) / 48_000),
    );
    return { numberOfChannels: 2, getChannelData: () => samples } as unknown as AudioBuffer;
  },
});

export function setUp(changes: Partial<CheckupOptions> = {}) {
  const asked: number[] = [];
  const state = { disposed: 0 };
  const checkup = new Checkup({
    compositor: () => ({
      glimpse: async (seconds) => {
        asked.push(seconds);
        // Black for the first two seconds, then something that moves.
        return { gray: new Uint8Array(CELLS).fill(seconds < 2 ? 0 : 60 + (asked.length % 2) * 60) };
      },
      dispose: () => {
        state.disposed += 1;
      },
    }),
    mixer: toneMixer,
    meter: (options) => {
      const meter = new SoundMeter(options);
      return {
        push: (channels) => meter.push(channels),
        result: async (envelope) => meter.result(envelope),
        close: () => {},
      };
    },
    words: (error) => (error instanceof StillFailed ? error.failure.reason : String(error)),
    ...changes,
  });
  return { checkup, asked, state };
}

export const whole = (store: ProjectStore) => ({
  state: store.getState(),
  timeline: "main",
  range: { from: 0, to: 20 },
});
