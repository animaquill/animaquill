import { chirp, listenToMicrophone, type PlaybackAudio, type TakeBlock } from "@animaquill/audio";

/**
 * Why nothing comes from a microphone:
 * - denied: people, or the browser for them, said no
 * - system: the system does not let the browser have it
 * - none: there is no microphone
 * - busy: another program has it, or it does not work
 * - gone: it was unplugged
 * - unsupported: this browser cannot record
 */
export type MicrophoneProblem = "denied" | "system" | "none" | "busy" | "gone" | "unsupported";

export class MicrophoneError extends Error {
  readonly problem: MicrophoneProblem;

  constructor(problem: MicrophoneProblem, cause?: unknown) {
    super(`No microphone: ${problem}`, { cause });
    this.name = "MicrophoneError";
    this.problem = problem;
  }
}

/** What the browser threw, as a problem people can do something about. */
export function microphoneProblem(error: unknown): MicrophoneProblem {
  if (error instanceof MicrophoneError) return error.problem;
  const { name = "", message = "" } = (error ?? {}) as { name?: string; message?: string };
  switch (name) {
    case "NotAllowedError":
      return /system/i.test(message) ? "system" : "denied";
    case "SecurityError":
      return "denied";
    case "NotFoundError":
    case "OverconstrainedError":
      return "none";
    case "NotSupportedError":
      return "unsupported";
    default:
      return "busy";
  }
}

export interface MicrophoneChoice {
  readonly device?: string | undefined;
  readonly noiseSuppression: boolean;
  readonly echoCancellation: boolean;
  readonly autoGainControl: boolean;
}

export interface MicrophoneDevice {
  readonly id: string;
  readonly label: string;
}

export interface MicrophoneEvents {
  block(block: TakeBlock): void;
  /** It was unplugged, or people took the permission back. */
  ended(): void;
}

/** A microphone that is open, on the clock that the timeline plays by. */
export interface Microphone {
  readonly device: string;
  readonly rate: number;
  /** How long sound takes from the microphone to here, in seconds, as far as the browser knows. */
  readonly latency: number;
  /** How long sound that is played takes to the speakers, in seconds, as the browser says. */
  readonly outputLatency: number;
  /** A moment of the audio thread, and what the clock of playing shows at it. */
  now(): { readonly context: number; readonly clock: number };
  /** Plays short sounds, to find out how long they take to come back: at which frames they go out. */
  playChirps(count: number, apart: number): readonly number[];
  close(): void;
}

export type OpenMicrophone = (
  choice: MicrophoneChoice,
  events: MicrophoneEvents,
) => Promise<Microphone>;

/** What a browser that does not say has, as most do: a hundredth of a second. */
const USUAL_LATENCY = 0.01;

async function streamOf(choice: MicrophoneChoice): Promise<MediaStream> {
  const { mediaDevices } = navigator;
  if (typeof mediaDevices?.getUserMedia !== "function") throw new MicrophoneError("unsupported");
  const { device, noiseSuppression, echoCancellation, autoGainControl } = choice;
  const ask = (id: string | undefined) =>
    mediaDevices.getUserMedia({
      audio: {
        ...(id !== undefined && { deviceId: { exact: id } }),
        channelCount: { ideal: 1 },
        noiseSuppression,
        echoCancellation,
        autoGainControl,
      },
    });
  try {
    return await ask(device);
  } catch (error) {
    const { name } = error as Error;
    // The one people chose is not there now: the one of the system is better than none.
    if (device !== undefined && (name === "OverconstrainedError" || name === "NotFoundError"))
      return ask(undefined);
    throw error;
  }
}

/** Opens microphones next to what plays the timeline, so that both are on one clock. */
export const microphoneOf =
  (audio: PlaybackAudio): OpenMicrophone =>
  async (choice, events) => {
    const { context } = audio;
    if (!context) throw new MicrophoneError("unsupported");
    // Right away, while this is still what people pressed something for.
    const running = context.resume();
    const stream = await streamOf(choice);
    const [track] = stream.getAudioTracks();
    const stopStream = () => {
      for (const each of stream.getTracks()) each.stop();
    };
    if (!track) {
      stopStream();
      throw new MicrophoneError("none");
    }
    let isOpen = true;
    let stopListening: () => void;
    try {
      await running;
      const { default: url } = await import("@animaquill/audio/take-worklet?worker&url");
      stopListening = await listenToMicrophone(context, url, stream, (block) => {
        if (isOpen) events.block(block);
      });
    } catch (error) {
      stopStream();
      throw error;
    }
    const onEnded = () => {
      if (isOpen) events.ended();
    };
    track.addEventListener("ended", onEnded);
    const { deviceId, latency } = track.getSettings() as MediaTrackSettings & { latency?: number };
    return {
      device: deviceId ?? "",
      rate: context.sampleRate,
      // The browser hands on what the device gave one buffer later.
      latency: (latency || USUAL_LATENCY) + context.baseLatency,
      get outputLatency() {
        return context.outputLatency || context.baseLatency || 0;
      },
      now: () => ({ context: context.currentTime, clock: audio.now() }),
      playChirps(count, apart) {
        const samples = chirp(context.sampleRate);
        const buffer = context.createBuffer(1, samples.length, context.sampleRate);
        buffer.copyToChannel(samples, 0);
        const first = Math.ceil((context.currentTime + 0.15) * context.sampleRate);
        return Array.from({ length: count }, (_, index) => {
          const frame = first + Math.round(index * apart * context.sampleRate);
          const source = context.createBufferSource();
          source.buffer = buffer;
          source.connect(context.destination);
          source.start(frame / context.sampleRate);
          return frame;
        });
      },
      close() {
        isOpen = false;
        track.removeEventListener("ended", onEnded);
        stopListening();
        stopStream();
      },
    };
  };

/** The microphones there are. Their names only come once people allowed one. */
export async function microphones(): Promise<readonly MicrophoneDevice[]> {
  const all = (await navigator.mediaDevices?.enumerateDevices?.()) ?? [];
  return all.flatMap(({ kind, deviceId, label }) =>
    // Windows lists the one for calls once more under a name of its own.
    kind === "audioinput" && deviceId !== "" && deviceId !== "communications"
      ? [{ id: deviceId, label }]
      : [],
  );
}
