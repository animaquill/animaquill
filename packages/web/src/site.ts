import { startEditor } from "./start.ts";
import type { Sites } from "./sites.ts";

// The page of the editor as a static site: vite.config.ts builds in which sites it has.
const root = document.querySelector<HTMLElement>("#root");
if (root)
  void startEditor({
    root,
    sites: import.meta.env["VITE_SITES"] as unknown as Sites,
    version: import.meta.env["VITE_VERSION"] ?? "dev",
  });
