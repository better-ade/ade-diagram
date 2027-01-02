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

/** One line, and no double quote (it ends a label in Mermaid) or backtick (it starts a markdown label). */
export const plain = (text: string): string => text.replace(/\s+/g, " ").trim().replace(/["`]/g, "'");

/** The Mermaid text for a drawing. `parse` reads it back as the same graph. */
export function write(graph: Omit<Graph, "ignored">): string {
  const out: string[] = [];
  // Quoted, because the title is YAML: a colon or a dash would break it. A backslash would start an escape there.
  if (graph.title && plain(graph.title)) out.push("---", `title: "${plain(graph.title).replace(/\\/g, "/")}"`, "---");
  out.push(`flowchart ${graph.direction ?? "LR"}`);
  const inside = (group: string | undefined, pad: string) => {
    for (const n of graph.nodes.filter((x) => x.subgraph === group)) {
      const [open, close] = WRAP[n.shape];
      out.push(`${pad}${n.id}${open}"${plain(n.label) || "Untitled"}"${close}`);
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
    out.push(`  ${e.from} ${LINK[e.style][e.arrow]}${label ? `|"${label}"|` : ""} ${e.to}`);
  }
  return out.join("\n") + "\n";
}

/** What a text holds that `write` does not put back, in words for the person. */
export function losses(text: string): string[] {
  const graph = parse(text).graph;
  if (!graph) return [];
  const bare = text.replace(/"[^"\n]*"/g, '""');
  const found: [boolean, string][] = [
    [/^[ \t]*%%(?!\{)/m.test(text), "comments"],
    [graph.ignored.length > 0, "styling, click actions and settings"],
    [/<br[ \t]*\/?>/i.test(text), "line breaks in labels"],
    [/"[ \t]*`/.test(text), "Markdown in labels"],
    [/(?:--|==|\.-)[xo]/.test(bare), "circle and cross arrow ends"],
    [/-{3,}>|-{4,}|={3,}>|={4,}|\.{2,}-|~{4,}/.test(bare.replace(/^[ \t]*-+[ \t]*$/gm, "")), "link lengths"],
    [graph.nodes.some((n) => n.earlierLabels), "labels a later line replaces"],
  ];
  return found.filter(([is]) => is).map(([, what]) => what);
}
