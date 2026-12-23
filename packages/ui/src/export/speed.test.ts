import { SoundMixer } from "@animaquill/audio";
import { buildMixPlan, ProjectStore } from "@animaquill/core";
import { createProject, writeProject } from "@animaquill/schema";
import { describe, expect, it, vi } from "vitest";

/** What clips at another speed sound like, from the commands that set it up to the mix. */

vi.setConfig({ testTimeout: 60_000 });

const RATE = 48_000;
const SECONDS = 30;

/** Something that never repeats: a voice that slides up and down, with a pause here and there. */
function voice(index: number): number {
  const time = index / RATE;
  if (time % 3 > 2.7) return 0;
  const phase = 140 * time - 9 * Math.cos(2 * time);
  const wave = (times: number) => Math.sin(2 * Math.PI * times * phase);
  return 0.2 * wave(1) + 0.12 * wave(2) + 0.08 * wave(5) + 0.05 * wave(9);
}

const hz1000 = (index: number) => 0.4 * Math.sin((2 * Math.PI * 1000 * index) / RATE);

function open(clip: object = {}) {
  const files = writeProject(createProject({ name: "变速" }));
  const path = "timelines/main/timeline.json";
  const timeline = JSON.parse(files.get(path) as string);
  timeline.sections = [{ id: "s", duration: "40" }];
  const source = { kind: "audio", media: { asset: "voice" } };
  const clips = [{ id: "voice", start: "1", duration: "16", offset: "2", source, ...clip }];
  timeline.tracks = [{ id: "a", kind: "audio", clips }];
  files.set(path, JSON.stringify(timeline));
  const info = { duration: `${SECONDS}` };
  const asset = { kind: "audio", path: "assets/v.wav", storage: "local", hash: "sha256-v", info };
  files.set("assets.json", JSON.stringify({ assets: { voice: asset } }));
  const { store, problems } = ProjectStore.open(files);
  if (!store) throw new Error(JSON.stringify(problems));
  const run = (type: string, params: object) => {
    const result = store.execute({ type, params: { timeline: "main", ...params } });
    if (!result.ok) throw new Error(JSON.stringify(result.error));
  };
  return { store, run };
}

/** The mix of all of it, as an export makes it. */
async function heard(store: ProjectStore, sound: (index: number) => number = voice) {
  const mixer = new SoundMixer(buildMixPlan(store.getState(), "main"), {
    fileOf: async () => new Blob(["v"]),
    read: async function* (_, from, to) {
      const size = 4800;
      const last = Math.min(to * RATE, SECONDS * RATE);
      for (let start = Math.max(Math.floor((from * RATE) / size), 0) * size; start < last;) {
        const samples = Float32Array.from({ length: size }, (_value, at) => sound(start + at));
        yield { start, rate: RATE, channels: [samples] };
        start += size;
      }
    },
  });
  const all = new Float32Array(40 * RATE);
  for (let from = 0; from < 40; from += 10) {
    all.set((await mixer.mix(from, 10 * RATE)).getChannelData(0), from * RATE);
  }
  mixer.close();
  return all;
}

const loudest = (samples: Float32Array) =>
  samples.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0);
const apart = (a: Float32Array, b: Float32Array) =>
  loudest(a.map((sample, index) => sample - (b[index] as number)));

/** How often a second it goes up through zero. */
function pitchOf(samples: Float32Array, from: number, to: number): number {
  let count = 0;
  for (let index = from * RATE + 1; index < to * RATE; index += 1) {
    if ((samples[index - 1] as number) < 0 && (samples[index] as number) >= 0) count += 1;
  }
  return count / (to - from);
}

describe("a clip at another speed", () => {
  it("sounds as high as its file, unless it is not to", async () => {
    const { store, run } = open();
    run("clip.setSpeed", { clips: ["voice"], speed: 2 });
    expect(Math.abs(pitchOf(await heard(store, hz1000), 2, 8) - 1000)).toBeLessThan(5);
    const set = (path: string, value: unknown) =>
      run("clip.setProperty", { clip: "voice", path, value });
    set("audio.pitch", 12);
    const higher = await heard(store, hz1000);
    expect(Math.abs(pitchOf(higher, 2, 8) - 2000)).toBeLessThan(10);
    // Eight seconds from 1 on, as without it.
    expect(loudest(higher.subarray(8.5 * RATE, 8.9 * RATE))).toBeGreaterThan(0.3);
    expect(loudest(higher.subarray(9.1 * RATE))).toBe(0);
    set("audio.preservePitch", false);
    expect(Math.abs(pitchOf(await heard(store, hz1000), 2, 8) - 4000)).toBeLessThan(20);
    set("audio.pitch", 0);
    expect(Math.abs(pitchOf(await heard(store, hz1000), 2, 8) - 2000)).toBeLessThan(10);
  });

  it.each([1.25, 0.8])(
    "is the same mix cut twice, slipped and back, at %s times",
    async (speed) => {
      const { store, run } = open();
      run("clip.setSpeed", { clips: ["voice"], speed });
      const whole = await heard(store);
      expect(loudest(whole)).toBeGreaterThan(0.2);
      run("clip.split", { clip: "voice", at: "5", piece: "second" });
      run("clip.split", { clip: "second", at: "9.5", piece: "third" });
      expect(apart(await heard(store), whole)).toBe(0);
      run("clip.slip", { clips: ["second"], by: "7/30" });
      expect(apart(await heard(store), whole)).toBeGreaterThan(0.05);
      run("clip.slip", { clips: ["second"], by: "-7/30" });
      expect(apart(await heard(store), whole)).toBe(0);
      // Without its start, the rest of it is what it was.
      run("clip.trim", { clip: "voice", start: "3" });
      const trimmed = await heard(store);
      expect(loudest(trimmed.subarray(0, 3 * RATE))).toBe(0);
      expect(apart(trimmed.subarray(3.01 * RATE), whole.subarray(3.01 * RATE))).toBe(0);
    },
  );

  it("is what it was once its speed is taken back", async () => {
    const { store, run } = open();
    const before = await heard(store);
    run("clip.setSpeed", { clips: ["voice"], speed: 1.25 });
    run("clip.setSpeed", { clips: ["voice"], speed: 1 });
    expect(apart(await heard(store), before)).toBe(0);
  });
});
