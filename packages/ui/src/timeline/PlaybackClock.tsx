import { PlaybackAudio, createMixer, createPitchKeeper } from "@animaquill/audio";
import { buildMixPlan, type MixPlan } from "@animaquill/core";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useSession, useWorkbench } from "../app/context.ts";
import { loadLater } from "../app/part-loader.ts";
import { hideLost } from "../graphics/canvas-life.ts";
import { projectKeyOf } from "../workbench/session.ts";
import { triedApart } from "../mixer/track-clip.ts";
import { microphoneOf } from "../voice/microphone.ts";
import { SteadyClock } from "./steady-clock.ts";
import { StretchWorker } from "./stretcher.ts";

// The mix runs in the audio thread, from the editor's own address as what keeps the pitch does.
const mixerFile = () => import("@animaquill/audio/mixer-worklet?worker&url");
const pitchFile = () => import("@animaquill/audio/stretch-worklet?worker&url");
const decoderFile = () => import("../media/decode-worker.ts?worker&url");
// Without the first there is no sound at all, so all are in the cache of the browser early on.
loadLater(async () => {
  for (const file of [mixerFile, pitchFile, decoderFile]) await fetch((await file()).default);
});

/** Plays the sound and keeps time by it, whichever panels are open. */
export function PlaybackClock() {
  const workbench = useWorkbench();
  const { timeline, projects, notifications, decoder, diagnostics, properties, voice } = workbench;
  const { t } = useTranslation();
  const { store } = useSession();
  const { playing } = useSyncExternalStore(timeline.subscribe, timeline.getSnapshot);

  const { audio, stretching } = useMemo(() => {
    const warned = new Set<string>();
    const worker = new StretchWorker();
    const playback = new PlaybackAudio({
      fileOf: async (file) => {
        return store ? projects.media(projectKeyOf(store)).get(file) : undefined;
      },
      onProblem(file) {
        if (!warned.has(file)) notifications.push(t("notice.previewCannotDecode"));
        warned.add(file);
      },
      onNote: (kind, data) => diagnostics.note(kind, data),
      onNoMixer: (reason) =>
        notifications.push(
          t(reason === "stopped" ? "notice.previewSoundStopped" : "notice.previewNoSound"),
        ),
      mixer: async (context) => {
        return createMixer(context, (await mixerFile()).default);
      },
      keepPitch: async (context) => {
        return createPitchKeeper(context, (await pitchFile()).default);
      },
      decoder: () => decoder.get(),
      ...(typeof Worker !== "undefined" && { stretcher: () => worker.get() }),
    });
    return { audio: playback, stretching: worker };
  }, [decoder, diagnostics, notifications, projects, store, t]);

  // Sound begins as soon as people play it: what decodes it has started by then.
  useEffect(() => {
    if (store) decoder.start();
  }, [decoder, store]);

  useEffect(
    () => () => {
      audio.dispose();
      stretching.stop();
    },
    [audio, stretching],
  );

  // What clips at another speed need gets ready while people edit, for when they play.
  useEffect(() => {
    if (!store) return;
    let state: unknown;
    let id: string | undefined;
    const prepare = () => {
      const now = store.getState();
      const { model } = timeline;
      if (!model || (now === state && model.id === id)) return;
      state = now;
      id = model.id;
      audio.prepare(buildMixPlan(now, model.id), timeline.frame / model.rate.fps);
    };
    prepare();
    const stops = [store.subscribe(prepare), timeline.subscribe(prepare)];
    return () => stops.forEach((stop) => stop());
  }, [audio, store, timeline]);

  // Voices are recorded on the clock they are heard next to.
  useEffect(() => (store ? voice.attach(microphoneOf(audio)) : undefined), [audio, store, voice]);

  // The meters of the mixer, whether it is open or not: what plays is what they show.
  useEffect(
    () => audio.listenLevels((levels) => workbench.levels.receive(levels, performance.now())),
    [audio, workbench],
  );

  useEffect(() => {
    diagnostics.mark(playing ? "play" : "pause", { frame: timeline.frame });
    if (!playing || !store) return;
    let plan: MixPlan | undefined;
    let start = timeline.playbackStart;
    let planChanged = true;
    const replan = () => {
      planChanged = true;
    };
    const stopWatching = store.subscribe(replan);
    const stopTrying = properties.subscribe(replan);
    const stopVoice = voice.subscribe(replan);

    /** Sound starts over when the playhead jumped, or when what it should play changed. */
    const followSound = (now: number) => {
      const { model, playbackStart } = timeline;
      if (!model || !playbackStart) return;
      // What people are trying out is what they want to hear.
      const tried = triedApart(properties.getPreviewed());
      let next = planChanged
        ? buildMixPlan(store.getState(), model.id, tried.clips, tried.tracks, tried.master)
        : plan;
      // Out of the speakers it would go into the microphone again.
      if (next && planChanged && voice.mutesOthers) next = { ...next, sounds: [] };
      planChanged = false;
      if (next && plan && playbackStart === start && PlaybackAudio.onTheSpot(next, plan)) {
        if (next !== plan) audio.change(next);
      } else if (next) {
        const { frame, since, rate } = playbackStart;
        const seconds = frame / model.rate.fps + ((now - since) / 1000) * rate;
        audio.play(next, seconds, now, rate);
      }
      plan = next;
      start = playbackStart;
    };

    let steady = new SteadyClock();
    let frame = requestAnimationFrame(function step(refresh) {
      hideLost();
      const now = audio.now();
      // Where playing starts over, both clocks start at the same moment: the sound goes by `now`, to
      // the sample, and so does a voice that is recorded along.
      if (!timeline.playbackStart) steady = new SteadyClock();
      timeline.tick(steady.read(now, refresh), refresh);
      followSound(now);
      frame = requestAnimationFrame(step);
    });
    return () => {
      cancelAnimationFrame(frame);
      stopWatching();
      stopTrying();
      stopVoice();
      audio.stop();
    };
  }, [audio, diagnostics, playing, properties, store, timeline, voice]);

  return null;
}
