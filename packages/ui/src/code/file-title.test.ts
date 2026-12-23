import { ProjectStore } from "@animaquill/core";
import { createProject } from "@animaquill/schema";
import { expect, it } from "vitest";
import { fileTitle } from "./file-title.ts";

it("calls a file by its scene, and says which one it is only where there are more", () => {
  const store = ProjectStore.create(createProject({ name: "标题" }));
  const run = (type: string, params: object) => {
    const result = store.execute({ type, params });
    if (!result.ok) throw new Error(result.error.code);
  };
  const manifest = { name: "场景 1", entry: "index.html", runtime: 1 };
  run("scene.add", { id: "s1", manifest, files: { "index.html": "<h1>1</h1>" } });
  const path = "scenes/s1/index.html";
  expect(fileTitle(store.getState(), path)).toEqual({ name: "场景 1" });
  run("file.write", { path: "scenes/s1/js/main.js", text: "1;" });
  expect(fileTitle(store.getState(), path)).toEqual({ name: "场景 1", file: "index.html" });
  expect(fileTitle(store.getState(), "scenes/s1/js/main.js").file).toBe("js/main.js");
  // Of no scene, or of one that is gone: only the path says anything.
  expect(fileTitle(store.getState(), "code/lib.js")).toEqual({ name: "code/lib.js" });
  expect(fileTitle(store.getState(), "scenes/gone/a.js")).toEqual({ name: "scenes/gone/a.js" });
  expect(fileTitle(undefined, path)).toEqual({ name: path });
});
