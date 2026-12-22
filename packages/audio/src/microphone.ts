import type { TakeBlock } from "./take.ts";

/** What the worklet registers itself as. */
const PROCESSOR = "aq-microphone";

/**
 * Hands what comes from a microphone to `listener`, in one channel, with the moment of each block
 * on the clock of the context (`take-worklet.ts`, at `moduleUrl`). Nothing of it is heard. Resolves
 * to how to stop, and rejects when the browser cannot.
 */
export async function listenToMicrophone(
  context: AudioContext,
  moduleUrl: string,
  stream: MediaStream,
  listener: (block: TakeBlock) => void,
): Promise<() => void> {
  await context.audioWorklet.addModule(moduleUrl);
  const source = context.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(context, PROCESSOR, {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [1],
    channelCount: 1,
    channelCountMode: "explicit",
    channelInterpretation: "speakers",
  });
  node.port.addEventListener("message", ({ data }: MessageEvent<TakeBlock>) => listener(data));
  node.port.start();
  source.connect(node);
  // It only gives silence: connected, the browser runs it for as long as the context goes on.
  node.connect(context.destination);
  return () => {
    node.port.postMessage("stop", []);
    node.port.close();
    source.disconnect();
    node.disconnect();
  };
}
