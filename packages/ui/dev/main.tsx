import { createHost } from "@animaquill/host/browser";
import { Bug, Frame } from "lucide-react";
import { useState } from "react";
import { mountEditor, type PanelDefinition } from "../src/index.ts";

function CrashTest() {
  const [crashed, setCrashed] = useState(false);
  if (crashed) throw new Error("Crash on request");
  return (
    <button type="button" onClick={() => setCrashed(true)}>
      崩溃
    </button>
  );
}

/** Also shows how a host adds a panel of its own. */
const crashTest: PanelDefinition = {
  type: "dev.crash",
  title: () => "崩溃测试",
  icon: Bug,
  area: "center",
  component: CrashTest,
};

function FrameTest() {
  const [loads, setLoads] = useState(0);
  return (
    <>
      <p>加载次数：{loads}</p>
      <iframe
        title="内嵌页面"
        sandbox="allow-scripts"
        srcDoc="内嵌页面"
        onLoad={() => setLoads((count) => count + 1)}
      />
    </>
  );
}

/** An iframe reloads when it moves in the page, which a preview must not do. */
const frameTest: PanelDefinition = {
  type: "dev.frame",
  title: () => "内嵌页面",
  icon: Frame,
  area: "center",
  keepAlive: true,
  component: FrameTest,
};

/** Every scene has an origin of its own, and `*.localhost` is this computer in every browser. */
const sceneOrigins = [0, 1, 2, 3, 4, 5, 6, 7].map(
  (index) => `${location.protocol}//scene-${index}.localhost:${location.port}`,
);

/** A browser without capture can still run scenes as normal pages, which is enough for some tests. */
const sceneStage = new URLSearchParams(location.search).get("sceneStage") === "plain";

/** Waiting a whole minute for code that never ends is no way to test it. */
const soundLimit = new URLSearchParams(location.search).get("soundLimit");

/** A small video is made a proxy of in a moment, which a test of what happens meanwhile cannot catch. */
const proxyFrameMs = new URLSearchParams(location.search).get("proxyFrameMs");

/**
 * The editor gets ready only once a test says so, `aqLoad()`, for what people drop on the page
 * before it is there: `?holdLoad`.
 */
const holdLoad = new URLSearchParams(location.search).has("holdLoad")
  ? () => new Promise<void>((resolve) => Object.assign(window, { aqLoad: resolve }))
  : undefined;

/** Without React's strict mode, as the site is in effect: `?strict=off`, see `strict` of the editor. */
const strict = new URLSearchParams(location.search).get("strict") !== "off";

/** Where the source of a build is, as a site that changed the editor says: `?source=`. */
const source = new URLSearchParams(location.search).get("source");

const host = createHost();
const root = document.querySelector<HTMLElement>("#root");
if (root)
  await mountEditor(root, {
    host,
    version: "dev",
    ...(source !== null && { source }),
    compositorUrl: "/compositor.html",
    sceneOrigins,
    ...(sceneStage && { sceneStage: "plain" }),
    ...(soundLimit !== null && { soundLimitMs: Number(soundLimit) }),
    ...(proxyFrameMs !== null && { proxyFrameMs: Number(proxyFrameMs) }),
    ...(!strict && { strict: false }),
    ...(holdLoad && { holdLoad }),
    panels: [crashTest, frameTest],
    onWorkbench: (workbench) => {
      Object.assign(window, {
        aqExecute: (call: never, options?: never) =>
          workbench.session.store?.execute(call, options),
        // What the open project holds now, for tests that look at more than the screen shows.
        aqState: () => workbench.session.store?.getState(),
        // The conversation shown, as it is kept, and a tool of AI on the open project, for running
        // the assistant through whole tasks (`e2e/ai-eval.spec.ts`).
        aqChat: () => workbench.chat.getSnapshot().conversation?.getSnapshot(),
        aqTool: async (name: string, args: unknown) => {
          const { CallerState, createToolset } = await import("@animaquill/tools");
          const tools = createToolset(
            {
              store: () => workbench.session.store,
              origin: () => "eval",
              problems: () => workbench.problems.set,
              describe: (clip) => workbench.keyframes.describe(clip),
              look: (request) => workbench.looks.look(request, true),
              listen: (request) => workbench.listens.listen(request, new AbortController().signal),
            },
            new CallerState(),
          );
          const result = await tools.find((tool) => tool.name === name)?.run(args);
          if (!result) return undefined;
          // The pictures as addresses, in the order of the frames.
          const pictures: string[] = [];
          for (const { image, type, width, height, bytes, forPeople } of result.images ?? []) {
            if (forPeople) continue;
            const read = await workbench.chat.attachments.base64Of({
              image,
              type,
              width,
              height,
              bytes,
            });
            if (read) pictures.push(`data:${read.mimeType};base64,${read.data}`);
          }
          return { text: result.text, isError: result.isError, data: result.data, pictures };
        },
        // A notification with buttons that do nothing, for looking at how one is laid out.
        aqNotify: (message: string, labels: readonly string[] = []) =>
          workbench.notifications.push(message, {
            stays: true,
            actions: labels.map((label) => ({ label, run: () => undefined })),
          }),
        // Resolves once the undo logs are kept, for tests that reload right after.
        aqUndoSaved: () => workbench.undo.flush(),
        // What people see whose undo logs went, as when the browser cleared them.
        aqUndoCleared: async () => {
          await workbench.undo.clear();
          await workbench.undo.readAgain();
        },
        // Resolves once what changed is kept, as Ctrl+S does, for tests that reload right after.
        aqSave: () => workbench.save(),
        // For measuring the mix on its own, without an editor around it.
        aqAudio: () => import("@animaquill/audio"),
        // The worklet of the mixer as the editor loads it, and the mix from before the engine, for
        // the browser test that compares them (`e2e/mix-parity.spec.ts`).
        aqMixerModule: async () =>
          (await import("@animaquill/audio/mixer-worklet?worker&url")).default,
        aqOldMixer: () => import("./old-mixer.ts"),
        aqMixLab: () => import("../../audio/src/engine/test-support.ts"),
        // What decodes the sound of the preview, for `e2e/busy-sound.spec.ts`.
        aqDecoder: () => workbench.decoder.get(),
        // Reads videos and sounds backwards with the decoders of the browser (`e2e/reverse.spec.ts`).
        aqReverseLab: () => import("./reverse-lab.ts"),
        // Sound at other speeds in a worker, for `e2e/stretch.spec.ts`.
        aqStretchLab: () => import("./stretch-lab.ts"),
        // For keeping a project folder in step in the browser tests, without the editor around it.
        aqFolders: async () => ({ host, ...(await import("./folder-lab.ts")) }),
        // The file of an asset, for comparing it with what went in.
        aqFileOf: (asset: string) => {
          const hash = workbench.session.store?.getState().assets?.[asset]?.hash;
          return hash === undefined ? undefined : workbench.media.fileOf(hash);
        },
        // How the proxies of the open project are, by the hash of each video, for the browser tests.
        aqProxies: () => {
          const snapshot = workbench.proxies?.getSnapshot();
          const assets = workbench.session.store?.getState().assets ?? {};
          const made = Object.fromEntries(
            Object.entries(assets).map(([id, { hash }]) => [hash, workbench.proxies?.madeOf(id)]),
          );
          return snapshot && { ...snapshot, states: Object.fromEntries(snapshot.states), made };
        },
      });
    },
  });
