import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { App } from "./page.js";

const fixture = (name: string) => readFileSync(new URL(`../../test/fixtures/${name}`, import.meta.url), "utf8");

let app: App;
test.beforeEach(({ page }) => { app = new App(page); });
test.afterEach(() => app.clean());

test("opens on Leave request and shows the converter's own output", async () => {
  await app.open();
  for (const t of ["Employee", "Manager", "HR", "Start", "Approved?", "End"]) await expect(app.label(t)).toBeVisible();
  expect(await app.prompt()).toBe(fixture("workflow.prompt.md"));
});

test("builds a workflow from nothing: lanes, steps, decision, Start and End", async ({ page }) => {
  await app.open("New workflow");
  await app.pick("Person or team");
  await app.name("Buyer");
  await app.press("+ Lane");
  await app.name("Shop");
  await app.pick("Start");
  await app.press("+ Step");
  await app.name("Pay");
  await app.press("+ Decision");
  await app.name("Card ok?");
  await app.press("+ End");
  await page.getByLabel("Title").fill("Checkout");
  const text = await app.text();
  expect(text).toContain('title: "Checkout"');
  for (const l of ["Start", "Pay", "Card ok?", "End"]) expect(await app.laneOf(l)).toBe("Buyer");
  expect(text.match(/-->/g)).toHaveLength(3);
  expect(text).toContain('-->|"yes"|');
  const prompt = await app.prompt();
  expect(prompt).toContain('"Buyer" (`lane1`) does:');
  expect(prompt).toContain("does: no steps");
});

test("dragging a step into another lane changes who does it, and undo puts it back", async () => {
  await app.open();
  const before = await app.text();
  const [x] = await app.centre("Ask for leave");
  const [, y] = await app.centre("Approved?");
  await app.drag(await app.centre("Ask for leave"), [x, y]);
  expect(await app.laneOf("Ask for leave")).toBe("Manager");
  expect(await app.prompt()).toMatch(/"Manager" \(`lane2`\) does:.*"Ask for leave"/);
  await app.press("Undo");
  expect(await app.text()).toBe(before);
  await app.press("Redo");
  expect(await app.laneOf("Ask for leave")).toBe("Manager");
});

test("a step dropped on top of another step still joins that lane", async () => {
  await app.open();
  await app.drag(await app.centre("Ask for leave"), await app.centre("Approved?"));
  expect(await app.laneOf("Ask for leave")).toBe("Manager");
});

test("dragging from the arrow links two steps; the keyboard deletes and undoes", async ({ page }) => {
  await app.open();
  const before = await app.text();
  const [x, y] = await app.centre("Book the days");
  await page.mouse.move(x, y, { steps: 3 });
  const icon = page.locator('.wf-canvas image[*|href^="data:image/svg"], .wf-canvas img[src^="data:image/svg"]').first();
  const b = (await icon.boundingBox())!;
  await app.drag([b.x + 12, b.y + 12], await app.centre("Read the reason"));
  expect((await app.text()).split("-->").length).toBe(before.split("-->").length + 1);
  await app.press("Undo");
  await app.pick("Book the days");
  await page.keyboard.press("Delete");
  expect(await app.laneOf("Book the days")).toBe("not found");
  await page.keyboard.press("ControlOrMeta+z");
  expect(await app.text()).toBe(before);
});

test("lanes keep the order they are stacked in; deleting one removes its steps; undo restores", async ({ page }) => {
  await app.open();
  const before = await app.text();
  await app.pick("Manager");
  await page.keyboard.press("Delete");
  expect(await app.text()).not.toContain("Approved?");
  await app.press("Undo");
  expect(await app.text()).toBe(before);
});

test("Tidy up keeps the meaning and is one undo", async () => {
  await app.open();
  const before = await app.text();
  const [x, y] = await app.centre("Ask for leave");
  await app.drag([x, y], [x + 60, y + 25]);
  await app.press("Tidy up");
  expect(await app.text()).toBe(before);
  await app.press("Undo");
  await expect(app.label("Ask for leave")).toBeVisible();
  expect(await app.text()).toBe(before);
});

test("what is out of scope lands under Non-goals", async () => {
  await app.open();
  await app.press("+ Out of scope");
  await app.press("+ Step");
  await app.name("Payroll");
  expect(await app.laneOf("Payroll")).toBe("Out of scope");
  expect((await app.prompt()).split("## Non-goals")[1]!.split("## ")[0]).toContain("Payroll");
});

test("typed text draws; text that cannot be read stays in Type with its error", async ({ page }) => {
  await app.open();
  await app.press("Type");
  await page.locator("#source").fill("flowchart LR\n A[One] -->");
  await expect(page.locator("#status")).toHaveClass(/error/);
  await app.press("Draw");
  await expect(page.locator("#source")).toBeVisible();
  await page.locator("#source").fill("flowchart LR\n A[One] -->|go| B{Two?}");
  await app.press("Draw");
  await expect(app.label("Two?")).toBeVisible();
  expect(await app.text()).toBe("flowchart LR\n A[One] -->|go| B{Two?}"); // looking does not rewrite it
});

test("every fixture draws and writes back the same prompt", async ({ page }) => {
  await app.open();
  for (const name of ["order-submission.mmd", "workflow.mmd"]) {
    await app.press("Type");
    await page.locator("#source").fill(fixture(name));
    const before = await app.prompt();
    await app.press("Draw");
    await app.press("Tidy up"); // makes the canvas write its own text
    expect((await app.prompt()).split("## Source map")[0]).toBe(before.split("## Source map")[0]);
  }
});

test("a diagram at the converter's size limit still draws and edits", async ({ page }) => {
  await app.open();
  await app.press("Type");
  const links = Array.from({ length: 1000 }, (_, i) => `n${i % 500}-->n${(i * 7 + 1) % 500}`);
  // One input event, as a paste gives. fill() sends one or more per line, so it would convert the text 2,000 times.
  await page.locator("#source").evaluate((box: HTMLTextAreaElement, text) => {
    box.value = text;
    box.dispatchEvent(new Event("input", { bubbles: true }));
  }, "flowchart LR\n" + links.join("\n"));
  await app.press("Draw");
  await expect(app.label("n499")).toBeAttached();
  await app.press("+ Lane");
  expect(await app.text()).toContain("Person or team");
});

test("a label is text, never markup", async ({ page }) => {
  await app.open("New workflow");
  await app.pick("Start");
  await app.press("+ Step");
  await app.name("<img src=x onerror=window.hit=1>");
  expect(await app.text()).toContain("<img src=x onerror=window.hit=1>");
  expect(await page.evaluate(() => [(window as { hit?: number }).hit, document.querySelectorAll('img[src="x"]').length])).toEqual([undefined, 0]);
});

test("a reload keeps the drawing, and damaged saved text falls back to the example", async ({ page }) => {
  await app.open("Fix and retry");
  await app.pick("Merge");
  await app.name("Merge it");
  await page.reload();
  await expect(app.label("Merge it")).toBeVisible();
  await page.evaluate(() => localStorage.setItem("ade-diagram:workflow", "not a diagram"));
  await page.reload();
  await expect(app.label("Approved?")).toBeVisible();
});

test("calls nothing outside its own host", async ({ page }) => {
  const outside: string[] = [];
  page.on("request", (r) => { if (!/^(http:\/\/localhost:4179\/|data:|blob:)/.test(r.url())) outside.push(r.url()); });
  await app.open("Order submission");
  await app.pick("Pack and ship");
  await app.press("+ Step");
  expect(outside).toEqual([]);
});

test("a decision's yes and no are both readable", async () => {
  for (const name of ["Leave request", "Order submission", "Fix and retry"]) {
    await app.open(name);
    const [yes, no] = [(await app.label("yes").boundingBox())!, (await app.label("no").boundingBox())!];
    expect(Math.abs(yes.x - no.x) > yes.width || Math.abs(yes.y - no.y) > yes.height, name).toBe(true);
  }
});

test("an example opened from Type is drawn at the same size as from Draw", async () => {
  await app.open("Fix and retry");
  const width = async () => (await app.label("Merge").boundingBox())!.width;
  const before = await width();
  await app.press("Leave request");
  await app.press("Type");
  await app.press("Fix and retry");
  expect(await width()).toBeCloseTo(before, 1);
});
