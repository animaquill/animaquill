import { readFileSync } from "node:fs";
import type { Locator, Page } from "@playwright/test";
import {
  content,
  expect,
  newAsset,
  openTimelineMenu,
  resourcesIn,
  showTab,
  tab,
  test,
  pickScene,
} from "./support.ts";

const VIDEO = new URL("./fixtures/clip.mp4", import.meta.url);

/** The menus of the right mouse button, the double click, and what drags and clips show. */

const panel = (page: Page) => content(page, "timeline");
const stage = (page: Page) => panel(page).getByRole("group", { name: "时间轴", exact: true });
const clips = (page: Page) =>
  panel(page).getByRole("listbox", { name: "时间轴片段", exact: true }).getByRole("option");
const markers = (page: Page) =>
  panel(page).getByRole("list", { name: "标记" }).getByRole("listitem");
const header = (page: Page, name: string) => panel(page).getByText(name, { exact: true });
const item = (page: Page, name: string) =>
  page
    .getByRole("menu")
    .locator('[role^="menuitem"]')
    .filter({ hasText: new RegExp(`^${name}`) });
const timeButton = (page: Page) => panel(page).getByRole("button", { name: "跳到时间" });

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("Element has no box");
  return box;
}

async function rightClick(page: Page, target: Locator) {
  const box = await boxOf(target);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2 + 6, { button: "right" });
  await expect(page.getByRole("menu")).toBeVisible();
}

/** A right click on a clip, and one of the things in its menu, inside another where it says so. */
async function choose(page: Page, target: Locator, ...names: string[]) {
  await rightClick(page, target);
  for (const name of names) await item(page, name).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
}

/** What a menu says, group by group, without the keys. */
const labelsIn = (page: Page) =>
  page
    .getByRole("menu")
    .first()
    .evaluate((menu) => {
      const groups: string[][] = [[]];
      for (const child of menu.children) {
        if (child.getAttribute("role") === "separator") groups.push([]);
        else {
          const copy = child.cloneNode(true) as Element;
          copy.querySelector("kbd")?.remove();
          groups.at(-1)?.push(copy.textContent ?? "");
        }
      }
      return groups;
    });

const spanOf = async (clip: Locator) => {
  const label = (await clip.getAttribute("aria-label")) ?? "";
  return /(\d+:\d+\/\d+) 到 (\d+:\d+\/\d+)/.exec(label)?.slice(1) ?? [];
};

/** At a moment on the ruler, or on the lane of the first track. */
async function placeAt(page: Page, seconds: number, where: "ruler" | "lane") {
  const area = await boxOf(stage(page));
  const first = await boxOf(clips(page).first());
  const [from = "", to = ""] = await spanOf(clips(page).first());
  const secondsOf = (text: string) => {
    const [clock = "0:0", frames = "0"] = text.split("/");
    const [minutes = 0, rest = 0] = clock.split(":").map(Number);
    return minutes * 60 + rest + Number(frames) / 30;
  };
  const scale = first.width / (secondsOf(to) - secondsOf(from));
  return {
    x: first.x + (seconds - secondsOf(from)) * scale,
    y: where === "ruler" ? area.y + 6 : first.y + first.height / 2,
  };
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "新建项目" }).click();
  await page.getByRole("textbox", { name: "项目名称" }).fill("菜单");
  await page.keyboard.press("Enter");
  await showTab(page, "timeline");
  await newAsset(page, "纯色片段");
  await expect(clips(page)).toHaveCount(1);
  // The playhead is at its start, and goes to its end.
  await stage(page).press("ArrowDown");
  await expect(timeButton(page)).toHaveText("0:05/00");
});

test.describe("the menu of a clip", () => {
  test("has groups of what can be done, nothing greyed out, and the keys on the right", async ({
    page,
  }) => {
    await page.keyboard.press("Home");
    await rightClick(page, clips(page).first());
    expect(await labelsIn(page)).toEqual([
      ["让 AI 改…", "加入聊天"],
      ["剪切", "复制", "删除", "波纹删除"],
      ["在这里切割"],
      ["改名", "颜色…", "停用"],
      ["展开关键帧", "属性"],
    ]);
    await expect(page.getByRole("menu").locator("button:disabled")).toHaveCount(0);
    await expect(item(page, "复制")).toContainText("Ctrl+C");
    await expect(item(page, "改名")).toContainText("F2");
    await expect(item(page, "停用")).toContainText("Shift+E");
  });

  test("copies, pastes, cuts, splits, trims and deletes", async ({ page }) => {
    await choose(page, clips(page).first(), "复制");
    // To the end of the video, which is that of the last clip.
    await page.keyboard.press("End");
    await expect(timeButton(page)).toHaveText("0:05/00");
    await choose(page, clips(page).first(), "粘贴");
    await expect(clips(page)).toHaveCount(2);
    expect((await spanOf(clips(page).nth(1)))[0]).toBe("0:05/00");
    await choose(page, clips(page).nth(1), "剪切");
    // What is cut out stays until it goes somewhere, so the end is still that of it.
    await page.keyboard.press("End");
    await expect(timeButton(page)).toHaveText("0:10/00");
    await page.keyboard.press("Control+v");
    await expect.poll(async () => (await spanOf(clips(page).nth(1)))[0]).toBe("0:10/00");
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+z");
    await expect(clips(page)).toHaveCount(1);
    await page.keyboard.press("Home");
    await choose(page, clips(page).first(), "在这里切割");
    await expect(clips(page)).toHaveCount(2);
    await page.keyboard.press("Control+z");
    await expect(clips(page)).toHaveCount(1);

    // With the playhead in it, it is cut there, and trimmed to there from a menu of its own.
    for (let step = 0; step < 6; step++) await page.keyboard.press("ArrowRight");
    await choose(page, clips(page).first(), "切割");
    await expect(clips(page)).toHaveCount(2);
    await page.keyboard.press("Control+z");
    await choose(page, clips(page).first(), "修剪到播放头", "修剪开头");
    await expect.poll(async () => (await spanOf(clips(page).first()))[1]).toBe("0:04/24");
    await page.keyboard.press("Control+z");
    for (let step = 0; step < 6; step++) await page.keyboard.press("ArrowRight");
    await choose(page, clips(page).first(), "修剪到播放头", "修剪结尾");
    await expect.poll(async () => (await spanOf(clips(page).first()))[1]).not.toBe("0:05/00");
    await choose(page, clips(page).first(), "删除");
    await expect(clips(page)).toHaveCount(0);
  });

  test("closes the gap behind what it deletes", async ({ page }) => {
    await newAsset(page, "纯色片段");
    await expect(clips(page)).toHaveCount(2);
    expect((await spanOf(clips(page).nth(1)))[0]).toBe("0:05/00");
    await choose(page, clips(page).first(), "波纹删除");
    await expect(clips(page)).toHaveCount(1);
    expect((await spanOf(clips(page).first()))[0]).toBe("0:00/00");
  });

  test("gives it a name on the clip itself, which Escape leaves and an empty one takes away", async ({
    page,
  }) => {
    const box = panel(page).getByRole("textbox", { name: "片段名字" });
    await choose(page, clips(page).first(), "改名");
    await expect(box).toBeFocused();
    await box.fill("片头底色");
    await page.keyboard.press("Enter");
    await expect(clips(page).first()).toHaveAttribute("aria-label", /片头底色/);
    await expect(stage(page)).toBeFocused();
    await page.keyboard.press("F2");
    await expect(box).toHaveValue("片头底色");
    await box.fill("不要");
    await page.keyboard.press("Escape");
    await expect(box).toHaveCount(0);
    await expect(clips(page).first()).toHaveAttribute("aria-label", /片头底色/);
    await page.keyboard.press("F2");
    await box.fill("");
    await page.keyboard.press("Enter");
    await expect(clips(page).first()).not.toHaveAttribute("aria-label", /片头底色/);
    await page.keyboard.press("Control+z");
    await expect(clips(page).first()).toHaveAttribute("aria-label", /片头底色/);
  });

  test("leaves a name alone that changed under the open box, where nobody typed", async ({
    page,
  }) => {
    const box = panel(page).getByRole("textbox", { name: "片段名字" });
    await page.keyboard.press("F2");
    await box.fill("旧名字");
    await page.keyboard.press("Enter");
    await expect(clips(page).first()).toHaveAttribute("aria-label", /旧名字/);
    await page.keyboard.press("F2");
    await expect(box).toHaveValue("旧名字");
    // Something else changes it, such as AI: the keyboard stays in the box.
    await stage(page).dispatchEvent("keydown", { key: "z", code: "KeyZ", ctrlKey: true });
    await expect(clips(page).first()).not.toHaveAttribute("aria-label", /旧名字/);
    await expect(box).toBeFocused();
    await header(page, "音频 1").click();
    await expect(box).toHaveCount(0);
    await expect(clips(page).first()).not.toHaveAttribute("aria-label", /旧名字/);
  });

  test("turns it off and on, as Shift+E does", async ({ page }) => {
    await choose(page, clips(page).first(), "停用");
    await expect(clips(page).first()).toHaveAttribute("data-off", "true");
    await expect(clips(page).first()).toHaveAttribute("aria-label", /已停用$/);
    await choose(page, clips(page).first(), "启用");
    await expect(clips(page).first()).not.toHaveAttribute("data-off");
    await page.keyboard.press("Shift+E");
    await expect(clips(page).first()).toHaveAttribute("data-off", "true");
    await page.keyboard.press("Control+z");
    await expect(clips(page).first()).not.toHaveAttribute("data-off");
  });

  test("links several, and takes them apart", async ({ page }) => {
    await newAsset(page, "纯色片段");
    await stage(page).focus();
    await page.keyboard.press("Control+a");
    await choose(page, clips(page).first(), "联动");
    await expect(clips(page).first()).toHaveAttribute("data-linked", "");
    await choose(page, clips(page).first(), "取消联动");
    await expect(clips(page).first()).not.toHaveAttribute("data-linked");
  });

  test("shows its properties, and on a locked track only what does not change it", async ({
    page,
  }) => {
    await choose(page, clips(page).first(), "属性");
    await expect(content(page, "properties")).toBeVisible();
    await rightClick(page, header(page, "视频 1"));
    await item(page, "锁定").click();
    await rightClick(page, clips(page).first());
    expect(await labelsIn(page)).toEqual([
      ["让 AI 改…", "加入聊天"],
      ["复制"],
      ["解锁轨道"],
      ["属性"],
    ]);
    await item(page, "解锁轨道").click();
    await rightClick(page, clips(page).first());
    await expect(item(page, "删除")).toBeVisible();
  });

  test("opens with the keyboard, on what is selected, and is walked through to the end", async ({
    page,
  }) => {
    await page.keyboard.press("Control+a");
    for (const key of ["Shift+F10", "ContextMenu"]) {
      await stage(page).focus();
      await page.keyboard.press(key);
      const menu = page.getByRole("menu", { name: "时间轴片段" });
      await expect(menu).toBeVisible();
      const items = menu.locator('[role^="menuitem"]');
      const count = await items.count();
      expect(count).toBeGreaterThan(5);
      for (let index = 0; index < count; index++) {
        await expect(items.nth(index)).toBeFocused();
        await page.keyboard.press("ArrowDown");
      }
      await expect(items.first()).toBeFocused();
      // On the clip, not in the corner of the window.
      const at = await boxOf(menu);
      const clip = await boxOf(clips(page).first());
      expect(at.x).toBeGreaterThan(clip.x);
      expect(at.x).toBeLessThan(clip.x + clip.width);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("menu")).toHaveCount(0);
      await expect(stage(page)).toBeFocused();
    }
    await page.keyboard.press("Shift+F10");
    for (let step = 0; step < 4; step++) await page.keyboard.press("ArrowDown");
    await expect(item(page, "删除")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(clips(page)).toHaveCount(0);
  });
});

test.describe("the menus of places", () => {
  test("the ruler sets in, out, a marker, a section and the end right there", async ({ page }) => {
    const openAt = async (seconds: number) => {
      const { x, y } = await placeAt(page, seconds, "ruler");
      await page.mouse.click(x, y, { button: "right" });
      await expect(page.getByRole("menu", { name: "标尺" })).toBeVisible();
    };
    const slider = (name: string) => panel(page).getByRole("slider", { name });
    const near = async (value: Promise<string | null>, frame: number) =>
      expect(Math.abs(Number(await value) - frame)).toBeLessThanOrEqual(1);
    await openAt(1);
    await expect(item(page, "清除入点和出点")).toHaveCount(0);
    await item(page, "入点设在这里").click();
    await near(slider("入点").getAttribute("aria-valuenow"), 30);
    await openAt(3);
    await item(page, "出点设在这里").click();
    await near(slider("出点").getAttribute("aria-valuenow"), 90);
    await openAt(6);
    await item(page, "清除入点和出点").click();
    await expect(slider("入点")).toHaveCount(0);
    await openAt(2);
    await item(page, "在这里添加标记").click();
    await near(markers(page).first().getAttribute("data-frame"), 60);
    await page.keyboard.press("Escape");
    await openAt(4);
    await item(page, "在这里分段").click();
    await expect(panel(page).getByRole("separator", { name: /段/ })).toHaveCount(1);
    await openAt(7);
    await item(page, "时间轴在这里结束").click();
    await near(slider("播放头").getAttribute("aria-valuemax"), 210);
    // In front of what is on it there is no such thing.
    await openAt(3);
    await expect(item(page, "时间轴在这里结束")).toHaveCount(0);
  });

  test("a gap closes, and an empty place takes a scene, a colour, a marker and what was copied", async ({
    page,
  }) => {
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Control+c");
    const openAt = async (seconds: number) => {
      const { x, y } = await placeAt(page, seconds, "lane");
      await page.mouse.click(x, y, { button: "right" });
      await expect(page.getByRole("menu", { name: "空白处" })).toBeVisible();
    };
    await openAt(7);
    await expect(item(page, "波纹删除空隙")).toHaveCount(0);
    await item(page, "粘贴到这里").click();
    await expect(clips(page)).toHaveCount(2);
    await openAt(6);
    await expect(item(page, "波纹删除空隙")).toContainText("Shift+");
    await item(page, "波纹删除空隙").click();
    await expect.poll(async () => (await spanOf(clips(page).nth(1)))[0]).toBe("0:05/00");
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+z");
    await expect(clips(page)).toHaveCount(1);
    await openAt(6);
    await item(page, "新建纯色片段").click();
    await expect(clips(page)).toHaveCount(2);
    await page.keyboard.press("Control+z");
    await openAt(6);
    await item(page, "新建场景").click();
    await pickScene(page, "空白");
    await expect(clips(page)).toHaveCount(2);
    await page.keyboard.press("Control+z");
    await openAt(6);
    await item(page, "在这里添加标记").click();
    await expect(markers(page)).toHaveCount(1);
  });

  test("a track of sound takes a sound, and under the tracks there are new ones", async ({
    page,
  }) => {
    const lane = async (name: string) => {
      const at = await boxOf(header(page, name));
      const { x } = await placeAt(page, 6, "lane");
      await page.mouse.click(x, at.y + at.height / 2, { button: "right" });
    };
    await lane("音频 1");
    await item(page, "新建声音").click();
    await expect(clips(page)).toHaveCount(2);
    for (const [name, made] of [
      ["添加视频轨道", "视频 2"],
      ["添加音频轨道", "音频 2"],
      ["添加字幕轨道", "字幕 1"],
    ] as const) {
      const area = await boxOf(stage(page));
      await page.mouse.click(area.x + area.width / 2, area.y + area.height - 4, {
        button: "right",
      });
      await item(page, name).click();
      await expect(header(page, made)).toBeVisible();
      await stage(page).focus();
      await page.keyboard.press("Control+z");
      await expect(header(page, made)).toHaveCount(0);
    }
  });
});

test.describe("the menu of the header of a track", () => {
  test("switches it, moves it and adds others next to it", async ({ page }) => {
    const pick = async (track: string, name: string) => {
      await header(page, track).click({ button: "right" });
      await item(page, name).click();
    };
    const pressed = (name: string) => panel(page).getByRole("button", { name });
    await pick("视频 1", "隐藏");
    await expect(pressed("隐藏 视频 1")).toHaveAttribute("aria-pressed", "true");
    await header(page, "视频 1").click({ button: "right" });
    await expect(item(page, "隐藏")).toHaveAttribute("aria-checked", "true");
    await item(page, "隐藏").click();
    await pick("音频 1", "静音");
    await expect(pressed("静音 音频 1")).toHaveAttribute("aria-pressed", "true");
    await pick("音频 1", "独奏");
    await expect(pressed("独奏 音频 1")).toHaveAttribute("aria-pressed", "true");
    await pick("视频 1", "在上面添加轨道");
    await expect(header(page, "视频 2")).toBeVisible();
    await header(page, "视频 2").click({ button: "right" });
    await expect(item(page, "上移轨道")).toHaveCount(0);
    await item(page, "下移轨道").click();
    await expect(clips(page).first()).toHaveAttribute("aria-label", /视频 2/);
    await pick("视频 2", "下移轨道");
    await expect(clips(page).first()).toHaveAttribute("aria-label", /视频 1/);
    await pick("视频 1", "上移轨道");
    await pick("视频 1", "在下面添加轨道");
    await expect(header(page, "视频 3")).toBeVisible();
  });

  test("opens with the keyboard from any of its buttons", async ({ page }) => {
    await panel(page).getByRole("button", { name: "锁定 视频 1" }).focus();
    await page.keyboard.press("Shift+F10");
    await expect(page.getByRole("menu", { name: "视频 1" })).toBeVisible();
    // Past the two for AI.
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await expect(item(page, "重命名轨道")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(panel(page).getByRole("textbox", { name: "轨道名称" })).toBeFocused();
  });
});

test("a marker is opened, gone to and removed from its menu", async ({ page }) => {
  await page.keyboard.press("Home");
  await page.keyboard.press("KeyM");
  await page.keyboard.press("End");
  const marker = async () => {
    await expect(markers(page)).toHaveCount(1);
    const box = await boxOf(markers(page).first());
    const area = await boxOf(stage(page));
    await page.mouse.click(box.x + 1, area.y + 20, { button: "right" });
    await expect(page.getByRole("menu", { name: "标记" })).toBeVisible();
  };
  await marker();
  await item(page, "跳到这里").click();
  await expect(timeButton(page)).toHaveText("0:00/00");
  await marker();
  await expect(item(page, "跳到这里")).toHaveCount(0);
  await item(page, "编辑").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await marker();
  await item(page, "删除").click();
  await expect(markers(page)).toHaveCount(0);
});

test.describe("a double click", () => {
  test("opens the code of a scene and of a sound made by code", async ({ page }) => {
    for (const kind of ["场景", "代码生成的声音"] as const) {
      const before = await clips(page).count();
      await newAsset(page, kind);
      await expect(clips(page)).toHaveCount(before + 1);
      const made = clips(page).and(page.locator('[aria-selected="true"]')).first();
      const box = await boxOf(made);
      await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2 + 6);
      await expect(content(page, "code")).toBeVisible();
      await expect(content(page, "code")).toContainText(kind === "场景" ? "index.html" : ".js");
      await showTab(page, "timeline");
      // The menu does the same, and shows where it is among the assets.
      await rightClick(page, made);
      await item(page, "打开代码").click();
      await expect(content(page, "code")).toBeVisible();
      await rightClick(page, made);
      await item(page, "在素材里显示").click();
      await expect(content(page, "assets").getByRole("option", { selected: true })).toBeFocused();
    }
  });

  test("finds a video among the assets", async ({ page }) => {
    await showTab(page, "assets");
    const chooser = page.waitForEvent("filechooser");
    await content(page, "assets").getByRole("button", { name: "导入" }).click();
    await (
      await chooser
    ).setFiles({ name: "采访.mp4", mimeType: "video/mp4", buffer: readFileSync(VIDEO) });
    await resourcesIn(page, "assets").filter({ hasText: "采访" }).first().click();
    await expect(clips(page)).toHaveCount(3);
    // By its name: the scene that comes next goes on a track above it.
    const video = clips(page).and(page.locator('[aria-label^="采访.mp4，视频 1"]'));
    await expect(video).toHaveCount(1);
    // Something else is chosen among the assets by now.
    await newAsset(page, "场景");
    await showTab(page, "timeline");
    const box = await boxOf(video);
    await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2 + 6);
    const found = content(page, "assets").getByRole("option", { selected: true });
    await expect(found).toBeFocused();
    await expect(found).toContainText("采访");
    // Also out of a search that does not find it.
    const search = content(page, "assets").getByRole("searchbox", { name: "搜索素材" });
    await search.fill("场景");
    await expect(content(page, "assets").getByRole("option", { name: /采访/ })).toHaveCount(0);
    await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2 + 6);
    await expect(search).toHaveValue("");
    await expect(found).toBeFocused();
    await expect(found).toContainText("采访");
  });

  test("shows the properties of a colour", async ({ page }) => {
    const box = await boxOf(clips(page).first());
    await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2 + 6);
    await expect(content(page, "properties")).toBeVisible();
    await expect(clips(page).first()).toHaveAttribute("aria-selected", "true");
  });
});

test.describe("the tools that trim", () => {
  test("share a button that has the one used last", async ({ page }) => {
    const zone = panel(page).getByRole("group", { name: "工具", exact: true });
    const main = (name: string) => zone.getByRole("button", { name, exact: true });
    await main("波纹编辑工具").click();
    await expect(main("波纹编辑工具")).toHaveAttribute("aria-pressed", "true");
    await main("修剪工具").click();
    const menu = page.getByRole("menu", { name: "修剪工具" });
    await expect(menu.getByRole("menuitemradio")).toHaveText([
      /^波纹编辑工具/,
      /^滚动编辑工具/,
      /^滑移工具/,
      /^滑动工具/,
    ]);
    await expect(menu.getByRole("menuitemradio", { name: "滑移工具" })).toContainText("Y");
    await menu.getByRole("menuitemradio", { name: "滑移工具" }).click();
    await expect(main("滑移工具")).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("KeyV");
    await expect(main("滑移工具")).toHaveAttribute("aria-pressed", "false");
    // Its key puts another one there.
    await page.keyboard.press("KeyN");
    await expect(main("滚动编辑工具")).toHaveAttribute("aria-pressed", "true");
    // Holding the button shows them too, and letting go changes nothing.
    await page.keyboard.press("KeyV");
    await main("滚动编辑工具").hover();
    await page.mouse.down();
    await expect(menu).toBeVisible();
    await page.mouse.up();
    await expect(menu).toBeVisible();
    await expect(main("滚动编辑工具")).toHaveAttribute("aria-pressed", "false");
    await menu.getByRole("menuitemradio", { name: "滑动工具" }).click();
    await expect(main("滑动工具")).toHaveAttribute("aria-pressed", "true");
  });
});

test("the menu bar has the timeline on one screen, with the rest in menus by what they are about", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.locator("header").getByRole("button", { name: "时间轴", exact: true }).click();
  const menu = page.getByRole("menu", { name: "时间轴", exact: true });
  await expect(menu).toBeVisible();
  expect(await menu.evaluate((element) => element.scrollHeight <= element.clientHeight)).toBe(true);
  const inside = menu.locator('[aria-haspopup="menu"]');
  await expect(inside).toHaveText([
    "添加",
    "移动和滑动",
    "修剪、插入和变速",
    "工具",
    "缩放和跟随",
    "播放",
    "入点和出点",
    "标记和段落",
  ]);
  // The keys go in and out of them.
  await inside.first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(
    page.getByRole("menu", { name: "添加", exact: true }).getByRole("menuitem").first(),
  ).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(inside.first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  // A click on the open menu's button closes it.
  const button = page.locator("header").getByRole("button", { name: "时间轴", exact: true });
  await button.click();
  await button.click();
  await expect(page.getByRole("menu")).toHaveCount(0);
  const add = await openTimelineMenu(page, "添加");
  await add.getByRole("menuitem", { name: "新建场景" }).click();
  await pickScene(page, "空白");
  await expect(clips(page)).toHaveCount(2);
});

test("the time in the corner takes a time to go to", async ({ page }) => {
  await expect(timeButton(page)).toHaveText("0:05/00");
  await timeButton(page).click();
  const box = panel(page).getByRole("textbox", { name: "跳到时间" });
  await expect(box).toBeFocused();
  await box.fill("什么时候");
  await page.keyboard.press("Enter");
  await expect(box).toHaveAttribute("aria-invalid", "true");
  await box.fill("0:02/15");
  await page.keyboard.press("Enter");
  await expect(timeButton(page)).toHaveText("0:02/15");
  await expect(timeButton(page)).toBeFocused();
  await expect(tab(page, "timeline")).toBeVisible();
  await timeButton(page).click();
  await box.fill("0:04/00");
  await page.keyboard.press("Escape");
  await expect(timeButton(page)).toHaveText("0:02/15");
});
