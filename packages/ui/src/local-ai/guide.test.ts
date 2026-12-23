import { describe, expect, it } from "vitest";
import { cursorLink, desktopConfig, guideStep, guideToolOf, vscodeLink } from "./guide.ts";

const server = { command: "npx", args: ["-y", "animaquill@latest", "mcp"] };

describe("what the guide gives to copy", () => {
  it("is a configuration of Claude's desktop app with nothing left to fill in", () => {
    expect(JSON.parse(desktopConfig())).toEqual({ mcpServers: { animaquill: server } });
  });

  it("adds the same server to Cursor and VS Code", () => {
    const config = new URL(cursorLink()).searchParams.get("config") ?? "";
    expect(JSON.parse(atob(config))).toEqual(server);
    expect(JSON.parse(decodeURIComponent(vscodeLink().split("?")[1] ?? ""))).toEqual({
      name: "animaquill",
      type: "stdio",
      ...server,
    });
  });
});

it("knows which of its tools one that connected is", () => {
  expect(guideToolOf({ name: "claude-code" })).toBe("claudeCode");
  expect(guideToolOf({ name: "codex-mcp-client" })).toBe("codex");
  expect(guideToolOf({ name: "claude-ai" })).toBe("claudeDesktop");
  expect(guideToolOf({ name: "cursor-vscode" })).toBe("other");
  expect(guideToolOf(undefined)).toBe("other");
});

describe("the one thing that comes next", () => {
  const at = (now: Partial<Parameters<typeof guideStep>[0]>) =>
    guideStep({ canConnect: true, link: { status: "off" }, known: false, local: false, ...now });

  it("is setting the tool up, or only starting one that was connected before", () => {
    expect(at({})).toBe("install");
    expect(at({ link: { status: "no-relay" } })).toBe("install");
    expect(at({ known: true })).toBe("start");
    expect(at({ known: true, link: { status: "connected" } })).toBe("try");
  });

  it("is what keeps it from connecting, whether or not it was connected before", () => {
    expect(at({ canConnect: false })).toBe("browser");
    for (const status of ["denied", "not-allowed", "several", "refused"] as const)
      expect(at({ known: true, link: { status } })).toBe(status);
  });

  it("is updating the side that is old", () => {
    const outdated = (side: "editor" | "tools") =>
      ({ status: "outdated", outdated: { side } }) as const;
    expect(at({ link: outdated("tools") })).toBe("tools-old");
    expect(at({ link: outdated("editor") })).toBe("editor-old");
    expect(at({ link: outdated("editor"), local: true })).toBe("local-old");
  });
});
