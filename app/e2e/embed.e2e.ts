import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import type { WorkflowCanvas } from "../lib/canvas.js";
import { App } from "./page.js";

// The packaged files, in a page with ade-terminal's content security policy.
const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:";
const HTML = '<!doctype html><link rel="stylesheet" href="/embed/canvas.css"><div id="host" style="height:700px"></div>';
const FLOW = 'flowchart LR\n  %% kept until the first change\n  a(["Start"]) --> b["Pay"]\n';

type Embed = { canvas: WorkflowCanvas; changes: string[]; mount(text: string): void; then?(text: string): void };
type Win = Window & { embed: Embed };

async function open(page: Page, text: string): Promise<App> {
  await page.route("**/embed/**", (route) => {
    const name = new URL(route.request().url()).pathname.split("/").pop()!;
    if (!name) return route.fulfill({ contentType: "text/html", body: HTML, headers: { "content-security-policy": CSP } });
    return route.fulfill({
      contentType: name.endsWith(".css") ? "text/css" : "text/javascript",
      body: readFileSync(new URL(`../../dist/canvas/${name}`, import.meta.url)),
    });
  });
  const app = new App(page);
  await page.goto("/embed/");
  await page.evaluate(async (first) => {
    const lib = (await import("/embed/canvas.js" as string)) as typeof import("../lib/canvas.js");
    const embed: Embed = {
      canvas: undefined!, changes: [],
      mount(next) { this.canvas = lib.mountCanvas(document.getElementById("host")!, { text: next, onChange: (t) => { this.changes.push(t); this.then?.(t); } }); },
    };
    (window as unknown as Win).embed = embed;
    embed.mount(first);
  }, text);
  return app;
}
const changes = (page: Page) => page.evaluate(() => (window as unknown as Win).embed.changes);

test("drawing text changes nothing; an edit gives the whole new text", async ({ page }) => {
  const app = await open(page, FLOW);
  await expect(app.label("Pay")).toBeVisible();
  await app.pick("Pay");
  expect(await changes(page)).toEqual([]);
  await app.press("+ End");
  const last = (await changes(page)).at(-1)!;
  expect(last).toContain('(["End"])');
  // Passed straight back, as an editor does: the undo history stays.
  await page.evaluate((t) => (window as unknown as Win).embed.canvas.setText(t), last);
  await app.press("Undo");
  expect((await changes(page)).at(-1)).not.toContain('"End"');
  app.clean();
});

test("drags a step and types a label", async ({ page }) => {
  const app = await open(page, 'flowchart LR\n  subgraph lane1["A"]\n    a["One"]\n  end\n  subgraph lane2["B"]\n    b["Two"]\n  end\n');
  const [x] = await app.centre("One");
  await app.drag(await app.centre("One"), [x, (await app.centre("Two"))[1]]);
  expect((await changes(page)).at(-1)!.split("lane2")[1]).toContain('"One"');
  await app.pick("Two");
  await app.name("Three");
  expect((await changes(page)).at(-1)).toContain('"Three"');
  app.clean();
});

test("a label still being typed is kept by commit and by destroy; another canvas can follow", async ({ page }) => {
  const app = await open(page, FLOW);
  const type = async (label: string, text: string) => {
    await app.pick(label);
    await app.press("Rename");
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type(text);
  };
  await type("Pay", "Pay now");
  await page.evaluate(() => (window as unknown as Win).embed.canvas.commit());
  expect((await changes(page)).at(-1)).toContain('"Pay now"');
  await type("Pay now", "Pay later");
  await page.evaluate(() => (window as unknown as Win).embed.canvas.destroy());
  const all = await changes(page);
  expect(all.at(-1)).toContain('"Pay later"');
  expect(await page.locator("#host").innerHTML()).toBe("");
  await page.mouse.click(200, 200);
  await page.keyboard.press("Delete");
  expect(await changes(page)).toEqual(all);
  await page.evaluate((t) => (window as unknown as Win).embed.mount(t), all.at(-1)!);
  await expect(app.label("Pay later")).toBeVisible();
  app.clean();
});

test("text that cannot be drawn shows why and cannot be edited", async ({ page }) => {
  const app = await open(page, FLOW);
  const error = await page.evaluate(() => (window as unknown as Win).embed.canvas.setText("flowchart LR\nA -->"));
  expect(error).toMatchObject({ line: 2 });
  await expect(page.getByRole("alert")).toContainText("(line 2)");
  await expect(page.locator(".wf-canvas")).toBeHidden();
  await expect(page.getByRole("button", { name: "+ Step", exact: true })).toBeHidden();
  await page.evaluate((t) => (window as unknown as Win).embed.canvas.setText(t), FLOW);
  await expect(app.label("Pay")).toBeVisible();
  await expect(page.getByRole("alert")).toBeHidden();
  expect(await changes(page)).toEqual([]);
  app.clean();
});

test("follows the page's colours while open, and keeps the undo history", async ({ page }) => {
  const app = await open(page, FLOW);
  await app.pick("Pay");
  await app.press("+ Step");
  const fills = () => page.locator(".wf-canvas svg rect").evaluateAll((all) => all.map((r) => getComputedStyle(r).fill));
  expect(await fills()).toContain("rgb(255, 246, 242)");
  await page.evaluate(() => document.body.style.setProperty("--wf-step", "#102030"));
  expect(await fills()).toContain("rgb(16, 32, 48)");
  expect(await fills()).not.toContain("rgb(255, 246, 242)");
  await app.press("Undo");
  expect(await fills()).not.toContain("rgb(255, 246, 242)");
  app.clean();
});

test("text that cannot be drawn ends a label edit without writing the old drawing", async ({ page }) => {
  const app = await open(page, FLOW);
  for (const end of ["commit", "destroy"] as const) {
    await page.evaluate((t) => (window as unknown as Win).embed.canvas.setText(t), FLOW);
    await app.pick("Pay");
    await app.press("Rename");
    await page.keyboard.type("Typing");
    await page.evaluate((how) => {
      const { canvas } = (window as unknown as Win).embed;
      canvas.setText("flowchart LR\nA -->");
      canvas[how]();
    }, end);
    expect(await changes(page)).toEqual([]);
  }
  app.clean();
});

test("a change passed back with Windows line ends keeps the undo history", async ({ page }) => {
  const app = await open(page, FLOW);
  await app.press("+ Step");
  await page.evaluate(() => {
    const { canvas, changes } = (window as unknown as Win).embed;
    canvas.setText(changes.at(-1)!.replace(/\n/g, "\r\n"));
  });
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeEnabled();
  app.clean();
});

test("an empty file, and a drawing with everything deleted, can be drawn on", async ({ page }) => {
  const app = await open(page, "\n");
  await expect(page.getByRole("alert")).toBeHidden();
  await app.press("+ Step");
  await app.press("Delete");
  const empty = (await changes(page)).at(-1)!;
  expect(empty).toBe("flowchart LR\n");
  const error = await page.evaluate((t) => {
    const { canvas } = (window as unknown as Win).embed;
    canvas.setText("flowchart LR\nA");
    return canvas.setText(t);
  }, empty);
  expect(error).toBeUndefined();
  await app.press("+ Step");
  app.clean();
});

test("the canvas keeps its shortcuts to itself, and is inert once destroyed", async ({ page }) => {
  const app = await open(page, FLOW);
  await page.evaluate(() => {
    const seen: string[] = ((window as unknown as { seen: string[] }).seen = []);
    document.addEventListener("keydown", (e) => seen.push(e.key));
  });
  await app.pick("Pay");
  await page.keyboard.press("Delete");
  await page.keyboard.press("ControlOrMeta+z");
  await page.keyboard.press("j");
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([expect.stringMatching(/Meta|Control/), "j"]);
  const before = await changes(page);
  await page.evaluate((t) => {
    const { canvas } = (window as unknown as Win).embed;
    canvas.destroy();
    canvas.destroy();
    canvas.commit();
    canvas.setText(t + "b --> c");
  }, FLOW);
  expect(await changes(page)).toEqual(before);
  app.clean();
});

test("text that cannot be drawn, arriving during a drag, is not overwritten when the drag ends", async ({ page }) => {
  const app = await open(page, FLOW);
  const [x, y] = await app.centre("Pay");
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 40, y + 40, { steps: 4 });
  await page.evaluate(() => (window as unknown as Win).embed.canvas.setText("flowchart LR\nA -->"));
  await page.mouse.move(x + 60, y + 60);
  await page.mouse.up();
  expect(await changes(page)).toEqual([]);
  app.clean();
});

test("a drawing past the size limit is not written, says so, and recovers with Undo", async ({ page }) => {
  const app = await open(page, "flowchart LR\n" + Array.from({ length: 500 }, (_, i) => `k${i}`).join("\n"));
  await app.press("+ Step");
  expect(await changes(page)).toEqual([]);
  await expect(page.getByRole("alert")).toContainText("More than 500 nodes");
  await app.press("Undo");
  await expect(page.getByRole("alert")).toBeHidden();
  expect(await changes(page)).toHaveLength(1);
  app.clean();
});

test("a shortcut with Command or Control that the canvas does not use reaches the page", async ({ page }) => {
  const app = await open(page, FLOW);
  await page.evaluate(() => {
    const seen: string[] = ((window as unknown as { seen: string[] }).seen = []);
    document.addEventListener("keydown", (e) => seen.push(e.key));
  });
  await app.pick("Pay");
  await page.keyboard.press("ControlOrMeta+Enter");
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toContain("Enter");
  expect(await changes(page)).toEqual([]);
  app.clean();
});

test("other text set from inside onChange is drawn after the edit, and no older drawing comes back", async ({ page }) => {
  const app = await open(page, FLOW);
  await page.evaluate(() => {
    const { embed } = window as unknown as Win;
    embed.then = (t) => void embed.canvas.setText(t.replace("Pay now", "Host text"));
  });
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  await app.pick("Pay");
  await app.name("Pay now");
  await expect(app.label("Host text")).toBeVisible();
  await expect(undo).toBeDisabled();
  expect(await changes(page)).toHaveLength(1);
  await app.press("+ End");
  expect((await changes(page)).at(-1)).toMatch(/"Host text"[^]*"End"/);
  // The same from an Undo.
  await page.evaluate(() => {
    const { embed } = window as unknown as Win;
    embed.then = (t) => void embed.canvas.setText(t.replace("Host text", "From undo"));
  });
  await undo.click();
  await expect(app.label("From undo")).toBeVisible();
  await expect(undo).toBeDisabled();
  await expect(page.getByRole("button", { name: "Redo", exact: true })).toBeDisabled();
  await app.pick("From undo");
  await app.press("Delete");
  expect((await changes(page)).at(-1)).not.toMatch(/Host text|From undo|"End"/);
  app.clean();
});

test("text that cannot be drawn, or destroy, from inside onChange ends the edit cleanly", async ({ page }) => {
  const app = await open(page, FLOW);
  await page.evaluate(() => {
    const { embed } = window as unknown as Win;
    embed.then = () => void embed.canvas.setText("flowchart LR\nA -->");
  });
  await app.press("+ Step");
  await expect(page.getByRole("alert")).toContainText("(line 2)");
  await page.evaluate((t) => {
    const { embed } = window as unknown as Win;
    embed.then = () => embed.canvas.destroy();
    embed.canvas.setText(t);
  }, FLOW);
  await expect(app.label("Pay")).toBeVisible();
  await app.press("+ Step");
  expect(await page.locator("#host").innerHTML()).toBe("");
  expect(await changes(page)).toHaveLength(2);
  app.clean();
});

test("a change passed back trimmed, or with a byte order mark, keeps the undo history", async ({ page }) => {
  const app = await open(page, FLOW);
  await page.evaluate(() => {
    const { embed } = window as unknown as Win;
    embed.then = (t) => void embed.canvas.setText("\uFEFF" + t.trimEnd());
  });
  await app.press("+ Step");
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeEnabled();
  app.clean();
});

test("Command+Enter and Control+Enter reach the page while a label is typed", async ({ page }) => {
  const app = await open(page, FLOW);
  await page.evaluate(() => {
    const seen: string[] = ((window as unknown as { seen: string[] }).seen = []);
    document.addEventListener("keydown", (e) => { if (e.key === "Enter") seen.push(e.metaKey ? "meta" : "control"); });
  });
  await app.pick("Pay");
  await app.press("Rename");
  await page.keyboard.press("Meta+Enter");
  await page.keyboard.press("Control+Enter");
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual(["meta", "control"]);
  app.clean();
});
