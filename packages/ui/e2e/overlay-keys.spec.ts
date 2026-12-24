import type { Page } from "@playwright/test";
import { field, panel, placeImage } from "./property-helpers.ts";
import { content, devPageOnly, expect, showTab, test } from "./support.ts";
import { execute } from "./undo-support.ts";

/** Moving what is selected on the picture with Ctrl and the arrow keys. */

devPageOnly("window.aqState and window.aqExecute");

interface State {
  readonly timelines: Record<
    string,
    { readonly clips: Record<string, { readonly properties?: Record<string, unknown> }> }
  >;
}

const places = (page: Page) =>
  page.evaluate(() => {
    const { timelines } = (window as unknown as { aqState(): State }).aqState();
    return Object.values(timelines).flatMap(({ clips: all }) =>
      Object.values(all).map(({ properties }) => [
        properties?.["transform.x"] ?? 0,
        properties?.["transform.y"] ?? 0,
      ]),
    );
  });

test("moves by a pixel, or ten with Shift, from the timeline and the picture", async ({ page }) => {
  await placeImage(page);
  const [x, y] = [field(page, "位置 X"), field(page, "位置 Y")];
  const time = content(page, "timeline").getByRole("group", { name: "时间轴" });
  await time.focus();
  // The number goes along with the picture, before it is written once the keys rest.
  await x.evaluate((element) => {
    const input = element as HTMLInputElement;
    const { value } = input;
    const noted = window as unknown as { shownAfter: Promise<number> };
    noted.shownAfter = new Promise((resolve) => {
      const start = ({ timeStamp }: KeyboardEvent) => {
        const look = () => {
          if (input.value === value) requestAnimationFrame(look);
          else resolve(performance.now() - timeStamp);
        };
        look();
      };
      window.addEventListener("keydown", start, { once: true, capture: true });
    });
  });
  for (let count = 0; count < 3; count += 1) await page.keyboard.press("Control+ArrowRight");
  await page.keyboard.press("Control+Shift+ArrowUp");
  const shownAfter = await page.evaluate(
    () => (window as unknown as { shownAfter: Promise<number> }).shownAfter,
  );
  expect(shownAfter).toBeLessThan(1000);
  // One step once the keys rest.
  await expect(x).toHaveValue("3");
  await expect(y).toHaveValue("-10");
  await expect.poll(() => places(page)).toEqual([[3, -10]]);

  await content(page, "preview").getByLabel("预览画面上的手柄").focus();
  await page.keyboard.press("Control+ArrowDown");
  await page.keyboard.press("Control+ArrowDown");
  // Undo right after the keys takes back all of them, and only them.
  await page.keyboard.press("Control+z");
  await expect.poll(() => places(page)).toEqual([[3, -10]]);
  await page.keyboard.press("Control+z");
  await expect.poll(() => places(page)).toEqual([[0, 0]]);
});

test("leaves the keys to text that is being typed, and clips on locked tracks alone", async ({
  page,
}) => {
  await placeImage(page);
  await showTab(page, "chat");
  const box = content(page, "chat").getByRole("textbox").first();
  await box.fill("往左 挪一点");
  await page.keyboard.press("Control+ArrowLeft");
  await page.keyboard.type("再");
  await expect(box).not.toHaveText("往左 挪一点再");
  await showTab(page, "properties");
  await expect(panel(page)).toBeVisible();
  const track = await page.evaluate(() => {
    const { timelines } = (window as unknown as { aqState(): never }).aqState() as {
      timelines: Record<
        string,
        { tracks: Record<string, unknown>; clips: Record<string, { track: string }> }
      >;
    };
    return Object.values(Object.values(timelines)[0]?.clips ?? {})[0]?.track;
  });
  await execute(page, {
    type: "track.update",
    params: { timeline: "main", track, changes: { locked: true } },
  });
  await content(page, "timeline").getByRole("group", { name: "时间轴" }).focus();
  await page.keyboard.press("Control+ArrowRight");
  await page.waitForTimeout(1200);
  expect(await places(page)).toEqual([[0, 0]]);
});
