import { convert, parse } from "../../src/index.js";
import { mountCanvas } from "./canvas.js";
import { EXAMPLES } from "./examples.js";

const SAVED = "ade-diagram:workflow";
const $ = <T extends HTMLElement = HTMLButtonElement>(id: string) => document.getElementById(id) as T;
const source = $<HTMLTextAreaElement>("source");

let text = "";

/** Private windows and some embeds refuse storage; the app works without it. */
const saved = {
  read: (): string | null => { try { return localStorage.getItem(SAVED); } catch { return null; } },
  write: (value: string): void => { try { localStorage.setItem(SAVED, value); } catch { /* not kept */ } },
};

function show(): void {
  const out = convert(text);
  const status = $("status");
  status.classList.toggle("error", !!out.error);
  const graph = parse(text).graph;
  if (out.error) {
    status.textContent = out.error.message + (out.error.line ? ` (line ${out.error.line})` : "");
  } else {
    const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
    const lanes = graph!.subgraphs.filter((s) => /^lane[-_.]?\d+$/i.test(s.id)).length;
    status.textContent = `Read ${count(graph!.nodes.length, "shape")}, ${count(graph!.edges.length, "link")}, ${count(lanes, "lane")}.`;
  }
  // Built from text nodes only: labels come from the person and are never markup.
  $("prompt").replaceChildren(...(out.prompt ?? "").split(/(^#.*$|\[ASSUMPTION\])/m).map((part, i) => {
    if (i % 2 === 0) return document.createTextNode(part);
    const mark = document.createElement(part.startsWith("#") ? "b" : "i");
    mark.textContent = part;
    return mark;
  }));
  $("copy").disabled = !!out.error;
}

function setText(next: string): void {
  text = next;
  if (source.value !== next) source.value = next;
  saved.write(next);
  show();
}

const canvas = mountCanvas($<HTMLDivElement>("drawing"), { text: EXAMPLES[1]![1], onChange: setText });

function mode(draw: boolean): void {
  if (!draw) canvas.commit();
  // Text that cannot be read stays in Type, next to its error.
  else if (!parse(text).graph) return source.focus();
  $("drawing").hidden = !draw;
  $("typing").hidden = draw;
  $("draw").setAttribute("aria-pressed", String(draw));
  $("type").setAttribute("aria-pressed", String(!draw));
  if (draw) canvas.setText(text); // after it is shown: a hidden canvas has no size to fit to
}

for (const [name, example] of EXAMPLES) {
  const button = document.createElement("button");
  button.textContent = name;
  button.onclick = () => { setText(example); mode(true); };
  $("examples").append(button);
}
$("draw").onclick = () => mode(true);
$("type").onclick = () => mode(false);
source.oninput = () => setText(source.value);

async function copy(button: HTMLButtonElement, value: string): Promise<void> {
  const label = button.textContent;
  try {
    await navigator.clipboard.writeText(value);
    button.textContent = "Copied";
  } catch {
    button.textContent = "Copy blocked: select the text";
  }
  setTimeout(() => { button.textContent = label; }, 1600);
}
$("copy").onclick = () => copy($("copy"), $("prompt").textContent ?? "");
$("copy-text").onclick = () => copy($("copy-text"), text);

const kept = saved.read();
setText(kept && parse(kept).graph ? kept : EXAMPLES[1]![1]);
canvas.setText(text);
