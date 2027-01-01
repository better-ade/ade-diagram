import type { Graph, Node } from "../../src/index.js";

export interface Box { x: number; y: number; w: number; h: number }
export type Side = "left" | "right" | "top" | "bottom";
export interface Layout { nodes: Map<string, Box>; groups: Map<string, Box> }

/** Same rule as the converter: an id like `lane1` is a person or team. */
export const isLaneId = (id: string): boolean => /^lane[-_.]?\d+$/i.test(id);

export const HEAD = 34;
const GAP_X = 60;
const GAP_Y = 44;
const PAD = 26;

/** Column of each node: one past the furthest node before it, ignoring links that go back. */
function columns(graph: Graph): Map<string, number> {
  const out = new Map(graph.nodes.map((n) => [n.id, graph.edges.filter((e) => e.from === n.id)]));
  const entered = new Set(graph.edges.filter((e) => e.from !== e.to).map((e) => e.to));
  const back = new Set<string>();
  const state = new Map<string, "open" | "done">();
  const order: string[] = [];
  const starts = [...graph.nodes.filter((n) => !entered.has(n.id)), ...graph.nodes];
  for (const s of starts) {
    if (state.has(s.id)) continue;
    state.set(s.id, "open");
    const stack = [{ id: s.id, next: 0 }];
    while (stack.length) {
      const top = stack[stack.length - 1]!;
      const e = out.get(top.id)![top.next++];
      if (!e) {
        state.set(top.id, "done");
        order.push(top.id);
        stack.pop();
      } else if (state.get(e.to) === "open") back.add(e.id);
      else if (!state.has(e.to)) {
        state.set(e.to, "open");
        stack.push({ id: e.to, next: 0 });
      }
    }
  }
  const rank = new Map(graph.nodes.map((n) => [n.id, 0]));
  for (const id of order.reverse()) {
    for (const e of out.get(id)!) if (!back.has(e.id)) rank.set(e.to, Math.max(rank.get(e.to)!, rank.get(id)! + 1));
  }
  return rank;
}

/** Left to right by step; one band per lane or group, top to bottom. Same graph, same picture. */
export function layout(graph: Graph, size: (n: Node) => [number, number]): Layout {
  const rank = columns(graph);
  // A plain top-down diagram keeps its direction; lanes and groups always run left to right.
  const down = !graph.subgraphs.length && graph.direction !== "LR" && graph.direction !== "RL";
  const sizes = new Map(graph.nodes.map((n) => [n.id, size(n)]));
  const along = (id: string) => sizes.get(id)![down ? 1 : 0];
  const across = (id: string) => sizes.get(id)![down ? 0 : 1];

  const widths: number[] = [];
  for (const [id, r] of rank) widths[r] = Math.max(widths[r] ?? 0, along(id));
  const left: number[] = [];
  let x = HEAD + PAD;
  widths.forEach((w, r) => { left[r] = x; x += w + GAP_X; });
  const right = x - GAP_X + PAD;

  const nodes = new Map<string, Box>();
  const groups = new Map<string, Box>();
  const place = (group: string | undefined, top: number): number => {
    const rows: string[][] = [];
    const used = new Map<number, number>();
    for (const n of graph.nodes.filter((m) => m.subgraph === group)) {
      const r = rank.get(n.id)!;
      const row = used.get(r) ?? 0;
      used.set(r, row + 1);
      (rows[row] ??= []).push(n.id);
    }
    let y = top;
    for (const row of rows) {
      const tall = Math.max(...row.map(across));
      for (const id of row) {
        const a = left[rank.get(id)!]! + (widths[rank.get(id)!]! - along(id)) / 2;
        const b = y + (tall - across(id)) / 2;
        const [w, h] = sizes.get(id)!;
        nodes.set(id, down ? { x: b, y: a, w, h } : { x: a, y: b, w, h });
      }
      y += tall + GAP_Y;
    }
    let bottom = rows.length ? y - GAP_Y : top;
    for (const s of graph.subgraphs.filter((g) => g.parent === group)) {
      const lane = isLaneId(s.id);
      const from = rows.length || bottom > top ? bottom + (lane && group === undefined && !rows.length ? 0 : PAD) : top;
      const end = Math.max(place(s.id, from + (lane ? PAD : HEAD + PAD / 2)) + PAD, from + 110);
      groups.set(s.id, { x: 0, y: from, w: Math.max(right, 640), h: end - from });
      bottom = end;
    }
    return bottom;
  };
  place(undefined, 0);
  // A group that is not a lane hugs what is in it. Children come after their parent, so go backwards.
  for (const s of [...graph.subgraphs].reverse()) {
    if (isLaneId(s.id)) continue;
    const inner = [
      ...graph.nodes.filter((n) => n.subgraph === s.id).map((n) => nodes.get(n.id)!),
      ...graph.subgraphs.filter((g) => g.parent === s.id).map((g) => groups.get(g.id)!),
    ];
    const box = groups.get(s.id)!;
    box.x = inner.length ? Math.min(...inner.map((b) => b.x)) - PAD : HEAD;
    box.w = inner.length ? Math.max(...inner.map((b) => b.x + b.w)) + PAD - box.x : 240;
  }

  return { nodes, groups };
}

/** The sides a link leaves and enters by, so links do not hide each other or run through boxes. */
export function route(links: { id: string; from: string; to: string }[], boxes: Map<string, Box>, decisions: Set<string>): Map<string, [Side, Side]> {
  const out = new Map<string, [Side, Side]>();
  const exits = new Map<string, Side[]>();
  const pairs = new Set<string>();
  const all = [...boxes];
  for (const e of links) {
    if (e.from === e.to) continue;
    const [a, b] = [boxes.get(e.from)!, boxes.get(e.to)!];
    const [ax, ay, bx, by] = [a.x + a.w / 2, a.y + a.h / 2, b.x + b.w / 2, b.y + b.h / 2];
    // Is another box on the straight line between the two?
    const blocked = all.some(([id, c]) => id !== e.from && id !== e.to
      && c.x < Math.max(ax, bx) && c.x + c.w > Math.min(ax, bx) && c.y < Math.max(ay, by) && c.y + c.h > Math.min(ay, by));
    const twin = pairs.has(`${e.to} ${e.from}`) || pairs.has(`${e.from} ${e.to}`);
    pairs.add(`${e.from} ${e.to}`);
    const vertical: Side = by > ay ? "bottom" : "top";
    let way: [Side, Side];
    if (Math.abs(ay - by) < Math.min(a.h, b.h) / 2) way = bx < ax ? ["top", "top"] : blocked || twin ? ["bottom", "bottom"] : ["right", "left"];
    else if (a.x + a.w < b.x) {
      // A decision's answers leave by different sides, so their labels stay apart.
      const used = exits.get(e.from) ?? [];
      way = [decisions.has(e.from) && !used.includes(vertical) ? vertical : "right", "left"];
    } else if (b.x < a.x + a.w && a.x < b.x + b.w && (blocked || twin)) way = ["right", "right"];
    else way = [vertical, vertical === "top" ? "bottom" : "top"];
    exits.set(e.from, [...(exits.get(e.from) ?? []), way[0]]);
    out.set(e.id, way);
  }
  return out;
}
