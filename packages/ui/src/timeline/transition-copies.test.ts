import { ProjectStore, type CommandCall } from "@animaquill/core";
import { createProject } from "@animaquill/schema";
import { expect, it } from "vitest";
import { copiesOf } from "./gestures.ts";

it("copies a clip with its transitions as they go, also evenly where they have a curve of their own", () => {
  const store = ProjectStore.create(createProject({ name: "复制" }));
  const [timeline] = Object.keys(store.getState().timelines) as [string];
  const at = () => store.getState().timelines[timeline]!;
  const run = (type: string, params: object) => {
    const result = store.execute({ type, params: { timeline, ...params } } as CommandCall);
    if (!result.ok) throw new Error(JSON.stringify(result.error));
  };
  const track = Object.entries(at().tracks).find(([, { kind }]) => kind === "video")![0];
  const enter = { type: "pop", duration: "0.4" };
  run("clip.add", {
    id: "a",
    track,
    start: "0",
    duration: "2",
    source: { kind: "color", color: "#ff0000" },
    enter: { ...enter, curve: [0, 0, 1, 1] },
    exit: { ...enter, curve: [0.42, 0, 1, 1] },
  });
  const [copy] = copiesOf([at().clips["a"]!]);
  run("clip.add", { ...copy, track, start: "3" });
  const { enter: comes, exit: goes } = at().clips[copy!.id]!;
  expect(comes).toEqual(enter);
  expect(goes).toEqual({ ...enter, curve: [0.42, 0, 1, 1] });
});
