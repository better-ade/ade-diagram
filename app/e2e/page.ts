import { expect, type Locator, type Page } from "@playwright/test";

export class App {
  readonly errors: string[] = [];
  constructor(readonly page: Page) {
    page.on("pageerror", (e) => this.errors.push(String(e)));
    page.on("console", (m) => { if (m.type() === "error") this.errors.push(m.text()); });
  }
  async open(example?: string): Promise<void> {
    await this.page.goto("/");
    if (example) await this.press(example);
  }
  press = (name: string) => this.page.getByRole("button", { name, exact: true }).click();
  label = (text: string): Locator => this.page.locator(".wf-canvas svg text", { hasText: new RegExp(`^\\s*${text.replace(/[?+]/g, "\\$&")}\\s*$`) }).first();
  text = () => this.page.locator("#source").inputValue();
  prompt = async () => (await this.page.locator("#prompt").textContent()) ?? "";
  async centre(text: string): Promise<[number, number]> {
    const b = (await this.label(text).boundingBox())!;
    return [b.x + b.width / 2, b.y + b.height / 2];
  }
  async pick(text: string): Promise<void> {
    await this.page.mouse.click(...(await this.centre(text)));
  }
  async drag(from: [number, number], to: [number, number]): Promise<void> {
    await this.page.mouse.move(...from);
    await this.page.mouse.down();
    await this.page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, { steps: 5 });
    await this.page.mouse.move(...to, { steps: 5 });
    await this.page.mouse.up();
  }
  async name(text: string): Promise<void> {
    await this.press("Rename");
    await this.page.keyboard.press("ControlOrMeta+a");
    await this.page.keyboard.type(text);
    await this.page.keyboard.press("Enter");
  }
  /** The lane a shape is in, as the Mermaid text says it. */
  async laneOf(label: string): Promise<string | undefined> {
    let lane: string | undefined;
    for (const line of (await this.text()).split("\n")) {
      if (/^\s*subgraph /.test(line)) lane = /"(.*)"/.exec(line)![1];
      else if (/^\s*end$/.test(line)) lane = undefined;
      else if (line.includes(`"${label}"`)) return lane;
    }
    return "not found";
  }
  clean = () => expect(this.errors).toEqual([]);
}
