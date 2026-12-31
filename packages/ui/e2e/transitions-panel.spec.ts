import type { Locator, Page } from "@playwright/test";
import { TONE, importClips } from "./project-files.ts";
import {
  content,
  expect,
  findCompositor,
  tabScrolls,
  test,
  showTab,
  watchFor,
  watchForLights,
} from "./support.ts";

/**
 * The transitions tab, and what it puts on the timeline: dragged onto a clip or a cut, or clicked
 * with something selected; and what each transition has people set, in the properties. The
 * transitions of sound are in a tab of their own, the fades tab, which works the same.
 */

test.use({ withProject: false });

/** Screenshots to look at, in the output of each test. */
const shot = (name: string) => ({ path: test.info().outputPath(name) });

const panel = (page: Page) => content(page, "transitions");
const fadesPanel = (page: Page) => content(page, "fades");
const item = (page: Page, name: string) =>
  panel(page).getByRole("option", { name, exact: true }).first();
const fade = (page: Page, name: string) =>
  fadesPanel(page).getByRole("option", { name, exact: true }).first();
const clips = (page: Page) => content(page, "timeline").getByRole("option");
const properties = (page: Page) => content(page, "properties");

/** Red and green one after the other, blue after a gap. */
async function open(page: Page) {
  await importClips(page, 10, [
    { id: "a", name: "红", start: "0", duration: "3", source: { kind: "color", color: "#ff0000" } },
    { id: "b", name: "绿", start: "3", duration: "3", source: { kind: "color", color: "#00ff00" } },
    { id: "c", name: "蓝", start: "7", duration: "3", source: { kind: "color", color: "#0000ff" } },
  ]);
  await showTab(page, "transitions");
  await expect(panel(page)).toBeVisible();
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("not on screen");
  return box;
}

/** A place on a clip, as a share of it across, at the height of the clip. */
async function onClip(page: Page, index: number, share: number) {
  const box = await boxOf(clips(page).nth(index));
  return { x: box.x + box.width * share, y: box.y + box.height / 2 + 6 };
}

/** The top of a clip, where the blocks of its transitions are. */
async function onTop(page: Page, index: number, share: number) {
  const box = await boxOf(clips(page).nth(index));
  return { x: box.x + box.width * share, y: box.y + 8 };
}

/** Drags a transition from the tab to a place, and does `meanwhile` while it is over it. */
async function drag(
  page: Page,
  name: string,
  to: { x: number; y: number },
  meanwhile?: () => Promise<void>,
) {
  await item(page, name).scrollIntoViewIfNeeded();
  const from = await boxOf(item(page, name));
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2 + 10, { steps: 3 });
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.move(to.x + 1, to.y, { steps: 2 });
  await meanwhile?.();
  await page.mouse.up();
}

/**
 * What the timeline shows, down to the end of the clips: below them is where a notification can be
 * in front of it, and those go by themselves.
 */
async function timelineShot(page: Page) {
  const stage = await boxOf(content(page, "timeline").getByRole("group", { name: "时间轴" }));
  const row = await boxOf(clips(page).first());
  return page.screenshot({ clip: { ...stage, height: row.y + row.height - stage.y } });
}

/** Selects the transition at a place on the top of a clip, and says what the properties call it. */
async function chooseAt(page: Page, at: { x: number; y: number }) {
  await page.mouse.click(at.x, at.y);
}

test("lists the transitions by where they go, finds them, and groups them other ways", async ({
  page,
}) => {
  await open(page);
  const groups = panel(page).getByRole("group");
  await expect(groups.nth(0)).toHaveAccessibleName("衔接转场");
  await expect(groups.nth(1)).toHaveAccessibleName("入转场");
  await expect(groups.nth(2)).toHaveAccessibleName("出转场");
  // One of each kind: which way it goes and what color it has are what people set afterwards.
  // Only those of pictures: the fades tab has those of sound.
  const joins = ["叠化", "闪色", "模糊过渡", "推移", "滑动叠入", "推近拉远", "旋转缩放", "甩镜头"];
  joins.push("擦除", "形状展开", "百叶窗", "像素化", "故障", "漏光");
  await expect(groups.nth(0).getByRole("option")).toHaveText(joins);
  const enters = ["淡入", "闪入", "模糊进入", "滑入", "弹入", "推入", "擦入", "形状展开"];
  enters.push("百叶窗进入", "像素进入", "故障进入");
  await expect(groups.nth(1).getByRole("option")).toHaveText(enters);
  await expect(groups.nth(2).getByRole("option")).toHaveCount(11);
  // Within each, by what they do.
  for (const name of ["基础", "运动", "遮挡", "风格"]) {
    await expect(groups.nth(0).getByText(name, { exact: true })).toBeVisible();
  }
  await expect(groups).toHaveCount(3);
  await panel(page).screenshot(shot("transitions-panel.png"));

  // The fades next to them are those of sound, by what they do, and finds them the same way.
  await showTab(page, "fades");
  const fadeGroups = fadesPanel(page).getByRole("group");
  await expect(fadeGroups).toHaveCount(3);
  await expect(fadeGroups.nth(0)).toHaveAccessibleName("淡入");
  await expect(fadeGroups.nth(0).getByRole("option")).toHaveText(["淡入", "线性淡入"]);
  await expect(fadeGroups.nth(1)).toHaveAccessibleName("交叉淡化");
  await expect(fadeGroups.nth(1).getByRole("option")).toHaveText(["交叉淡化", "等增益交叉淡化"]);
  await expect(fadeGroups.nth(2)).toHaveAccessibleName("淡出");
  await expect(fadeGroups.nth(2).getByRole("option")).toHaveText(["淡出", "线性淡出"]);
  // Each with a picture of how loud each side goes.
  await expect(fade(page, "交叉淡化").locator("canvas")).toBeVisible();
  await fadesPanel(page).screenshot(shot("fades-panel.png"));
  const fadeSearch = fadesPanel(page).getByRole("searchbox", { name: "搜索声音淡化" });
  await fadeSearch.fill("交叉淡化");
  await expect(fadesPanel(page).getByRole("option")).toHaveCount(2);
  await fadeSearch.fill("推入");
  await expect(fadesPanel(page).getByRole("option")).toHaveCount(0);
  await fadeSearch.press("Escape");
  await showTab(page, "transitions");

  const search = panel(page).getByRole("searchbox", { name: "搜索转场" });
  await search.fill("推入");
  await expect(panel(page).getByRole("option")).toHaveCount(1);
  await expect(groups).toHaveCount(1);
  await search.fill("没有这种");
  await expect(panel(page).getByText("没有找到“没有这种”")).toBeVisible();
  await search.press("Escape");
  await expect(search).toHaveValue("");

  // How it shows is one menu, the same in every list of resources.
  const showAs = async (way: string) => {
    await panel(page).getByRole("button", { name: "显示方式" }).click();
    await page.getByRole("menuitemradio", { name: way }).click();
  };
  await showAs("不分组");
  await expect(groups).toHaveCount(1);
  await expect(groups.first()).toHaveAccessibleName("全部");
  await showAs("按标签分组");
  await expect(panel(page).getByRole("group", { name: "运动" })).toBeVisible();
  await expect(panel(page).getByRole("group", { name: "运动" }).getByRole("option")).toHaveCount(7);
  // The way it groups stays after a reload.
  await page.reload();
  await showTab(page, "transitions");
  await expect(panel(page).getByRole("group", { name: "运动" })).toBeVisible();
  await showAs("按类型分组");

  // Its menu has the way to its details, in the properties.
  await item(page, "淡入").click({ button: "right" });
  await expect(page.getByRole("menuitem")).toHaveText(["收藏", "详细信息"]);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
});

test("go where they are dropped, which lights up first, and nowhere else", async ({ page }) => {
  await open(page);
  const plain = await timelineShot(page);

  // The middle of a clip takes nothing, and shows nothing.
  const middle = await onClip(page, 2, 0.5);
  await drag(page, "推入", middle, async () => {
    expect((await timelineShot(page)).equals(plain)).toBe(true);
  });
  await expect(properties(page).getByRole("region", { name: /推/ })).toHaveCount(0);

  // The first third of a clip is where it comes in, which lights up while it is over it.
  const start = await onClip(page, 2, 0.15);
  await drag(page, "推入", start, async () => {
    await expect.poll(async () => (await timelineShot(page)).equals(plain)).toBe(false);
    await content(page, "timeline").screenshot(shot("transitions-drop-enter.png"));
  });
  await expect(properties(page).getByRole("region", { name: "推入" })).toBeVisible();
  await expect(properties(page).getByRole("textbox", { name: "时长" })).toHaveValue("0:00/15");

  // The last third is where it goes out.
  await drag(page, "推出", await onClip(page, 2, 0.9));
  await expect(properties(page).getByRole("region", { name: "推出" })).toBeVisible();

  // The cut between two clips that touch takes one between them.
  const cut = await boxOf(clips(page).nth(0));
  await drag(page, "叠化", { x: cut.x + cut.width - 1, y: cut.y + cut.height / 2 }, async () => {
    await content(page, "timeline").screenshot(shot("transitions-drop-join.png"));
  });
  await expect(properties(page).getByText("红 → 绿")).toBeVisible();
  await expect(properties(page).getByRole("region", { name: "叠化" })).toBeVisible();

  // Undo takes them away one at a time.
  await content(page, "timeline").getByRole("group", { name: "时间轴" }).focus();
  await page.keyboard.press("Control+z");
  await expect(properties(page).getByText("红 → 绿")).toHaveCount(0);
});

test("one selected clip takes one between two on the cut next to it", async ({ page }) => {
  await open(page);
  await page.mouse.click(...xy(await onClip(page, 0, 0.5)));
  await item(page, "叠化").click();
  await expect(panel(page).getByRole("status")).not.toHaveText(/衔接转场要拖到/);
  const seam = await onTop(page, 0, 1);
  await chooseAt(page, { x: seam.x - 2, y: seam.y });
  await expect(properties(page).getByRole("region", { name: "叠化" })).toBeVisible();
  await expect(properties(page).getByText("红 → 绿")).toBeVisible();
  await page.keyboard.press("Control+z");
  await expect(properties(page).getByRole("region", { name: "叠化" })).toHaveCount(0);
});

test("go on what is selected with a click: in at the start, out at the end, between two", async ({
  page,
}) => {
  await open(page);
  // One clip: one that comes in goes at its start, one that goes out at its end, right away.
  await page.mouse.click(...xy(await onClip(page, 2, 0.5)));
  await expect(panel(page).getByText(/点一个转场|前三分之一|也可以先选中/)).toHaveCount(0);
  // One between two clips is never greyed out: a click says how it goes, and does nothing.
  await expect(item(page, "叠化")).not.toHaveAttribute("aria-disabled");
  expect(await tabScrolls(page, "transitions")).toBe(false);
  await item(page, "叠化").click();
  await expect(panel(page).getByRole("status")).toHaveText(
    "衔接转场要拖到两段之间，或者先选中相邻的两段",
  );
  await expect(page.getByRole("menu")).toHaveCount(0);
  await panel(page).screenshot(shot("transitions-join-hint.png"));
  await item(page, "推入").click();
  await expect(page.getByRole("menu")).toHaveCount(0);
  await item(page, "推出").click();
  await chooseAt(page, await onTop(page, 2, 0.08));
  await expect(properties(page).getByRole("region", { name: "推入" })).toBeVisible();
  await chooseAt(page, await onTop(page, 2, 0.92));
  await expect(properties(page).getByRole("region", { name: "推出" })).toBeVisible();

  // Two clips next to each other selected: one between two goes between them.
  await page.mouse.click(...xy(await onClip(page, 0, 0.5)));
  await page.keyboard.down("Shift");
  await page.mouse.click(...xy(await onClip(page, 1, 0.5)));
  await page.keyboard.up("Shift");
  await item(page, "叠化").click();
  await chooseAt(page, await onTop(page, 0, 0.99));
  await expect(properties(page).getByText("红 → 绿")).toBeVisible();
  // A join is selected: only another join can take its place, and the others say so.
  const fadeIn = item(page, "淡入");
  await expect(fadeIn).toHaveAttribute("aria-disabled", "true");
  await fadeIn.hover();
  await expect(panel(page).getByRole("status")).toHaveText("选中的是衔接转场，只能换成衔接转场");
  await fadeIn.click({ force: true });
  await expect(properties(page).getByText("红 → 绿")).toBeVisible();
  await panel(page).screenshot(shot("transitions-greyed.png"));

  // Several clips: each gets it.
  await page.mouse.click(...xy(await onClip(page, 0, 0.5)));
  await page.keyboard.down("Shift");
  await page.mouse.click(...xy(await onClip(page, 1, 0.5)));
  await page.keyboard.up("Shift");
  await item(page, "闪入").click();
  // a has it at its start; b comes in by the join, so its start does not take one.
  await chooseAt(page, await onTop(page, 0, 0.08));
  await expect(properties(page).getByRole("region", { name: "闪入" })).toBeVisible();
});

test.describe("on sound", () => {
  const sound = { kind: "audio", media: { asset: TONE } };
  const color = (value: string) => ({ kind: "color", color: value });
  /**
   * Pictures a and b with their sound linked, at the same cut, and a picture and a sound of their
   * own after them.
   */
  async function openWithSound(page: Page) {
    await importClips(
      page,
      10,
      [
        { id: "a", name: "红", start: "0", duration: "3", source: color("#ff0000"), link: "la" },
        { id: "b", name: "绿", start: "3", duration: "3", source: color("#00ff00"), link: "lb" },
        { id: "c", name: "蓝", start: "7", duration: "3", source: color("#0000ff") },
      ],
      [
        {
          id: "sa",
          name: "人声一",
          start: "0",
          duration: "3",
          offset: "1",
          source: sound,
          link: "la",
        },
        {
          id: "sb",
          name: "人声二",
          start: "3",
          duration: "3",
          offset: "1",
          source: sound,
          link: "lb",
        },
        { id: "sc", name: "音乐", start: "7", duration: "3", offset: "1", source: sound },
      ],
    );
    await showTab(page, "fades");
    await expect(fadesPanel(page)).toBeVisible();
  }
  /** Drags a fade from its tab. */
  async function dragFade(page: Page, name: string, to: { x: number; y: number }) {
    await fade(page, name).scrollIntoViewIfNeeded();
    const from = await boxOf(fade(page, name));
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2 + 10, {
      steps: 3,
    });
    await page.mouse.move(to.x, to.y, { steps: 12 });
    await page.mouse.move(to.x + 1, to.y, { steps: 2 });
    await page.mouse.up();
  }
  const clip = (page: Page, name: string) =>
    content(page, "timeline").getByRole("option", { name: new RegExp(`^${name}，`) });
  async function on(page: Page, name: string, share: number, top = false) {
    const box = await boxOf(clip(page, name));
    return { x: box.x + box.width * share, y: top ? box.y + 8 : box.y + box.height / 2 + 6 };
  }

  test("go in, out and across as fades of sound, which say how long they are", async ({ page }) => {
    await openWithSound(page);
    // A fade in where it is dropped, as long as sound has it: 0.2 seconds, 6 frames.
    await dragFade(page, "淡入", await on(page, "音乐", 0.1));
    await expect(properties(page).getByRole("region", { name: "淡入" })).toBeVisible();
    await expect(properties(page).getByRole("textbox", { name: "时长" })).toHaveValue("0:00/06");
    await expect(properties(page).getByRole("status")).toHaveCount(0);
    await dragFade(page, "线性淡出", await on(page, "音乐", 0.9));
    await expect(properties(page).getByRole("region", { name: "线性淡出" })).toBeVisible();
    // A fade of sound does not go on pictures: nothing comes of it there.
    await dragFade(page, "淡入", await on(page, "蓝", 0.1));
    await expect(properties(page).getByRole("region", { name: "淡入" })).toHaveCount(0);
    // Clicked with pictures selected, it says where they are; it is not greyed out before.
    await page.mouse.click(...xy(await on(page, "蓝", 0.5)));
    await expect(fade(page, "淡入")).not.toHaveAttribute("aria-disabled");
    const shook = await watchFor(fadesPanel(page), "[data-shake]");
    const saidOfFades = await watchFor(fadesPanel(page), "[data-notice]");
    await fade(page, "淡入").click();
    await expect.poll(shook).toEqual(["淡入"]);
    await expect.poll(saidOfFades).toEqual(["声音淡化只能用在声音上，画面的转场在“转场”里"]);
    // And one of pictures, clicked with sound selected, the same the other way round.
    await page.mouse.click(...xy(await on(page, "音乐", 0.5)));
    await showTab(page, "transitions");
    await expect(item(page, "擦入")).not.toHaveAttribute("aria-disabled");
    const saidOfTransitions = await watchFor(panel(page), "[data-notice]");
    await item(page, "擦入").click();
    await expect
      .poll(saidOfTransitions)
      .toEqual(["转场只能用在画面上，声音的淡入淡出在“声音淡化”里"]);
    await showTab(page, "fades");
    // A cross-fade between the two sounds, and a longer one typed in.
    const cut = await boxOf(clip(page, "人声一"));
    await dragFade(page, "等增益交叉淡化", {
      x: cut.x + cut.width - 1,
      y: cut.y + cut.height / 2,
    });
    await expect(properties(page).getByText("人声一 → 人声二")).toBeVisible();
    await expect(properties(page).getByRole("region", { name: "等增益交叉淡化" })).toBeVisible();
    const length = properties(page).getByRole("textbox", { name: "时长" });
    await length.fill("0:00/15");
    await length.press("Enter");
    await expect(length).toHaveValue("0:00/15");
    // Another kind in its place, from the tab.
    await fade(page, "交叉淡化").click();
    await expect(properties(page).getByRole("region", { name: "交叉淡化" })).toBeVisible();
    await expect(properties(page).getByRole("status")).toHaveCount(0);
    await content(page, "timeline").screenshot(shot("sound-transitions.png"));
    // And it goes with Delete.
    await content(page, "timeline").getByRole("group", { name: "时间轴" }).focus();
    await page.keyboard.press("Delete");
    await expect(properties(page).getByText("人声一 → 人声二")).toHaveCount(0);
  });

  test("come along with a join of the pictures linked to them, and go with it in one undo", async ({
    page,
  }) => {
    await openWithSound(page);
    await showTab(page, "transitions");
    const cut = await boxOf(clip(page, "红"));
    await drag(page, "推移", { x: cut.x + cut.width - 1, y: cut.y + cut.height / 2 });
    await expect(properties(page).getByText("红 → 绿")).toBeVisible();
    // The sound under it cross-fades at the same cut.
    await page.mouse.click(...xy(await on(page, "人声一", 0.995, true)));
    await expect(properties(page).getByText("人声一 → 人声二")).toBeVisible();
    await expect(properties(page).getByRole("region", { name: "交叉淡化" })).toBeVisible();
    await content(page, "timeline").screenshot(shot("sound-linked-join.png"));
    // One undo takes both away.
    await content(page, "timeline").getByRole("group", { name: "时间轴" }).focus();
    await page.keyboard.press("Control+z");
    await page.mouse.click(...xy(await on(page, "人声一", 0.995, true)));
    await expect(properties(page).getByText("人声一 → 人声二")).toHaveCount(0);
    await page.mouse.click(...xy(await on(page, "红", 0.995, true)));
    await expect(properties(page).getByText("红 → 绿")).toHaveCount(0);
  });
});

test("keep what was used recently where it is until the tab is opened again", async ({ page }) => {
  await open(page);
  const recent = panel(page).getByRole("group", { name: "最近用过" });
  await page.mouse.click(...xy(await onClip(page, 2, 0.5)));
  // Nothing moves under the mouse while people use them: what they used shows the next time.
  await item(page, "擦入").click();
  await page.waitForTimeout(300);
  await expect(recent).toHaveCount(0);
  const again = async () => {
    await showTab(page, "effects");
    await expect(content(page, "effects")).toBeVisible();
    await showTab(page, "transitions");
  };
  await again();
  await expect(recent.getByRole("option")).toHaveText(["擦入"]);
  await panel(page)
    .getByRole("group", { name: "出转场" })
    .getByRole("option", { name: "推出" })
    .click();
  // In a row that is there already, what was not in it comes in at the front.
  await expect(recent.getByRole("option")).toHaveText(["推出", "擦入"]);
  // What is there stays where it is, under the mouse.
  await recent.getByRole("option", { name: "擦入" }).click();
  await page.waitForTimeout(300);
  await expect(recent.getByRole("option")).toHaveText(["推出", "擦入"]);

  // Opened again, it goes by what was used last.
  await again();
  await expect(recent.getByRole("option")).toHaveText(["擦入", "推出"]);
  // And after a reload as well.
  await recent.getByRole("option", { name: "推出" }).click();
  await expect(recent.getByRole("option")).toHaveText(["擦入", "推出"]);
  await page.reload();
  await showTab(page, "transitions");
  await expect(recent.getByRole("option")).toHaveText(["推出", "擦入"]);
});

test("say what a click did, light it up, and shake with the reason when it did nothing", async ({
  page,
}) => {
  await open(page);
  // Nothing selected: the transition shakes a little and says why.
  const shook = await watchFor(panel(page), "[data-shake]");
  const refused = await watchFor(panel(page), "[data-notice][data-failed]");
  await item(page, "擦入").click();
  await expect.poll(shook).toEqual(["擦入"]);
  await expect.poll(refused).toEqual(["先在时间轴上选中片段，或者把转场拖到片段上"]);
  // Two clips selected: on the start of each, which it says, and they light up.
  await page.mouse.click(...xy(await onClip(page, 0, 0.5)));
  await page.keyboard.down("Shift");
  await page.mouse.click(...xy(await onClip(page, 2, 0.5)));
  await page.keyboard.up("Shift");
  const said = await watchFor(panel(page), "[data-notice]:not([data-failed])");
  const litByTransition = await watchForLights(page);
  await item(page, "擦入").click();
  await expect(item(page, "擦入")).not.toHaveAttribute("data-shake");
  await expect.poll(said).toEqual(["擦入已加到 2 个片段的开头"]);
  await expect.poll(litByTransition).toEqual([0, 2]);
  await panel(page).screenshot(shot("transition-added.png"));
  await content(page, "timeline").screenshot(shot("transition-added-flash.png"));
  await item(page, "推出").click();
  await expect.poll(said).toContain("推出已加到 2 个片段的结尾");

  // Effects say it the same way.
  await showTab(page, "effects");
  const effects = content(page, "effects");
  const blur = effects.getByRole("option", { name: "模糊", exact: true }).first();
  const saidByEffects = await watchFor(effects, "[data-notice]");
  const litByEffect = await watchForLights(page);
  await blur.click();
  await expect.poll(saidByEffects).toEqual(["模糊已加到 2 个片段"]);
  await expect.poll(litByEffect).toEqual([0, 2]);
  await effects.screenshot(shot("effect-added.png"));
  // With nothing selected it shakes, and says why.
  const last = await boxOf(clips(page).nth(2));
  await page.mouse.click(last.x - last.width / 6, last.y + last.height / 2);
  const shookOfEffects = await watchFor(effects, "[data-shake]");
  await blur.click();
  await expect.poll(shookOfEffects).toEqual(["模糊"]);
  await expect.poll(saidByEffects).toContain("先在时间轴上选中片段，或者把效果拖到片段上");
});

test("take the place of one, as long as it was, and go with Delete or a button", async ({
  page,
}) => {
  await open(page);
  await drag(page, "淡入", await onClip(page, 2, 0.15));
  const duration = properties(page).getByRole("textbox", { name: "时长" });
  await duration.fill("1");
  await duration.press("Enter");
  await expect(duration).toHaveValue("0:01/00");

  // Selected, a click on another one of the same kind takes its place.
  await item(page, "擦入").click();
  await expect(properties(page).getByRole("region", { name: "擦入" })).toBeVisible();
  await expect(duration).toHaveValue("0:01/00");
  await expect(item(page, "擦入")).toHaveAttribute("aria-current", "true");

  // Dragged onto it, as well, with what the new one has at first.
  const direction = properties(page).getByRole("radiogroup", { name: "方向" });
  await direction.getByRole("radio", { name: "向下" }).click();
  await drag(page, "推入", await onTop(page, 2, 0.2));
  await expect(properties(page).getByRole("region", { name: "推入" })).toBeVisible();
  await expect(duration).toHaveValue("0:01/00");
  await expect(direction.getByRole("radio", { name: "向左" })).toHaveAttribute(
    "aria-checked",
    "true",
  );

  // Delete on the timeline, and back with undo.
  await chooseAt(page, await onTop(page, 2, 0.1));
  await page.keyboard.press("Delete");
  await expect(properties(page).getByRole("region", { name: "推入" })).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await chooseAt(page, await onTop(page, 2, 0.1));
  await expect(properties(page).getByRole("region", { name: "推入" })).toBeVisible();
  // The button in the properties.
  await properties(page).getByRole("button", { name: "删除转场" }).click();
  await expect(properties(page).getByRole("region", { name: "推入" })).toHaveCount(0);
});

test("have a menu, and a double click opens what people can set", async ({ page }) => {
  await open(page);
  const timeline = content(page, "timeline").getByRole("group", { name: "时间轴", exact: true });
  const region = properties(page).getByRole("region", { name: "推入" });
  const choice = (name: string) => page.getByRole("menu").getByText(name, { exact: true });
  const rightClick = async (at: { x: number; y: number }) => {
    await page.mouse.click(at.x, at.y, { button: "right" });
    await expect(page.getByRole("menu")).toBeVisible();
  };
  // At the edge of a clip.
  await drag(page, "推入", await onTop(page, 2, 0.2));
  await expect(region).toBeVisible();
  await timeline.focus();
  await page.keyboard.press("Escape");
  await expect(region).toHaveCount(0);
  const edge = await onTop(page, 2, 0.1);
  await page.mouse.dblclick(edge.x, edge.y);
  await expect(region).toBeVisible();
  await rightClick(edge);
  await choice("属性").click();
  await expect(region).toBeVisible();
  await rightClick(edge);
  await choice("删除转场").click();
  await expect(region).toHaveCount(0);
  // On the cut between two, where it can also go to either side.
  const joined = properties(page).getByText("红 → 绿");
  const green = await boxOf(clips(page).nth(1));
  await drag(page, "叠化", { x: green.x + 1, y: green.y + green.height / 2 });
  await expect(joined).toBeVisible();
  const cut = await onTop(page, 1, 0.02);
  await rightClick(cut);
  await expect(page.getByRole("menuitemradio")).toHaveCount(3);
  await expect(page.getByRole("menuitemradio", { checked: true })).toHaveCount(1);
  await page.keyboard.press("Escape");
  await timeline.focus();
  await page.keyboard.press("Escape");
  await expect(joined).toHaveCount(0);
  await page.mouse.dblclick(cut.x, cut.y);
  await expect(joined).toBeVisible();
  // The menu key is about it too, as it is selected.
  await timeline.focus();
  await page.keyboard.press("Shift+F10");
  await expect(page.getByRole("menuitemradio")).toHaveCount(3);
  await choice("删除转场").click();
  await expect(joined).toHaveCount(0);
});

test("work from the keyboard: arrows move, Enter puts one on", async ({ page }) => {
  await open(page);
  await page.mouse.click(...xy(await onClip(page, 2, 0.5)));
  const search = panel(page).getByRole("searchbox", { name: "搜索转场" });
  await search.focus();
  await page.keyboard.press("ArrowDown");
  await expect(item(page, "叠化")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(item(page, "闪色")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(item(page, "叠化")).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.press("Home");
  await expect(item(page, "叠化")).toBeFocused();
  // Those between two clips come first, and one clip is selected: down to those that come in.
  for (let left = 14; left > 0; left -= 1) await page.keyboard.press("ArrowRight");
  await expect(item(page, "淡入")).toBeFocused();
  await page.keyboard.press("Enter");
  await chooseAt(page, await onTop(page, 2, 0.08));
  await expect(properties(page).getByRole("region", { name: "淡入" })).toBeVisible();
});

/** The color of the timeline at a place on the page, as it is drawn. */
async function timelineColor(page: Page, x: number, y: number): Promise<readonly number[]> {
  return page.evaluate(
    ([left, top]) => {
      const canvas = document
        .elementsFromPoint(left, top)
        .find((element): element is HTMLCanvasElement => element instanceof HTMLCanvasElement);
      if (!canvas) return [];
      const box = canvas.getBoundingClientRect();
      const ratio = canvas.width / box.width;
      const data = canvas
        .getContext("2d")
        ?.getImageData((left - box.left) * ratio, (top - box.top) * ratio, 1, 1).data;
      return data ? [...data].slice(0, 3) : [];
    },
    [x, y] as const,
  );
}

test("draw the speed curve of each one on its clip, as fades have, joins as well", async ({
  page,
}) => {
  const gray = { kind: "color", color: "#a0a0a0" };
  // A curve that hardly moves at first, and then makes up for it.
  const late = [0.7, 0, 1, 0.5];
  await importClips(page, 10, [
    { id: "a", name: "一", start: "0", duration: "3", source: gray },
    { id: "b", name: "二", start: "3", duration: "3", source: gray },
    {
      id: "c",
      name: "三",
      start: "7",
      duration: "3",
      source: gray,
      enter: { type: "wipe", duration: "1" },
      exit: { type: "push", duration: "1", curve: late },
    },
  ]);
  await expect(clips(page)).toHaveCount(3);
  // A wipe between the first two, a second long.
  await showTab(page, "transitions");
  const cut = await boxOf(clips(page).nth(0));
  await drag(page, "擦除", { x: cut.x + cut.width - 1, y: cut.y + cut.height / 2 });
  const duration = properties(page).getByRole("textbox", { name: "时长" });
  await duration.fill("1");
  await duration.press("Enter");
  await expect(duration).toHaveValue("0:01/00");
  await content(page, "timeline").screenshot(shot("transition-curves.png"));
  const box = await boxOf(clips(page).nth(2));
  const second = box.width / 3;
  /** A place on the timeline by its time, at a share of the height of the clips from the bottom. */
  const at = (time: number, up: number) =>
    timelineColor(page, box.x + (time - 7) * second, box.y + box.height * (1 - up));
  const sum = (color: readonly number[]) => color.reduce((total, value) => total + value, 0);
  const plain = sum(await at(8.5, 0.4));
  expect(plain).toBeGreaterThan(400);
  const shaded = async (time: number, up: number) => sum(await at(time, up)) < plain * 0.8;

  // A wipe in: little of it in early on, which is shaded above the line, most of it late.
  expect(await shaded(7.1, 0.4)).toBe(true);
  expect(await shaded(7.9, 0.4)).toBe(false);
  // A push out along its curve: half way it has hardly started, so most of the clip still shows.
  expect(await shaded(9.5, 0.6)).toBe(false);
  expect(await shaded(9.9, 0.6)).toBe(true);
  // A wipe between two clips goes the way the one it brings in does.
  expect(await shaded(2.6, 0.4)).toBe(true);
  expect(await shaded(3.4, 0.4)).toBe(false);
});

/** The color of the picture at a place, as shares of its width and height. */
async function pixelAt(page: Page, across: number, down: number): Promise<readonly number[]> {
  const frame = await findCompositor(page);
  const read = frame?.evaluate(
    ([x, y]) => {
      const canvas = document.querySelector("canvas");
      const context = canvas?.getContext("2d");
      if (!canvas || !context) return [];
      const data = context.getImageData(canvas.width * x, canvas.height * y, 1, 1).data;
      return [...data].slice(0, 3);
    },
    [across, down] as const,
  );
  return (await read?.catch(() => [])) ?? [];
}

async function goTo(page: Page, time: string): Promise<void> {
  await page.getByRole("contentinfo").getByRole("button", { name: "当前时间和总时长" }).click();
  await page.getByRole("textbox", { name: "当前时间" }).fill(time);
  await page.keyboard.press("Enter");
}

const near = (color: readonly number[], wanted: readonly number[]) =>
  color.length === 3 && color.every((value, index) => Math.abs(value - (wanted[index] ?? 0)) < 40);

test("have what they say people can set, without keys, which the picture shows", async ({
  page,
}) => {
  await open(page);
  // Blue comes in after a gap, so before it there is black.
  await page.mouse.click(...xy(await onClip(page, 2, 0.5)));
  await item(page, "擦入").click();
  await chooseAt(page, await onTop(page, 2, 0.05));
  const region = properties(page).getByRole("region", { name: "擦入" });
  await expect(region).toBeVisible();
  const direction = region.getByRole("radiogroup", { name: "方向" });
  await expect(direction.getByRole("radio")).toHaveText(["向左", "向右", "向上", "向下"]);
  await expect(direction.getByRole("radio", { name: "向右" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(region.getByRole("group", { name: "柔边" })).toBeVisible();
  // None of them has a button for keys.
  await expect(region.getByRole("button", { name: /关键帧/ })).toHaveCount(0);

  // Half way in, the edge going right has the blue on the left, and black still on the right.
  await goTo(page, "0:07/08");
  await expect.poll(async () => near(await pixelAt(page, 0.1, 0.5), [0, 0, 255])).toBe(true);
  await expect.poll(async () => near(await pixelAt(page, 0.9, 0.5), [0, 0, 0])).toBe(true);
  await direction.getByRole("radio", { name: "向左" }).click();
  await expect(direction.getByRole("radio", { name: "向左" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect.poll(async () => near(await pixelAt(page, 0.1, 0.5), [0, 0, 0])).toBe(true);
  await expect.poll(async () => near(await pixelAt(page, 0.9, 0.5), [0, 0, 255])).toBe(true);
  await region.screenshot(shot("transition-properties.png"));
  // One step, which undo takes back.
  await content(page, "timeline").getByRole("group", { name: "时间轴" }).focus();
  await page.keyboard.press("Control+z");
  await expect.poll(async () => near(await pixelAt(page, 0.1, 0.5), [0, 0, 255])).toBe(true);

  // The color of a dip: black at first, white once it is set.
  await page.mouse.click(...xy(await onClip(page, 2, 0.5)));
  await item(page, "闪出").click();
  await chooseAt(page, await onTop(page, 2, 0.97));
  const dip = properties(page).getByRole("region", { name: "闪出" });
  await expect(dip).toBeVisible();
  await goTo(page, "0:09/28");
  await expect.poll(async () => near(await pixelAt(page, 0.5, 0.5), [0, 0, 30])).toBe(true);
  const color = dip.getByRole("group", { name: "颜色" }).getByRole("textbox", { name: "颜色" });
  await color.fill("#ffffff");
  await color.press("Enter");
  await expect.poll(async () => near(await pixelAt(page, 0.5, 0.5), [225, 225, 255])).toBe(true);
  await expect(dip.getByRole("group", { name: "闪的时长占比" })).toBeVisible();
  await dip.screenshot(shot("transition-dip-properties.png"));
});

const xy = ({ x, y }: { x: number; y: number }) => [x, y] as const;
