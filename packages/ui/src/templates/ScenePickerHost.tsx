import { lazy, Suspense, useSyncExternalStore } from "react";
import { useWorkbench } from "../app/context.ts";

const ScenePicker = lazy(() => import("./ScenePicker.tsx"));

/** The panel to pick a scene from, while it is open. */
export function ScenePickerHost() {
  const { sceneTemplates } = useWorkbench();
  const { request, dragging } = useSyncExternalStore(
    sceneTemplates.subscribe,
    sceneTemplates.getSnapshot,
  );
  if (!request) return null;
  return (
    <Suspense>
      <ScenePicker request={request} hidden={dragging} />
    </Suspense>
  );
}
