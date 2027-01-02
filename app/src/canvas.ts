import type * as Public from "../lib/canvas.js";
import { type ConvertError, parse, type ParseResult } from "../../src/index.js";
import "./canvas.css";
import { Editor, type Kind } from "./editor.js";
import { losses } from "./write.js";

const NEW_WORKFLOW = `flowchart LR
  subgraph lane1["Person or team"]
    n1(["Start"])
  end
`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, attributes: Record<string, string> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  made.className = className;
  for (const [name, value] of Object.entries(attributes)) made.setAttribute(name, value);
  made.append(...children);
  return made;
}

const mountCanvas: typeof Public.mountCanvas = (host, options) => {
  const title = el("input", "", { autocomplete: "off", placeholder: "Name this workflow" });
  const box = el("div", "wf-canvas", { role: "application", "aria-label": "Workflow drawing" });
  const hint = el("p", "wf-hint", { "aria-live": "polite" });
  const problem = el("p", "wf-problem", { role: "alert" });
  const button = (label: string, run: () => void) => {
    const made = el("button", "", { type: "button" }, label);
    made.onclick = run;
    return made;
  };
  const add = (label: string, kind: Kind) => button(label, () => editor.add(kind));
  const link = button("Link", () => editor.link());
  const rename = button("Rename", () => editor.rename());
  const remove = button("Delete", () => editor.remove());
  const undo = button("Undo", () => editor.undo());
  const redo = button("Redo", () => editor.redo());
  const tools = el("div", "wf-tools", {},
    el("label", "wf-title", {}, "Title ", title),
    el("div", "wf-row", { role: "group", "aria-label": "Add" },
      add("+ Start", "start"), add("+ Step", "step"), add("+ Decision", "decision"), add("+ Data", "data"), add("+ End", "end"),
      button("+ Lane", () => editor.addLane()), button("+ Out of scope", () => editor.addOutOfScope())),
    el("div", "wf-row", { role: "group", "aria-label": "Edit" }, link, rename, remove, undo, redo, button("Tidy up", () => editor.tidy())));
  const root = el("div", "wf", {}, problem, tools, box, hint);
  // In the page before the editor is made: it measures the box and reads its font.
  host.append(root);

  let drawn: string | undefined;
  let error: ConvertError | undefined;
  const tell = (why: ConvertError | undefined, what = "") => {
    problem.hidden = !why;
    problem.textContent = why ? what + why.message + (why.line ? ` (line ${why.line})` : "") : "";
  };
  const editor = new Editor(box, {
    onChange(next) {
      // The newer text cannot be drawn. A label or a drag still being finished belongs to the older drawing.
      if (error) return;
      const tooLarge = parse(next).error;
      tell(tooLarge, "Not saved. Undo the last change: ");
      if (tooLarge) return;
      drawn = next;
      options.onChange(next);
    },
    onHistory(canUndo, canRedo) {
      undo.disabled = !canUndo;
      redo.disabled = !canRedo;
    },
    onSelect({ count, node }, linking) {
      link.disabled = !node;
      link.setAttribute("aria-pressed", String(linking));
      rename.disabled = count !== 1;
      remove.disabled = count === 0;
      hint.textContent = linking
        ? "Now pick the shape to link to. Link again cancels."
        : node
          ? "The next shape you add is linked from this one. Drag it into another lane to change who does it."
          : count === 1
            ? "Double-click to rename."
            : "Pick a shape, then add the next step. Double-click renames.";
    },
  });
  title.oninput = () => editor.setTitle(title.value);

  let gone = false;
  const setText: Public.WorkflowCanvas["setText"] = (given) => {
    const text = given.replace(/\r\n?/g, "\n");
    if (gone || text === drawn) return undefined;
    const read: ParseResult = text.trim() ? parse(text) : { graph: { direction: "LR", nodes: [], edges: [], subgraphs: [], ignored: [] } };
    error = read.error;
    // Text that cannot be drawn must not be edited here: the first change would replace it with an older drawing.
    for (const part of [tools, box, hint]) part.hidden = !!error;
    tell(error);
    drawn = error ? undefined : text;
    if (!read.graph) return error;
    editor.load(read.graph);
    title.value = read.graph.title ?? "";
    return undefined;
  };
  setText(options.text);

  return {
    setText,
    commit() { if (!gone) editor.commit(); },
    destroy() {
      if (gone) return;
      editor.destroy();
      gone = true;
      root.remove();
    },
  };
};

// Fails to compile when the published types and this file disagree.
({ mountCanvas, losses, NEW_WORKFLOW }) satisfies typeof Public;
export { losses, mountCanvas, NEW_WORKFLOW };
