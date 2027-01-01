import { convert, parse } from "../../src/index.js";
import { Editor, type Kind } from "./editor.js";
import { EXAMPLES } from "./examples.js";

const SAVED = "ade-diagram:workflow";
const $ = <T extends HTMLElement = HTMLButtonElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLDivElement>("canvas");
const source = $<HTMLTextAreaElement>("source");
const title = $<HTMLInputElement>("title");

let text = "";
/** The text the canvas shows now. Differs from `text` only while someone types. */
let drawn: string | undefined;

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

const editor = new Editor(canvas, {
  onChange(next) {
    drawn = next;
    setText(next);
  },
  onHistory(canUndo, canRedo) {
    $("undo").disabled = !canUndo;
    $("redo").disabled = !canRedo;
  },
  onSelect({ count, node }, linking) {
    $("link").disabled = !node;
    $("link").setAttribute("aria-pressed", String(linking));
    $("rename").disabled = count !== 1;
    $("delete").disabled = count === 0;
    $("hint").textContent = linking
      ? "Now pick the shape to link to. Link again cancels."
      : node
        ? "The next shape you add is linked from this one. Drag it into another lane to change who does it."
        : count === 1
          ? "Double-click to rename."
          : "Pick a shape, then add the next step. Double-click renames.";
  },
});

function open(next: string): boolean {
  setText(next);
  const graph = parse(next).graph;
  if (!graph) return false;
  editor.load(graph);
  drawn = next;
  title.value = graph.title ?? "";
  return true;
}
function mode(draw: boolean): void {
  // Text that cannot be read stays in Type, next to its error.
  if (draw && drawn !== text && !parse(text).graph) return source.focus();
  $("drawing").hidden = !draw;
  $("typing").hidden = draw;
  title.disabled = !draw;
  $("draw").setAttribute("aria-pressed", String(draw));
  $("type").setAttribute("aria-pressed", String(!draw));
  if (draw && drawn !== text) open(text);
}

for (const [name, example] of EXAMPLES) {
  const button = document.createElement("button");
  button.textContent = name;
  button.onclick = () => { open(example); mode(true); };
  $("examples").append(button);
}
for (const button of document.querySelectorAll<HTMLButtonElement>("[data-add]")) {
  button.onclick = () => editor.add(button.dataset["add"] as Kind);
}
$("lane").onclick = () => editor.addLane();
$("scope").onclick = () => editor.addOutOfScope();
$("link").onclick = () => editor.link();
$("rename").onclick = () => editor.rename();
$("delete").onclick = () => editor.remove();
$("undo").onclick = () => editor.undo();
$("redo").onclick = () => editor.redo();
$("tidy").onclick = () => editor.tidy();
$("draw").onclick = () => mode(true);
$("type").onclick = () => mode(false);
title.oninput = () => editor.setTitle(title.value);
source.oninput = () => {
  setText(source.value);
  title.value = parse(text).graph?.title ?? title.value;
};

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
if (!kept || !parse(kept).graph || !open(kept)) open(EXAMPLES[1]![1]);
