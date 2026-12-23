import type { AssistantEntry, UserEntry } from "@animaquill/agent";
import { describe, expect, it } from "vitest";
import { turnOf } from "./turns.ts";

const user: UserEntry = { role: "user", text: "写", at: 0, task: "t1" };
const answer = (text: string, more: Partial<AssistantEntry> = {}): AssistantEntry => ({
  role: "assistant",
  text,
  calls: [],
  at: 1,
  end: "done",
  service: "s",
  protocol: "p",
  model: "m",
  ...more,
});

describe("a turn", () => {
  it("shows an answer that was cut off and went on as one", () => {
    const entries = [
      answer("先看看", { end: "tools" }),
      answer("第一段，写到一", { end: "length" }),
      answer("半，写", { end: "length" }),
      answer("完了。"),
    ];
    const turn = turnOf(user, entries);
    expect(turn.answer).toBe("第一段，写到一半，写完了。");
    expect(turn.steps.map((step) => step.kind === "said" && step.text)).toEqual(["先看看"]);
    // Nothing came after it: what there is stands.
    expect(turnOf(user, entries.slice(0, 2)).answer).toBe("第一段，写到一");
    expect(turnOf(user, [...entries.slice(0, 2), answer("")]).answer).toBe("第一段，写到一");
  });
});
