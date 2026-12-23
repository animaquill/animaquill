/**
 * People and a program outside of the editor change the same things at the same time: an AI tool that
 * writes the files of the project while people drag a keyframe, and two editors of different
 * addresses on one folder, which cannot tell each other whose turn it is to write.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Locator, type Page } from "@playwright/test";
import { dialog, drop, footer, projectOnDisk, text } from "./folder-support.ts";
import {
  animateBesideTimeline,
  content,
  editorReady,
  expect,
  needsDevPage,
  tab,
  test,
} from "./support.ts";

test.use({
  folders: true,
  withProject: false,
  launchOptions: { args: ["--enable-experimental-web-platform-features"] },
});

// Two editors at once, or one and what it writes: slow where many of them run next to each other.
test.describe.configure({ timeout: 180_000 });

const MAIN = "timelines/main/timeline.json";
const CLIP = "clip_title";
const X = "transform.x";

interface Keyed {
  readonly time: string;
  readonly value: number;
}
// The timeline as JSON, which is what a program outside of the editor changes.
type Json = any;

const read = (disk: string): Json => JSON.parse(text(disk, MAIN));
const clipIn = (document: Json) =>
  document.tracks.flatMap((track: Json) => track.clips).find(({ id }: Json) => id === CLIP);
const keysOn = (disk: string): readonly Keyed[] => clipIn(read(disk)).properties[X].keys;
const placesOn = (disk: string) => keysOn(disk).map(({ time, value }) => `${time}=${value}`);

/** What a program does that reads the file, changes it and writes it again. */
function outside(disk: string, change: (clip: Json) => void) {
  const document = read(disk);
  change(clipIn(document));
  writeFileSync(join(disk, MAIN), JSON.stringify(document, null, 2));
}

const execute = (page: Page, edit: object) =>
  page.evaluate(
    ([clip, given]) => {
      const { aqExecute } = window as unknown as { aqExecute: (call: unknown) => unknown };
      aqExecute({
        type: "property.edit",
        params: { timeline: "main", edits: [{ owner: { clip }, path: "transform.x", ...given }] },
      });
    },
    [CLIP, edit] as const,
  );
const setKey = (page: Page, time: string, value: number) =>
  execute(page, { op: "setKey", time, value });

/** Drops a project into an editor that just opened, and waits until all of it is there. */
async function openIn(page: Page, disk: string) {
  await editorReady(page);
  await drop(page, disk);
  await expect(dialog(page)).toContainText("这个项目含有脚本", { timeout: 60_000 });
  await dialog(page).getByRole("button", { name: "知道了，打开项目" }).click();
  await expect(tab(page, "preview")).toBeVisible({ timeout: 60_000 });
  await expect(footer(page).getByText("已保存")).toBeVisible({ timeout: 60_000 });
}

/** The example with three keys on where its title is. */
function keyedProject(): string {
  const disk = projectOnDisk();
  outside(disk, (clip) => {
    clip.properties = {
      ...clip.properties,
      [X]: {
        keys: [
          { time: "0.5", value: 0 },
          { time: "1.5", value: 100 },
          { time: "3", value: 300 },
        ],
      },
    };
  });
  return disk;
}

const centerOf = async (locator: Locator) => {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (!box) throw new Error("not on screen");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

test("a key that is dragged and another one an outside program changes meanwhile both come", async ({
  page,
}) => {
  const disk = keyedProject();
  await openIn(page, disk);
  await animateBesideTimeline(page);
  const panel = content(page, "keyframes");
  await panel.getByRole("button", { name: "展开 标题", exact: true }).click();
  await panel.getByRole("button", { name: "展开 位置", exact: true }).click();
  await panel.getByRole("button", { name: "显示全部" }).click();
  const keys = panel.getByRole("option", { name: /^位置 X，/ });
  await expect(keys).toHaveCount(3);
  await page.waitForTimeout(600);

  const from = await centerOf(keys.nth(1));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 20, from.y, { steps: 4 });
  // The key at 3 seconds gets another value, and there is a new one at 4.
  outside(disk, (clip) => {
    const { keys: all } = clip.properties[X];
    all[2].value = 777;
    all.push({ time: "4", value: 50 });
  });
  await expect(keys).toHaveCount(4, { timeout: 40_000 });
  await page.mouse.move(from.x + 40, from.y, { steps: 4 });
  await page.mouse.up();
  // What people drag is written as they let go; the program goes on meanwhile.
  await expect
    .poll(() => keysOn(disk).find(({ value }) => value === 100)?.time, { timeout: 40_000 })
    .not.toBe("1.5");
  outside(disk, (clip) => {
    clip.properties[X].keys[0].value = 5;
  });
  await expect(page.getByText("已并入")).toHaveCount(2, { timeout: 40_000 });

  await expect
    .poll(() => placesOn(disk).filter((key) => !key.endsWith("=100")), { timeout: 40_000 })
    .toEqual(["0.5=5", "3=777", "4=50"]);
  await expect.poll(() => keysOn(disk).find(({ value }) => value === 100)?.time).not.toBe("1.5");
  // Nobody lost anything, so nobody is asked anything.
  await expect(page.getByText("留了你的")).toHaveCount(0);
});

test("one key both changed says so by its name, and the other side is a press away", async ({
  page,
  devPage,
}) => {
  test.skip(!devPage, needsDevPage("window.aqExecute"));
  const disk = keyedProject();
  await openIn(page, disk);
  // Right after each other: the editor has not written its own yet.
  await setKey(page, "1.5", 111);
  outside(disk, (clip) => {
    clip.properties[X].keys[1].value = 222;
    clip.properties[X].keys.push({ time: "4", value: 50 });
  });
  await expect(page.getByText("片段「标题」的位置 X，外面也改了，留了你的。")).toBeVisible({
    timeout: 40_000,
  });
  await expect.poll(() => placesOn(disk)).toEqual(["0.5=0", "1.5=111", "3=300", "4=50"]);

  await page.getByRole("button", { name: "对比" }).click();
  const both = dialog(page).getByRole("region", { name: "片段「标题」的位置 X" });
  await expect(both).toContainText("的关键帧");
  const [mine, theirs] = ["你的", "外面的"].map((name) =>
    both.getByRole("button", { name: new RegExp(`^${name}`) }),
  ) as [Locator, Locator];
  await expect(mine).toHaveAttribute("aria-pressed", "true");
  await expect(theirs).toContainText("222");
  await theirs.click();
  await expect(theirs).toHaveAttribute("aria-pressed", "true");
  // Only that key goes, the one from outside stays either way.
  await expect.poll(() => placesOn(disk)).toEqual(["0.5=0", "1.5=222", "3=300", "4=50"]);
  await mine.click();
  await expect(mine).toHaveAttribute("aria-pressed", "true");
  await theirs.click();
  await dialog(page).getByRole("button", { name: "好" }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect.poll(() => placesOn(disk)).toEqual(["0.5=0", "1.5=222", "3=300", "4=50"]);
});

test("Ctrl+Z takes back what people did to a key, also after a program changed another one", async ({
  page,
  devPage,
}) => {
  test.skip(!devPage, needsDevPage("window.aqExecute"));
  const disk = keyedProject();
  await openIn(page, disk);
  await setKey(page, "1.5", 111);
  outside(disk, (clip) => {
    clip.properties[X].keys[2].value = 777;
  });
  await expect
    .poll(() => placesOn(disk), { timeout: 40_000 })
    .toEqual(["0.5=0", "1.5=111", "3=777"]);
  await expect(page.getByText("已并入")).toBeVisible({ timeout: 40_000 });
  await page.keyboard.press("Control+z");
  await expect
    .poll(() => placesOn(disk), { timeout: 40_000 })
    .toEqual(["0.5=0", "1.5=100", "3=777"]);
  await expect(page.getByText("这一步之后别人改过")).toHaveCount(0);
});

test("a key dragged both ways that a program changed too shows where it went", async ({
  page,
  devPage,
}) => {
  test.skip(!devPage, needsDevPage("window.aqExecute"));
  const disk = keyedProject();
  await openIn(page, disk);
  await execute(page, { op: "moveKey", moves: [{ from: "1.5", to: "2" }] });
  await setKey(page, "2", 150);
  outside(disk, (clip) => {
    clip.properties[X].keys[1].value = 222;
  });
  await expect(page.getByText("片段「标题」的位置 X，外面也改了，留了你的。")).toBeVisible({
    timeout: 40_000,
  });
  await page.getByRole("button", { name: "对比" }).click();
  const both = dialog(page).getByRole("region", { name: "片段「标题」的位置 X" });
  await expect(both.getByRole("button", { name: /^你的/ })).toContainText(/挪到 .+，150/);
  await both.getByRole("button", { name: /^外面的/ }).click();
  await expect.poll(() => placesOn(disk)).toEqual(["0.5=0", "1.5=222", "3=300"]);
});

test.describe("two editors of different addresses on one folder", () => {
  /** The same page at another address, which shares nothing in the browser with the first one. */
  const elsewhere = (page: Page) => page.url().replace(/\/\/localhost/, "//other.localhost");

  async function openBoth(page: Page, inOther?: Page): Promise<{ disk: string; other: Page }> {
    const disk = keyedProject();
    await openIn(page, disk);
    const other = inOther ?? (await page.context().newPage());
    const { origin } = new URL(inOther ? page.url() : elsewhere(page));
    await other.goto(`${origin}/`);
    await openIn(other, disk);
    return { disk, other };
  }

  /** What an editor has of the keys. */
  const keysIn = (page: Page) =>
    page.evaluate(
      ([clip, path]) => {
        const { aqState } = window as unknown as { aqState: () => Json };
        const { keys } = aqState().timelines.main.clips[clip].properties[path];
        return keys.map(({ time, value }: Keyed) => `${time}=${value}`) as string[];
      },
      [CLIP, X] as const,
    );

  /** The file has these and nobody writes it any more. */
  async function comesTo(disk: string, pages: readonly Page[], wanted: readonly string[]) {
    await expect.poll(() => placesOn(disk), { timeout: 40_000 }).toEqual(wanted);
    for (const each of pages)
      await expect.poll(() => keysIn(each), { timeout: 40_000 }).toEqual(wanted);
    const before = text(disk, MAIN);
    const seen = new Set<string>();
    for (let look = 0; look < 20; look += 1) {
      seen.add(text(disk, MAIN));
      await pages[0]?.waitForTimeout(200);
    }
    expect([...seen]).toEqual([before]);
  }

  test.beforeEach(({ devPage }) => {
    test.skip(!devPage, needsDevPage("window.aqExecute"));
  });

  test("take turns, and each has what the other one did", async ({ page }) => {
    const { disk, other } = await openBoth(page);
    const wanted = new Map(keysOn(disk).map(({ time, value }) => [time, value]));
    const inOrder = () =>
      [...wanted]
        .toSorted(([a], [b]) => Number(a) - Number(b))
        .map(([time, value]) => `${time}=${value}`);
    for (let round = 0; round < 4; round += 1) {
      const editor = round % 2 === 0 ? page : other;
      const time = String(4 + round / 2);
      await setKey(editor, time, round);
      wanted.set(time, round);
      await expect.poll(() => placesOn(disk), { timeout: 40_000 }).toEqual(inOrder());
      const reader = round % 2 === 0 ? other : page;
      await expect.poll(() => keysIn(reader), { timeout: 40_000 }).toEqual(inOrder());
    }
    await comesTo(disk, [page, other], inOrder());
  });

  test("at the same time lose nothing, and come to rest", async ({ page }) => {
    const { disk, other } = await openBoth(page);
    const wanted = ["0.5=0", "1.5=100", "3=300"];
    for (let round = 0; round < 6; round += 1) {
      const [mine, theirs] = [4 + round, 4.5 + round];
      await Promise.all([setKey(page, String(mine), round), setKey(other, String(theirs), -round)]);
      wanted.push(`${mine}=${round}`, `${theirs}=${-round || 0}`);
      // Now both within one wait before writing, now one while the other one writes.
      await page.waitForTimeout(round * 170);
    }
    await comesTo(disk, [page, other], wanted);
  });

  test("of two browsers, which have no lock in common, lose nothing either", async ({
    page,
    launchOptions,
  }) => {
    const second = await chromium.launch(launchOptions);
    try {
      const { disk, other } = await openBoth(page, await (await second.newContext()).newPage());
      const wanted = ["0.5=0", "1.5=100", "3=300"];
      for (let round = 0; round < 8; round += 1) {
        const [mine, theirs] = [4 + round, 4.5 + round];
        await Promise.all([
          setKey(page, String(mine), round),
          setKey(other, String(theirs), round + 0.5),
        ]);
        wanted.push(`${mine}=${round}`, `${theirs}=${round + 0.5}`);
        // Long enough that both start from the same file again, and write it at the same moment.
        await expect.poll(() => placesOn(disk), { timeout: 40_000 }).toEqual(wanted);
        for (const each of [page, other]) {
          await expect.poll(() => keysIn(each), { timeout: 40_000 }).toEqual(wanted);
          await expect(footer(each).getByText("已保存")).toBeVisible({ timeout: 40_000 });
        }
      }
      await comesTo(disk, [page, other], wanted);
    } finally {
      await second.close();
    }
  });

  test("one key at the same time: one of the two is there, in both, and it rests", async ({
    page,
  }) => {
    const { disk, other } = await openBoth(page);
    await Promise.all([setKey(page, "1.5", 1), setKey(other, "1.5", 2)]);
    await expect
      .poll(
        async () => {
          const [here, there] = await Promise.all([keysIn(page), keysIn(other)]);
          const file = placesOn(disk);
          const isOne = file[1] === "1.5=1" || file[1] === "1.5=2";
          return isOne && String(here) === String(there) && String(here) === String(file);
        },
        { timeout: 40_000 },
      )
      .toBe(true);
    await comesTo(disk, [page, other], placesOn(disk));
  });
});
