import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { convert, parse, type Graph } from "../../src/index.js";
import { layout, route, type Box } from "../src/layout.js";
import { losses, plain, write } from "../src/write.js";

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
    expect(write({ nodes: [{ id: "a", label: "x<br/>y", shape: "rect" }], edges: [], subgraphs: [] })).toContain('"x y"');
    const back = graphOf(write({ nodes: [{ id: "a", label: '`a` "b"\n"] --> x', shape: "rect" }, { id: "b", label: " ", shape: "rect" }], edges: [], subgraphs: [] }));
    expect(back.nodes.map((n) => n.label)).toEqual(["'a' 'b' '] --> x", "Untitled"]);
  });

  it.each(["subgraph", "direction", "style", "classDef", "class", "linkStyle", "click", "accTitle", "accDescr"])(
    "renames a shape called %s, which could not be read back", (id) => {
      const source = `flowchart LR\nA --> ${id}{Yes?} --> B\n${id}_[taken]`;
      const back = graphOf(write(graphOf(source)));
      expect(back.ignored).toEqual([]);
      expect(back.nodes.find((n) => n.label === "Yes?")).toMatchObject({ id: `${id}__`, shape: "diamond" });
      expect(back.edges.map((e) => [e.from, e.to])).toEqual([["A", `${id}__`], [`${id}__`, "B"]]);
      expect(losses(source)).toEqual(["shape ids that are Mermaid words"]);
    });

  it("reads back a drawing with every shape deleted", () => {
    const empty: Omit<Graph, "ignored"> = { direction: "LR", nodes: [], edges: [], subgraphs: [{ id: "lane1", title: "Clerk" }] };
    expect(graphOf(write(empty))).toEqual({ ...empty, ignored: [] });
    expect(graphOf(write({ nodes: [], edges: [], subgraphs: [] })).nodes).toEqual([]);
    expect(convert(write(empty)).error?.code).toBe("EMPTY_INPUT");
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
    ...["A o--> B", "A x--> B", "A[a]o-->B", "A o--- B", "A o-. hi .-> B", "A x== hi ==> B"].map((l) => ["flowchart LR\n" + l, "circle and cross arrow ends"]),
    ...["A <--- B", "A <=== B", "A <-.- B", "A <-- hi --- B", "A <-- t --- B --> C", "A <== t === B ==> C", "A <-. t .- B -.-> C"].map((l) => ["flowchart LR\n" + l, "arrowheads that Mermaid does not draw"]),
    ['flowchart LR\nA["run `ls` now"]', "some characters in labels or the title"],
    ["flowchart LR\nA[run `ls`]", "some characters in labels or the title"],
    ['flowchart LR\nA["a    b"]', "some characters in labels or the title"],
    ['flowchart LR\nA[" "]', "some characters in labels or the title"],
    ['flowchart LR\nsubgraph lane1[" "]\nA\nend', "some characters in labels or the title"],
    ["flowchart LR\nA -->|`x`| B", "some characters in labels or the title"],
    ["---\ntitle: C:\\temp\n---\nflowchart LR\nA", "some characters in labels or the title"],
    ['---\ntitle: The "best" one\n---\nflowchart LR\nA', "some characters in labels or the title"],
    ["---\ntitle: a\ntitle: b\n---\nflowchart LR\nA", "all but the last title"],
    ["flowchart-elk LR\nA-->B", "the ELK layout"],
    ["\uFEFFflowchart-elk LR\nA-->B", "the ELK layout"],
    ["\uFEFF%% c\nflowchart LR\nA-->B", "comments"],
    ["\u00a0%% c\r\nflowchart LR\r\nA-->B", "comments"],
    ["\uFEFF\n---\r\ntitle: a\r\ntitle: b\r\n---\r\nflowchart LR\r\nA", "all but the last title"],
    ["flowchart LR\n" + Array.from({ length: 30 }, (_, i) => `${"n".repeat(60)}${i}`).join(" & ") + " --> " + Array.from({ length: 30 }, (_, i) => `${"m".repeat(60)}${i}`).join(" & "),
      "everything: written out in full, this diagram is too large to open again"],
    ["flowchart LR\nA---->B", "link lengths"],
    ["flowchart LR\nA-..->B", "link lengths"],
    ["flowchart LR\nA[one]-->B\nA[two]", "labels a later line replaces"],
  ])("%s: %s", (source, lost) => expect(losses(source)).toEqual([lost]));

  it.each(samples)("%s: nothing once the canvas has written it", (_, source) => {
    expect(losses(write(graphOf(source)))).toEqual([]);
  });
  it("does not take a label or a title for one", () => {
    expect(losses('---\ntitle: a\n---\nflowchart LR\nA["--x ----> %% style"] -->|"==o"| B\nB---C\nC-.->A\nA==>C')).toEqual([]);
    expect(losses("flowchart LR\nA --> x-->B\nx-->B\nA & o-->B\nfoo-->box-->B\nA<-->B\nA<-. hi .->B\nA <== hi ==> B\nA <--> B --- C")).toEqual([]);
  });
  it("random diagrams: what is written opens again as it was, and nothing changes without being named", () => {
    let seed = 7;
    const r = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    const pick = (from: string[]) => from[r(from.length)]!;
    const ids = ["A", "x", "o", "style", "class", "click", "direction", "subgraph", "a-b", "n1", "foo"];
    const boxes = ["", "[x]", "{y?}", '["a  b"]', '(["`m`"])', "[run `ls`]", '[" "]', ">z]", '["one<br>two"]'];
    const links = ["-->", "---", "o--o", "x-->", "<-->", "<---", "-.->", "<-.->", "==>", "~~~", "-- hi -->", "-->|q|", "<-- t ---", "o-. h .->", "---->"];
    const graph = (g: Graph) => JSON.stringify([g.nodes.map((n) => JSON.stringify([n.id, n.label, n.shape, n.subgraph])).sort(), g.edges, g.subgraphs, g.ignored]);
    let [read, whole] = [0, 0];
    for (let i = 0; i < 4000; i++) {
      const line = () => Array.from({ length: 1 + r(3) }, () => pick(ids) + pick(boxes)).reduce((a, b) => a + pick([" ", ""]) + pick(links) + pick([" ", ""]) + b);
      const lines = Array.from({ length: 1 + r(3) }, line);
      const source = ["flowchart LR", ...(r(3) ? lines : ["subgraph lane7[T]", ...lines, "end"])].join("\n");
      const before = parse(source).graph;
      if (!before) continue;
      read++;
      const written = write(before);
      expect(write(graphOf(written)), source).toBe(written);
      expect(losses(written), source).toEqual([]);
      if (losses(source).length) continue;
      whole++;
      expect(graph(graphOf(written)), source).toBe(graph(before));
    }
    expect(read).toBeGreaterThan(1000);
    expect(whole).toBeGreaterThan(100);
  });
  it("is quick on text made to be slow", () => {
    const start = performance.now();
    for (const pad of ["\n", " \n", " ", "%%\n"]) losses(pad.repeat(30) + "flowchart LR\nA-->B");
    for (const pad of ["\n", " \n", "%%\n"]) losses(pad.repeat(20000) + "flowchart LR\nA-->B");
    expect(performance.now() - start).toBeLessThan(1000);
  });
  it.each([
    ["dots", ".".repeat(60000)],
    ["one opener and dots", "<-. " + ".".repeat(60000)],
    ["openers and dots", "<-. ".repeat(50) + ".".repeat(10000)],
    ["dotted openers", "<-. ".repeat(15000)],
    ["thick openers", "<== ".repeat(15000)],
    ["plain openers", "<-- ".repeat(15000)],
    ["dashes", "-".repeat(60000)],
    ["equals signs", "=".repeat(60000)],
    ["tildes", "~".repeat(60000)],
    ["line breaks", "<br ".repeat(15000)],
    ["quotes", '"'.repeat(60000)],
    ["spaces", "a" + " ".repeat(60000) + "b"],
  ])("is quick on a comment or a label full of %s", (_, fill) => {
    const start = performance.now();
    losses(`flowchart LR\nA-->B\n%% ${fill}`);
    losses(`flowchart LR\nA[${fill}]-->B`);
    expect(performance.now() - start).toBeLessThan(500);
  });
  it("names the ELK layout after a no-break space", () => expect(losses("\u00A0flowchart-elk LR\nA-->B")).toContain("the ELK layout"));
  it("keeps a label with one line break inside another", () => {
    const back = parse(write(graphOf('flowchart LR\nA["x"]')).replace("x", plain("<br<br>>"))).graph!;
    expect(back.nodes[0]!.label).toBe("br >");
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
