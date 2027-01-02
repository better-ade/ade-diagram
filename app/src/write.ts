import { type Edge, type Graph, parse, type Shape } from "../../src/index.js";

// The bracket pairs and arrows the reader in ../../src/mermaid.ts understands.
const WRAP: Record<Shape, [string, string]> = {
  rect: ["[", "]"], round: ["(", ")"], stadium: ["([", "])"], subroutine: ["[[", "]]"], cylinder: ["[(", ")]"],
  circle: ["((", "))"], doublecircle: ["(((", ")))"], diamond: ["{", "}"], hexagon: ["{{", "}}"],
  asymmetric: [">", "]"], parallelogram: ["[/", "/]"], "parallelogram-alt": ["[\\", "\\]"],
  trapezoid: ["[/", "\\]"], "trapezoid-alt": ["[\\", "/]"],
};
const LINK: Record<Edge["style"], Record<Edge["arrow"], string>> = {
  solid: { forward: "-->", both: "<-->", none: "---" },
  dotted: { forward: "-.->", both: "<-.->", none: "-.-" },
  thick: { forward: "==>", both: "<==>", none: "===" },
  invisible: { forward: "~~~", both: "~~~", none: "~~~" },
};

// A statement that starts with one of these is not a shape or a link.
const RESERVED = /^(?:subgraph|end|direction|style|classDef|class|linkStyle|click|accTitle|accDescr)$/;

/** One line, and no double quote (it ends a label in Mermaid) or backtick (it starts a markdown label). */
export const plain = (text: string): string =>
  text.replace(/<br[ \t]*\/?>|\s+/gi, " ").replace(/<(?=br *\/?>)/gi, "").replace(/ +/g, " ").trim().replace(/["`]/g, "'");

/** The Mermaid text for a drawing. `parse` reads it back as the same graph, with reserved ids renamed. */
export function write(graph: Omit<Graph, "ignored">): string {
  const out: string[] = [];
  // Quoted, because the title is YAML: a colon or a dash would break it. A backslash would start an escape there.
  if (graph.title && plain(graph.title)) out.push("---", `title: "${plain(graph.title).replace(/\\/g, "/")}"`, "---");
  out.push(`flowchart ${graph.direction ?? "LR"}`);
  const used = new Set([...graph.nodes, ...graph.subgraphs].map((x) => x.id));
  const renamed = new Map<string, string>();
  for (const { id } of graph.nodes) {
    if (!RESERVED.test(id)) continue;
    let free = id + "_";
    while (used.has(free)) free += "_";
    used.add(free);
    renamed.set(id, free);
  }
  const idOf = (id: string) => renamed.get(id) ?? id;
  const inside = (group: string | undefined, pad: string) => {
    for (const n of graph.nodes.filter((x) => x.subgraph === group)) {
      const [open, close] = WRAP[n.shape];
      out.push(`${pad}${idOf(n.id)}${open}"${plain(n.label) || "Untitled"}"${close}`);
    }
    for (const s of graph.subgraphs.filter((x) => x.parent === group)) {
      out.push(`${pad}subgraph ${s.id}["${plain(s.title) || "Untitled"}"]`);
      inside(s.id, pad + "  ");
      out.push(`${pad}end`);
    }
  };
  inside(undefined, "  ");
  for (const e of graph.edges) {
    const label = plain(e.label ?? "");
    out.push(`  ${idOf(e.from)} ${LINK[e.style][e.arrow]}${label ? `|"${label}"|` : ""} ${idOf(e.to)}`);
  }
  return out.join("\n") + "\n";
}

// Links with their text in the middle that start with "<", and where the reader ends them.
const TEXT_LINKS = [[/<--(?![->xo])/g, /-{2,}[->xo]/g], [/<==(?![=>xo])/g, /={2,}[=>xo]/g], [/<-\.(?![.-])/g, /(?<!\.)\.+-[>xo]?/g]] as const;

/** Whether such a link on this line ends without an arrowhead. Reads the line once for each kind of link. */
function headless(line: string): boolean {
  return TEXT_LINKS.some(([open, close]) => {
    open.lastIndex = 0;
    while (open.test(line)) {
      close.lastIndex = open.lastIndex;
      const end = close.exec(line);
      if (!end) return false;
      if (!/[>xo]$/.test(end[0])) return true;
      open.lastIndex = close.lastIndex;
    }
    return false;
  });
}

/** What a text holds that `write` does not put back, in words for the person. */
export function losses(source: string): string[] {
  const text = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n"); // as the reader does
  const graph = parse(text).graph;
  if (!graph) return [];
  const back = parse(write(graph)).graph;
  if (!back) return ["everything: written out in full, this diagram is too large to open again"];
  // Ids are left out: nodes are written lane by lane, so compare the words as a sorted list.
  const words = (g: Graph) => JSON.stringify([g.title, g.nodes.map((n) => n.label).sort(), g.edges.map((e) => e.label), g.subgraphs.map((s) => s.title).sort()]);
  const bare = text.replace(/"[^"\n]*"/g, '""');
  const lines = text.split("\n").map((l) => l.trim());
  const first = lines.findIndex((l) => l);
  const titles = lines[first] === "---" ? lines.slice(first + 1, lines.indexOf("---", first + 1)).filter((l) => l.startsWith("title:")) : [];
  const found: [boolean, string][] = [
    [lines.some((l) => /^%%(?!\{)/.test(l)), "comments"],
    [graph.ignored.length > 0, "styling, click actions and settings"],
    [/<br[ \t]*\/?>/i.test(text), "line breaks in labels"],
    [/"[ \t]*`/.test(text), "Markdown in labels"],
    [words(graph) !== words(back), "some characters in labels or the title"],
    [titles.length > 1, "all but the last title"],
    [graph.nodes.some((n) => RESERVED.test(n.id)), "shape ids that are Mermaid words"],
    [lines.some((l) => /^flowchart-elk\b/.test(l)), "the ELK layout"],
    // An "o" or "x" before a link is its tail only right after a shape; elsewhere it is a shape's id.
    [/(?:--|==|\.-)[xo]|(?:[\p{L}\p{N}_][ \t]+|[\])}][ \t]*)[xo](?:--|==|-\.)/u.test(bare), "circle and cross arrow ends"],
    [/<(?:-{3,}|={3,}|-\.+-)(?![->xo=])/.test(bare) || bare.split("\n").some(headless), "arrowheads that Mermaid does not draw"],
    [/-{3,}>|-{4,}|={3,}>|={4,}|(?<!\.)\.{2,}-|~{4,}/.test(bare.replace(/^[ \t]*-+[ \t]*$/gm, "")), "link lengths"],
    [graph.nodes.some((n) => n.earlierLabels), "labels a later line replaces"],
  ];
  return found.filter(([is]) => is).map(([, what]) => what);
}
