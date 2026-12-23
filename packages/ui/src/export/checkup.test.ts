import { StillFailed } from "@animaquill/render";
import { describe, expect, it } from "vitest";
import { CELLS, project, setUp, whole } from "./checkup-support.ts";

describe("looking a video over", () => {
  it("finds black and silence, with times on the timeline, and says how loud it is", async () => {
    const { checkup, asked, state } = setUp();
    const { result } = await checkup.start(whole(project()));
    expect(asked).toHaveLength(40);
    expect(result?.issues?.map(({ kind }) => kind)).toEqual(["black", "silent"]);
    expect(result?.issues?.[0]).toMatchObject({ from: 0, to: 2 });
    expect(result?.issues?.[1]?.from).toBeCloseTo(10, 0);
    expect(result?.loudness).toBeLessThan(-18);
    expect(state.disposed).toBeGreaterThan(0);
    expect(checkup.getSnapshot()).toMatchObject({ result, sound: result });
    expect(checkup.getSnapshot().running).toBeUndefined();
  });

  it("goes on past a clip without a picture, which is one thing to look at", async () => {
    const { checkup } = setUp({
      compositor: () => ({
        glimpse: async (seconds) => {
          if (seconds >= 4 && seconds < 6)
            throw new StillFailed({ reason: "missing-file", layer: "c", file: "sha256-x" });
          return { gray: new Uint8Array(CELLS).fill(90 + (Math.round(seconds * 2) % 2) * 40) };
        },
        dispose: () => {},
      }),
    });
    const { result } = await checkup.start(whole(project(false)));
    const broken = { kind: "broken", from: 4, to: 6, text: "missing-file", layer: "c" };
    expect(result?.issues).toEqual([broken]);
    expect(result?.loudness).toBeUndefined();
  });

  it("lists the code of a scene that failed, from the moment it did", async () => {
    const { checkup } = setUp({
      compositor: (_, plan, onTrouble) => ({
        glimpse: async (seconds) => {
          if (seconds === 3)
            onTrouble(plan.layers[0]?.id ?? "", { kind: "error", message: "坏了" });
          return { gray: new Uint8Array(CELLS).fill(90 + (Math.round(seconds * 2) % 2) * 40) };
        },
        dispose: () => {},
      }),
    });
    const { result } = await checkup.start(whole(project(false)));
    expect(result?.issues).toEqual([
      { kind: "scene-error", from: 3, to: 20, text: "坏了", layer: "c" },
    ]);
  });

  it("says what an export makes of the loudness, and finds it wrong where it stays", async () => {
    const { checkup } = setUp();
    const { result } = await checkup.start(whole(project()));
    expect(result?.exported).toBeCloseTo(-14, 1);
    const asIs = await checkup.start({ ...whole(project()), levels: false });
    expect(asIs.result?.exported).toBeUndefined();
    expect(asIs.result?.issues?.map(({ kind }) => kind)).toContain("loudness");
  });

  it("only measures the sound for the mixer, and keeps what was found before", async () => {
    const { checkup, asked } = setUp();
    const store = project();
    const { result } = await checkup.start(whole(store));
    const before = asked.length;
    await checkup.start({ ...whole(store), range: { from: 0, to: 5 }, only: "sound" });
    expect(asked).toHaveLength(before);
    expect(checkup.getSnapshot().result).toBe(result);
    expect(checkup.getSnapshot().sound?.range).toEqual({ from: 0, to: 5 });
  });

  it("stops when people say so, and says when nothing can be drawn", async () => {
    const { checkup } = setUp();
    const running = checkup.start(whole(project()));
    checkup.stop();
    expect(await running).toEqual({});
    expect(checkup.getSnapshot()).toEqual({});
    const dead = setUp({
      compositor: () => ({
        glimpse: async () => {
          throw new StillFailed({ reason: "compositor" });
        },
        dispose: () => {},
      }),
    });
    expect(await dead.checkup.start(whole(project()))).toEqual({ failed: "compositor" });
    expect(dead.checkup.getSnapshot().failed).toBe("compositor");
  });
});
