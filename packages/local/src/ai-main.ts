import { localSites, sitesOfPage, startAiPage } from "@animaquill/web";

// The page of a workroom of cloud AI (`/ai`) of the backend of this computer: the sites as the
// server says them, as for the editor's page, see main.ts.
const root = document.querySelector<HTMLElement>("#root");
if (root)
  startAiPage({
    root,
    sites: sitesOfPage(document) ?? localSites(Number(location.port || 80)),
    version: import.meta.env["VITE_VERSION"] ?? "local",
  });
