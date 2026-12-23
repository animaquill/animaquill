import { sceneOfTemplate } from "@animaquill/scene-kit";
import { useSyncExternalStore } from "react";
import { useWorkbench } from "../app/context.ts";
import { lazyPart } from "../app/lazy-part.tsx";
import { loadLater } from "../app/part-loader.ts";
import { SCENE_TEMPLATES } from "./templates.ts";

const ScenePicker = lazyPart(() => import("./ScenePicker.tsx"));
// The files of the templates come with the first that is asked for: with the panel here is not
// enough to put one on the timeline.
loadLater(async () => {
  const [first] = SCENE_TEMPLATES;
  if (first) await sceneOfTemplate(first);
});

/** The panel to pick a scene from, while it is open. */
export function ScenePickerHost() {
  const workbench = useWorkbench();
  const { sceneTemplates } = workbench;
  const { request, dragging } = useSyncExternalStore(
    sceneTemplates.subscribe,
    sceneTemplates.getSnapshot,
  );
  if (!request) return null;
  return (
    <ScenePicker
      request={request}
      hidden={dragging}
      onMissing={() => {
        sceneTemplates.close();
        workbench.sayPartMissing();
      }}
    />
  );
}
