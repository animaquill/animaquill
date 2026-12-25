import { describe, expect, it, vi } from "vitest";
import { FieldFocus } from "./field-focus.ts";

describe("the group that comes into view next", () => {
  it("is the one asked for, and no field of the same name", () => {
    const fields = new FieldFocus(() => 0);
    fields.ask({ clip: "c", section: "object:object.arm" });
    expect(fields.isSectionAsked("c", "object:object.arm")).toBe(true);
    expect(fields.isSectionAsked("c", "transform")).toBe(false);
    expect(fields.isSectionAsked("d", "object:object.arm")).toBe(false);
    expect(fields.isAsked("c", "object:object.arm")).toBe(false);
    fields.done();
    expect(fields.isSectionAsked("c", "object:object.arm")).toBe(false);
  });
});

describe("the field the keyboard goes to next", () => {
  it("is the one asked for, until it has it", () => {
    const fields = new FieldFocus(() => 0);
    const heard = vi.fn();
    fields.subscribe(heard);
    fields.ask({ clip: "c", path: "param.title" });
    expect(heard).toHaveBeenCalledTimes(1);
    expect(fields.isAsked("c", "param.title")).toBe(true);
    expect(fields.isAsked("c", "param.sub")).toBe(false);
    expect(fields.isAsked("d", "param.title")).toBe(false);
    fields.done();
    expect(fields.isAsked("c", "param.title")).toBe(false);
  });

  it("is over when it does not come up", () => {
    let now = 0;
    const fields = new FieldFocus(() => now);
    fields.ask({ clip: "c", path: "param.title" });
    now = 60_000;
    expect(fields.isAsked("c", "param.title")).toBe(false);
  });
});
