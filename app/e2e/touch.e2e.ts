import { expect, type Page, test } from "@playwright/test";
import { App } from "./page.js";

async function swipe(page: Page, from: [number, number], to: [number, number]): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd", t = 0) => cdp.send("Input.dispatchTouchEvent", {
    type, touchPoints: type === "touchEnd" ? [] : [{ x: from[0] + (to[0] - from[0]) * t, y: from[1] + (to[1] - from[1]) * t }],
  });
  await send("touchStart");
  for (let i = 1; i <= 8; i++) await send("touchMove", i / 8);
  await send("touchEnd");
}

test("by finger: add, link with the button, move to another lane, nothing wider than the screen", async ({ page }) => {
  const app = new App(page);
  const show = (t: string) => app.label(t).scrollIntoViewIfNeeded();
  const tap = async (t: string) => {
    await show(t);
    await page.touchscreen.tap(...(await app.centre(t)));
  };
  // Two touches at one spot within half a second are a double tap, which renames. People are slower than this test.
  const pause = () => page.waitForTimeout(600);
  await page.goto("/");
  const press = (name: string) => page.getByRole("button", { name, exact: true }).tap();
  const links = async () => (await app.text()).split("-->").length - 1;

  const before = await links();
  await tap("Book the days");
  await press("+ Step");
  expect(await app.laneOf("New step")).toBe("HR");
  expect(await links()).toBe(before + 1);

  await tap("Ask for leave");
  await press("Link");
  await pause();
  await tap("Read the reason");
  expect(await links()).toBe(before + 2);

  await pause();
  await show("Ask for leave");
  await show("Approved?");
  const [x, y] = await app.centre("Ask for leave");
  await swipe(page, [x, y], [x, (await app.centre("Approved?"))[1]]);
  expect(await app.laneOf("Ask for leave")).toBe("Manager");

  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  app.clean();
});

test("a finger on an empty part of a lane scrolls the drawing and changes nothing; a tap picks the lane", async ({ page }) => {
  const app = new App(page);
  await page.goto("/");
  const canvas = page.locator(".wf-canvas");
  await app.label("Approved?").scrollIntoViewIfNeeded();
  await canvas.evaluate((e) => e.scrollTo(0, 0));
  const before = await app.text();
  const [x] = await app.centre("Ask for leave");
  const [, y] = await app.centre("Approved?");
  await swipe(page, [x, y], [x - 120, y]);
  expect(await canvas.evaluate((e) => e.scrollLeft)).toBeGreaterThan(50);
  expect(await app.text()).toBe(before);
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeDisabled();

  await canvas.evaluate((e) => e.scrollTo(0, 0));
  await page.touchscreen.tap(x, y);
  await page.getByRole("button", { name: "+ Step", exact: true }).tap();
  expect(await app.laneOf("New step")).toBe("Manager");
  app.clean();
});
