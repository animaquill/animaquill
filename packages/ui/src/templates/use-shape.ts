import { useProject, useSession } from "../app/context.ts";
import { isTall } from "./templates.ts";

/** Whether the open project is upright, which templates then show themselves for. */
export function useIsTall(): boolean {
  const { store } = useSession();
  const [format] = useProject(store)?.manifest.formats ?? [];
  return format !== undefined && isTall(format);
}
