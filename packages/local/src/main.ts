import { localSites, startEditor } from "@animaquill/web";

// The page of the editor on this computer, from the server of this package, at whatever port it was
// started with.
const root = document.querySelector<HTMLElement>("#root");
if (root)
  void startEditor({
    root,
    sites: localSites(Number(location.port || 80)),
    version: import.meta.env["VITE_VERSION"] ?? "local",
  });
