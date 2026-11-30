import { describe, expect, test } from "vitest";
import type {
  BridgeCall,
  BridgeExecutor,
  BridgeExecutorOptions,
} from "../local-ai/bridge/executor.ts";
import { TaskCalls } from "./task-executor.ts";

/** The calls of the tasks of a workroom on its page: each task a session, its batch its turn. */
describe("the calls of the tasks of a workroom", () => {
  const made = () => {
    const ran: BridgeCall[] = [];
    let originOf: BridgeExecutorOptions["originOf"];
    const calls = new TaskCalls((options) => {
      originOf = options.originOf;
      return {
        run: async (call: BridgeCall) => {
          ran.push(call);
          return { text: "ok", isError: false };
        },
        cancel: () => {},
      } as unknown as BridgeExecutor;
    });
    return { calls, ran, origin: (task: string) => originOf?.(task) };
  };
  const call = (task: string, again?: boolean) => ({
    t: "call" as const,
    call: `${task}.c1`,
    task,
    answer: "1",
    tool: "aq_file_write",
    args: {},
    ...(again && { again }),
  });

  test("runs a call of a task on the document its task writes, as that task's session", async () => {
    const { calls, ran } = made();
    calls.tasks([{ task: "t1", tool: "probe", turn: 2, project: "p1" }]);
    expect(await calls.run(call("t1", true))).toEqual({ text: "ok", isError: false });
    expect(ran).toEqual([
      {
        call: "t1.c1",
        session: "t1",
        answer: "1",
        tool: "aq_file_write",
        args: {},
        project: { mode: "online", key: "p1" },
        again: true,
      },
    ]);
  });

  test("a task the backend does not say runs gets nothing run", async () => {
    const { calls, ran } = made();
    calls.tasks([{ task: "t1", tool: "probe", turn: 0, project: "p1" }]);
    expect((await calls.run(call("t2"))).text).toMatch(/^error task-ended: /);
    expect(ran).toEqual([]);
  });

  test("a task's changes are one batch a turn", () => {
    const { calls, origin } = made();
    calls.tasks([{ task: "t1", tool: "probe", turn: 1, project: "p1" }]);
    expect(origin("t1")).toBe("ai:t1-1");
    calls.tasks([{ task: "t1", tool: "probe", turn: 2, project: "p1" }]);
    expect(origin("t1")).toBe("ai:t1-2");
  });
});
