import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { convert, parse, type Graph } from "../../src/index.js";
import { layout, route, type Box } from "../src/layout.js";
import { losses, write } from "../src/write.js";

const dir = new URL("../../test/fixtures/", import.meta.url);
const fixtures = readdirSync(dir).filter((f) => f.endsWith(".mmd")).map((f) => [f, readFileSync(new URL(f, dir), "utf8")] as const);
const shapes = "flowchart RL\n" + ["A[x]", "B(x)", "C([x])", "D[[x]]", "E[(x)]", "F((x))", "G(((x)))", "H{x}", "I{{x}}", "J>x]",
  "K[/x/]", "L[\\x\\]", "M[/x\\]", "N[\\x/]"].join("\n") + "\nA<-->B\nB-.->C\nC==>D\nD---E\nE-.-F\nF===G\nG~~~H\nH<-.->I\nI-->I\nA<==>C";
const nested = "flowchart LR\nsubgraph o [Outer]\nA\nsubgraph i [Out of scope]\nB-->A\nend\nend\nA-->C";
const samples = [...fixtures, ["shapes", shapes], ["nested", nested]] as const;

const graphOf = (source: string): Graph => {
  const out = parse(source);
  if (!out.graph) throw new Error(`${out.error.message} in\n${source}`);
  return out.graph;
};
// Groups move node lines around, so compare nodes by id; styling lines are not kept.
const same = (g: Graph) => ({
  title: g.title, direction: g.direction, subgraphs: g.subgraphs, edges: g.edges,
  nodes: g.nodes.map(({ earlierLabels: _, ...n }) => n).sort((a, b) => (a.id < b.id ? -1 : 1)),
});

describe("write", () => {
  it.each(samples)("%s reads back as the same graph", (_, source) => {
    const graph = graphOf(source);
    expect(same(graphOf(write(graph)))).toEqual(same(graph));
  });

  it.each(["a | b", "[x] {y} (z)", "--> ==> -.->", "end", "%% not a comment", "back\\slash", "<b>bold</b>", "; x; y", "title: no", "~~~", "día ✓"])(
    "keeps the label %s everywhere a person can type one",
    (label) => {
      const graph: Graph = {
        nodes: [{ id: "a", label, shape: "rect", subgraph: "lane1" }, { id: "b", label, shape: "diamond" }],
        edges: [{ id: "e1", from: "a", to: "b", label, style: "solid", arrow: "forward" }],
        subgraphs: [{ id: "lane1", title: label }], ignored: [], title: label,
      };
      const back = graphOf(write(graph));
      expect([back.nodes.map((n) => n.label), back.edges[0]!.label, back.subgraphs[0]!.title]).toEqual([[label, label], label, label]);
      expect(back.title).toBe(label.replace("\\", "/"));
    },
  );

  it("quotes the title, which is YAML to other Mermaid tools", () => {
    expect(write({ title: "Refund: step 2", nodes: [], edges: [], subgraphs: [] })).toContain('\ntitle: "Refund: step 2"\n');
  });

  it("turns double quotes, backticks and line breaks into plain text, and names an empty label", () => {
    const back = graphOf(write({ nodes: [{ id: "a", label: '`a` "b"\n"] --> x', shape: "rect" }, { id: "b", label: " ", shape: "rect" }], edges: [], subgraphs: [] }));
    expect(back.nodes.map((n) => n.label)).toEqual(["'a' 'b' '] --> x", "Untitled"]);
  });
});

describe("losses", () => {
  it.each([
    ["flowchart LR\n %% why\n A-->B", "comments"],
    ["flowchart LR\nA-->B\nstyle A fill:#fff", "styling, click actions and settings"],
    ["flowchart LR\nA:::big-->B", "styling, click actions and settings"],
    ["%%{init: {}}%%\nflowchart LR\nA-->B", "styling, click actions and settings"],
    ['flowchart LR\nA["one<br/>two"]', "line breaks in labels"],
    ['flowchart LR\nA["`**one**`"]', "Markdown in labels"],
    ["flowchart LR\nA--xB", "circle and cross arrow ends"],
    ["flowchart LR\nA --o B", "circle and cross arrow ends"],
    ["flowchart LR\nA---->B", "link lengths"],
    ["flowchart LR\nA-..->B", "link lengths"],
    ["flowchart LR\nA[one]-->B\nA[two]", "labels a later line replaces"],
  ])("%s: %s", (source, lost) => expect(losses(source)).toEqual([lost]));

  it.each(samples)("%s: nothing once the canvas has written it", (_, source) => {
    expect(losses(write(graphOf(source)))).toEqual([]);
  });
  it("does not take a label or a title for one", () => {
    expect(losses('---\ntitle: a\n---\nflowchart LR\nA["--x ----> %% style"] -->|"==o"| B\nB---C\nC-.->A\nA==>C')).toEqual([]);
  });
  it("says nothing about text that cannot be read", () => expect(losses("flowchart LR\nA -->")).toEqual([]));
});

describe("layout", () => {
  const size = (): [number, number] => [120, 50];
  const apart = (a: Box, b: Box) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
  const within = (a: Box, b: Box) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;

  it.each(samples)("%s: no boxes overlap, and each sits in its group", (_, source) => {
    const graph = graphOf(source);
    const at = layout(graph, size);
    const boxes = graph.nodes.map((n) => at.nodes.get(n.id)!);
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => expect(apart(a, b)).toBe(true)));
    for (const n of graph.nodes) if (n.subgraph) expect(within(at.nodes.get(n.id)!, at.groups.get(n.subgraph)!)).toBe(true);
    for (const s of graph.subgraphs) if (s.parent) expect(within(at.groups.get(s.id)!, at.groups.get(s.parent)!)).toBe(true);
  });

  it("stacks lanes edge to edge with one width, in source order", () => {
    const graph = graphOf(fixtures.find(([f]) => f === "workflow.mmd")![1]);
    const lanes = [...layout(graph, size).groups.values()];
    expect(new Set(lanes.map((l) => l.w)).size).toBe(1);
    lanes.slice(1).forEach((l, i) => expect(l.y).toBe(lanes[i]!.y + lanes[i]!.h));
  });

  it("puts each step right of the one before", () => {
    const at = layout(graphOf("flowchart LR\nA-->B-->C\nC-->A\nA-->C"), size);
    expect(["A", "B", "C"].map((id) => at.nodes.get(id)!.x)).toEqual(["A", "B", "C"].map((id) => at.nodes.get(id)!.x).sort((a, b) => a - b));
  });

  it("handles a diagram at the converter's size limit", () => {
    const source = "flowchart LR\n" + Array.from({ length: 499 }, (_, i) => `n${i}-->n${i + 1}`).join("\n");
    expect(convert(source).prompt).toBeDefined();
    expect(layout(graphOf(source), size).nodes.size).toBe(500);
  });
});

describe("route", () => {
  const box = (col: number, row: number): Box => ({ x: col * 200, y: row * 100, w: 100, h: 50 });
  const go = (at: Record<string, Box>, links: string[], decisions: string[] = []) =>
    [...route(links.map((l, i) => ({ id: `e${i}`, from: l[0]!, to: l[1]! })), new Map(Object.entries(at)), new Set(decisions)).values()].map((w) => w.join(">"));
  const row = { A: box(0, 0), B: box(1, 0), C: box(2, 0) };

  it("goes straight on, over the top when going back, and under a box in the way", () => {
    expect(go(row, ["AB", "CA", "AC"])).toEqual(["right>left", "top>top", "bottom>bottom"]);
  });
  it("sends a decision's answers out by different sides", () => {
    expect(go({ A: box(0, 1), B: box(1, 0), C: box(1, 2) }, ["AB", "AC"], ["A"])).toEqual(["top>left", "bottom>left"]);
    expect(go({ A: box(0, 0), B: box(1, 1), C: box(1, 2) }, ["AB", "AC"], ["A"])).toEqual(["bottom>left", "right>left"]);
  });
  it("keeps links both ways between two boxes apart", () => {
    expect(go({ A: box(0, 0), B: box(0, 1) }, ["AB", "BA"])).toEqual(["bottom>top", "right>right"]);
    expect(go(row, ["AB", "BA", "AB"])).toEqual(["right>left", "top>top", "bottom>bottom"]);
  });
  it("leaves a link to itself to the canvas", () => expect(go(row, ["AA"])).toEqual([]));
});
