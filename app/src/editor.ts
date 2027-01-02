import {
  type Cell, type CellEditorHandler, type CellState, type CellStyle, type ConnectionHandler, EdgeHandlerConfig, type EventObject, getDefaultPlugins, Graph as MaxGraph,
  HandleConfig, ImageBox, InternalEvent, type InternalMouseEvent, type PanningHandler, Point, Rectangle, UndoManager, VertexHandlerConfig,
} from "@maxgraph/core";
import type { Edge, Graph, Node, Shape } from "../../src/index.js";
import { type Box, HEAD, isLaneId, layout, route, type Side } from "./layout.js";
import { plain, write } from "./write.js";

type Drawing = Omit<Graph, "ignored">;
type Meta =
  | { kind: "node"; key: string; shape: Shape }
  | { kind: "group"; key: string }
  | { kind: "edge"; style: Edge["style"]; arrow: Edge["arrow"] };
export type Kind = "step" | "decision" | "data" | "start" | "end";

// The page's colours, from canvas.css. SVG resolves them as it draws, so a theme change needs no redraw and undo never
// brings an old theme back. Lower case only: maxGraph lower-cases colours.
const INK = "var(--wf_ink)";
const LINE = "var(--wf_line)";
const SELECT = "var(--wf_select)";
const FONT = "system-ui, sans-serif";
const KINDS: Record<Kind, { shape: Shape; label: string }> = {
  step: { shape: "rect", label: "New step" },
  decision: { shape: "diamond", label: "Question?" },
  data: { shape: "cylinder", label: "Data" },
  start: { shape: "stadium", label: "Start" },
  end: { shape: "stadium", label: "End" },
};

const base: CellStyle = { fillColor: "var(--wf_step)", strokeColor: LINE, strokeWidth: 1.5, fontColor: INK, fontSize: 14, fontFamily: FONT };
const LOOK: Partial<Record<Shape, CellStyle>> = {
  diamond: { shape: "rhombus", perimeter: "rhombusPerimeter", fillColor: "var(--wf_decision)" },
  cylinder: { shape: "cylinder", fillColor: "var(--wf_data)" },
  circle: { shape: "ellipse", perimeter: "ellipsePerimeter" },
  doublecircle: { shape: "doubleEllipse", perimeter: "ellipsePerimeter" },
  hexagon: { shape: "hexagon", perimeter: "hexagonPerimeter" },
  round: { rounded: true },
  stadium: { rounded: true, arcSize: 50, fillColor: "var(--wf_event)", fontColor: "var(--wf_event_ink)" },
};
const swimlane: CellStyle = { ...base, shape: "swimlane", fontStyle: 1, startSize: HEAD };
const LANE: CellStyle = { ...swimlane, horizontal: false, fillColor: "var(--wf_lane_head)", swimlaneFillColor: "var(--wf_lane)", strokeColor: "var(--wf_lane_line)" };
const GROUP: CellStyle = { ...swimlane, fillColor: "var(--wf_lane_head)", swimlaneFillColor: "var(--wf_lane)", strokeColor: "var(--wf_lane_line)", dashed: true };
const link = (m: { style: Edge["style"]; arrow: Edge["arrow"] }): CellStyle => ({
  strokeColor: INK, strokeWidth: m.style === "thick" ? 3 : 1.5, dashed: m.style === "dotted", opacity: m.style === "invisible" ? 25 : 100,
  fontColor: INK, fontSize: 13, fontFamily: FONT, labelBackgroundColor: "var(--wf_lane)", edgeStyle: "orthogonalEdgeStyle", rounded: true,
  endArrow: m.arrow === "none" ? "none" : "classic", startArrow: m.arrow === "both" ? "classic" : "none",
});
const PORT: Record<Side, [number, number]> = { left: [0, 0.5], right: [1, 0.5], top: [0.5, 0], bottom: [0.5, 1] };

const pen = document.createElement("canvas").getContext("2d")!;
function size(label: string, shape: Shape): [number, number] {
  pen.font = `14px ${FONT}`;
  const w = Math.ceil(pen.measureText(label).width);
  if (shape === "diamond") return [Math.max(110, w * 1.6 + 40), Math.max(74, w * 0.45 + 44)];
  if (shape === "cylinder") return [Math.max(110, w + 36), 66];
  if (shape === "circle" || shape === "doublecircle") return [Math.max(70, w + 34), Math.max(70, w + 34)];
  if (shape === "stadium") return [Math.max(80, w + 44), 42];
  return [Math.max(110, w + 36), 46];
}

VertexHandlerConfig.selectionColor = EdgeHandlerConfig.selectionColor = SELECT;
VertexHandlerConfig.selectionStrokeWidth = 2;
VertexHandlerConfig.selectionDashed = EdgeHandlerConfig.selectionDashed = false;
HandleConfig.fillColor = SELECT;
HandleConfig.strokeColor = "#ffffff";
const ARROW =
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><circle cx="12" cy="12" r="11" fill="#990f3d"/>' +
  '<path d="M6 12h11M12.5 7.5 17 12l-4.5 4.5" stroke="#fff" stroke-width="2" fill="none"/></svg>';

export interface EditorEvents {
  /** The drawing was changed by the person, not by `load`. */
  onChange(text: string): void;
  onHistory(canUndo: boolean, canRedo: boolean): void;
  onSelect(selection: { count: number; node: boolean }, linking: boolean): void;
}

export class Editor {
  private readonly graph: MaxGraph;
  private readonly undoer = new UndoManager();
  private readonly meta = new WeakMap<Cell, Meta>();
  private title = "";
  private direction: Graph["direction"] = "LR";
  private quiet = false;
  private linkFrom: Cell | undefined;

  constructor(private readonly box: HTMLElement, private readonly events: EditorEvents) {
    const graph = (this.graph = new MaxGraph(box, undefined, getDefaultPlugins()));
    const model = graph.getDataModel();
    model.maintainEdgeParent = false; // keeps the links in the order they were drawn
    InternalEvent.disableContextMenu(box);
    graph.setConnectable(true);
    graph.setAllowDanglingEdges(false);
    graph.setAllowLoops(true);
    graph.setMultigraph(true);
    graph.setHtmlLabels(false); // labels are drawn as text, never as markup
    graph.setDropEnabled(true);
    graph.setSplitEnabled(false);
    graph.setEnterStopsCellEditing(true);
    graph.setCellsBendable(false);
    graph.setEdgeLabelsMovable(false);
    graph.setTooltips(false);
    graph.isCellFoldable = () => false;
    graph.isCellResizable = (c) => this.isGroup(c);
    // A step dropped anywhere in a lane joins it, also on top of an arrow or another step.
    graph.getDropTarget = (cells, evt) => {
      if (cells.some(this.isGroup)) return null;
      const at = graph.getPointForEvent(evt, false);
      const { scale, translate } = graph.getView();
      return graph.getCellAt((at.x + translate.x) * scale, (at.y + translate.y) * scale, null, true, false, (state: CellState) => !this.isGroup(state.cell));
    };

    // A finger on the empty part of a lane scrolls the drawing, and a tap there picks the lane. Its title moves it.
    const pan = graph.getPlugin<PanningHandler>("PanningHandler")!;
    let touched: Cell | null = null;
    pan.setPanningEnabled(true);
    pan.isPanningTrigger = () => false;
    pan.isForcePanningEvent = (me: InternalMouseEvent) => {
      const state = me.getState();
      const e = me.getEvent();
      const finger = e.type.startsWith("touch") || (e as PointerEvent).pointerType === "touch";
      touched = finger && state && this.isLane(state.cell) && me.getGraphX() > state.x + HEAD * graph.getView().scale ? state.cell : null;
      return !!touched;
    };
    pan.addListener(InternalEvent.PAN_END, () => {
      if (touched && Math.hypot(pan.dx, pan.dy) < 6) graph.setSelectionCell(touched);
    });

    // Command+Enter belongs to the page, as Control+Enter does.
    const typing = graph.getPlugin<CellEditorHandler>("CellEditorHandler")!;
    const ends = typing.isStopEditingEvent.bind(typing);
    typing.isStopEditingEvent = (e) => !e.metaKey && ends(e);

    const connect = graph.getPlugin<ConnectionHandler>("ConnectionHandler")!;
    connect.connectImage = new ImageBox("data:image/svg+xml," + encodeURIComponent(ARROW), 24, 24);
    connect.getIconPosition = (_icon, state) => new Point(state.x + state.width - 6, state.y + state.height / 2 - 12);
    const connectable = connect.isConnectableCell.bind(connect);
    connect.isConnectableCell = (c) => !this.isGroup(c) && connectable(c);
    connect.insertEdge = (_parent, _id, _value, from, to) => this.connect(from!, to!);

    model.addListener(InternalEvent.CHANGE, () => { if (!this.quiet) events.onChange(this.toText()); });
    model.addListener(InternalEvent.UNDO, (_: unknown, e: EventObject) => {
      if (this.quiet) return;
      this.undoer.undoableEditHappened(e.getProperty("edit"));
      this.tellHistory();
    });
    // A box grows with its label.
    graph.addListener(InternalEvent.LABEL_CHANGED, (_: unknown, e: EventObject) => {
      const cell = e.getProperty("cell") as Cell;
      const m = this.meta.get(cell);
      if (m?.kind !== "node") return;
      const [w, h] = size(plain(String(cell.value ?? "")), m.shape);
      const g = cell.getGeometry()!.clone();
      model.setGeometry(cell, Object.assign(g, { x: g.x - (w - g.width) / 2, y: g.y - (h - g.height) / 2, width: w, height: h }));
      this.settle();
    });
    for (const change of [InternalEvent.CELLS_MOVED, InternalEvent.CELLS_RESIZED, InternalEvent.CELLS_REMOVED]) {
      graph.addListener(change, () => { if (!this.quiet) this.settle(); });
    }
    // Link: the first box stays remembered until the next pick. Picking anything but one other box cancels.
    graph.getSelectionModel().addListener(InternalEvent.CHANGE, () => {
      const picked = graph.getSelectionCells();
      const from = this.linkFrom;
      this.linkFrom = undefined;
      const to = picked[0];
      if (from && to && picked.length === 1 && to !== from && this.isNode(to) && this.cells().includes(from)) {
        this.connect(from, to);
      }
      this.tell();
    });

    box.tabIndex = 0;
    box.addEventListener("pointerdown", () => { if (!graph.isEditing()) box.focus({ preventScroll: true }); });
    box.addEventListener("keydown", (e) => {
      if (graph.isEditing()) return;
      const key = e.key.toLowerCase();
      if (e.metaKey || e.ctrlKey) {
        if (key !== "z") return;
        e.shiftKey ? this.redo() : this.undo();
      } else if (key === "delete" || key === "backspace") this.remove();
      else if (key === "enter" || key === "f2") this.rename();
      else return;
      e.preventDefault();
      e.stopPropagation(); // the page around it may have the same shortcuts
    });
  }

  private readonly isGroup = (c: Cell | null | undefined): boolean => !!c && this.meta.get(c)?.kind === "group";
  private readonly isNode = (c: Cell | null | undefined): boolean => !!c && this.meta.get(c)?.kind === "node";
  private readonly isLane = (c: Cell): boolean => { const m = this.meta.get(c); return m?.kind === "group" && isLaneId(m.key); };
  private root(): Cell { return this.graph.getDefaultParent(); }
  private change(run: () => void): void { this.graph.getDataModel().batchUpdate(run); }
  private tell(): void {
    const picked = this.graph.getSelectionCells();
    this.events.onSelect({ count: picked.length, node: picked.length === 1 && this.isNode(picked[0]) }, !!this.linkFrom);
  }
  private tellHistory(): void { this.events.onHistory(this.undoer.canUndo(), this.undoer.canRedo()); }
  private cells(parent: Cell = this.root()): Cell[] {
    return parent.getChildCells(true, true).flatMap((c) => (c.isVertex() ? [c, ...this.cells(c)] : [c]));
  }
  private edges(): Cell[] { return this.cells().filter((c) => c.isEdge()); }
  private fresh(prefix: string): string {
    const used = new Set(this.cells().map((c) => (this.meta.get(c) as { key?: string } | undefined)?.key));
    let n = 1;
    while (used.has(prefix + n)) n++;
    return prefix + n;
  }

  private addNode(key: string, label: string, shape: Shape, x: number, y: number, w: number, h: number, parent: Cell): Cell {
    const cell = this.graph.insertVertex({ parent, position: [x, y], size: [w, h], value: label, style: { ...base, ...LOOK[shape] } });
    this.meta.set(cell, { kind: "node", key, shape });
    return cell;
  }
  private addGroup(key: string, label: string, x: number, y: number, w: number, h: number, parent = this.root()): Cell {
    const cell = this.graph.insertVertex({ parent, position: [x, y], size: [w, h], value: label, style: { ...(isLaneId(key) ? LANE : GROUP) } });
    cell.setConnectable(false);
    this.meta.set(cell, { kind: "group", key });
    return cell;
  }
  private addEdge(from: Cell, to: Cell, label = "", look: Pick<Edge, "style" | "arrow"> = { style: "solid", arrow: "forward" }): Cell {
    const edge = this.graph.insertEdge({ parent: this.root(), source: from, target: to, value: label, style: link(look) });
    this.meta.set(edge, { kind: "edge", ...look });
    return edge;
  }
  private connect(from: Cell, to: Cell): Cell {
    let edge!: Cell;
    this.change(() => {
      edge = this.addEdge(from, to, this.exitLabel(from));
      this.routes();
    });
    return edge;
  }
  /** A decision's first two exits start as "yes" and "no". */
  private exitLabel(from: Cell): string {
    const m = this.meta.get(from);
    if (m?.kind !== "node" || m.shape !== "diamond") return "";
    const had = this.edges().filter((e) => e.source === from).map((e) => plain(String(e.value ?? "")).toLowerCase());
    return ["yes", "no"].find((l) => !had.includes(l)) ?? "";
  }

  /** Picks the sides every link uses from where the boxes are now. */
  private routes(): void {
    const model = this.graph.getDataModel();
    const [boxes, decisions, name] = [new Map<string, Box>(), new Set<string>(), new Map<Cell, string>()];
    const walk = (parent: Cell, dx: number, dy: number) => {
      for (const c of parent.getChildCells(true, false)) {
        const [m, g] = [this.meta.get(c), c.getGeometry()!];
        if (m?.kind === "group") walk(c, dx + g.x, dy + g.y);
        if (m?.kind !== "node") continue;
        name.set(c, m.key);
        boxes.set(m.key, { x: dx + g.x, y: dy + g.y, w: g.width, h: g.height });
        if (m.shape === "diamond") decisions.add(m.key);
      }
    };
    walk(this.root(), 0, 0);
    const edges = this.edges().filter((e) => name.has(e.source!) && name.has(e.target!));
    const ways = route(edges.map((e, i) => ({ id: String(i), from: name.get(e.source!)!, to: name.get(e.target!)! })), boxes, decisions);
    edges.forEach((e, i) => {
      const way = ways.get(String(i));
      if (!way) return;
      const [[exitX, exitY], [entryX, entryY]] = [PORT[way[0]], PORT[way[1]]];
      const s = e.style;
      if (s.exitX !== exitX || s.exitY !== exitY || s.entryX !== entryX || s.entryY !== entryY) model.setStyle(e, { ...s, exitX, exitY, entryX, entryY });
    });
  }

  /** Lanes stay one stack: same left edge and width, no gaps, tall enough for their steps. Other groups go below. */
  private settle(): void {
    this.change(() => {
      this.stack();
      this.routes();
    });
  }
  private stack(): void {
    const model = this.graph.getDataModel();
    const top = this.root().getChildCells(true, false);
    const lanes = top.filter(this.isLane).sort((a, b) => a.getGeometry()!.y - b.getGeometry()!.y);
    if (!lanes.length) return;
    let width = 640;
    const tall = new Map<Cell, number>();
    for (const lane of lanes) {
      const kids = lane.getChildCells(true, false).filter((c) => c.isVertex());
      for (const k of kids) {
        const g = k.getGeometry()!;
        const [x, y] = [Math.max(g.x, HEAD + 10), Math.max(g.y, 12)];
        if (x !== g.x || y !== g.y) model.setGeometry(k, Object.assign(g.clone(), { x, y }));
      }
      const boxes = kids.map((k) => k.getGeometry()!);
      width = Math.max(width, lane.getGeometry()!.width, ...boxes.map((b) => b.x + b.width + 26));
      tall.set(lane, Math.max(lane.getGeometry()!.height, 110, ...boxes.map((b) => b.y + b.height + 20)));
    }
    const x = Math.min(...lanes.map((l) => l.getGeometry()!.x));
    let y = Math.min(...lanes.map((l) => l.getGeometry()!.y));
    const start = y;
    for (const lane of lanes) {
      const g = lane.getGeometry()!;
      const height = tall.get(lane)!;
      if (g.x !== x || g.y !== y || g.width !== width || g.height !== height) model.setGeometry(lane, Object.assign(g.clone(), { x, y, width, height }));
      y += height;
    }
    for (const c of top) {
      const g = c.getGeometry();
      if (this.isLane(c) || !this.isGroup(c) || !g) continue;
      if (g.y < y && g.y + g.height > start && g.x < x + width && g.x + g.width > x) model.setGeometry(c, Object.assign(g.clone(), { y: y + 26 }));
    }
  }

  /** The drawing as the converter's graph. */
  private drawing(): Drawing {
    const g: Drawing = { ...(plain(this.title) ? { title: this.title } : {}), direction: this.direction, nodes: [], edges: [], subgraphs: [] };
    const keyOf = (c: Cell) => (this.meta.get(c) as { key: string }).key;
    const walk = (parent: Cell, group?: string) => {
      const kids = parent.getChildCells(true, false);
      const y = (c: Cell) => (this.isLane(c) ? c.getGeometry()!.y : Infinity);
      const ordered = [...kids].sort((a, b) => (y(a) === y(b) ? 0 : y(a) - y(b)));
      for (const c of ordered) {
        const m = this.meta.get(c);
        const label = plain(String(c.value ?? "")) || "Untitled";
        if (m?.kind === "node") g.nodes.push({ id: m.key, label, shape: m.shape, ...(group ? { subgraph: group } : {}) });
        if (m?.kind === "group") {
          g.subgraphs.push({ id: m.key, title: label, ...(group ? { parent: group } : {}) });
          walk(c, m.key);
        }
      }
    };
    walk(this.root());
    for (const e of this.edges()) {
      const m = this.meta.get(e);
      if (m?.kind !== "edge" || !e.source || !e.target) continue;
      g.edges.push({ id: `e${g.edges.length + 1}`, from: keyOf(e.source), to: keyOf(e.target), label: plain(String(e.value ?? "")), style: m.style, arrow: m.arrow });
    }
    return g;
  }
  toText(): string { return write(this.drawing()); }

  /** Draws a graph from scratch. The undo history starts again. */
  load(graph: Drawing): void {
    this.quiet = true;
    try {
      this.graph.stopEditing(true);
      this.graph.clearSelection();
      this.change(() => this.draw(graph));
    } finally {
      this.quiet = false;
    }
    this.undoer.clear();
    this.tellHistory();
    this.fit();
    this.tell();
  }
  private draw(graph: Drawing): void {
    this.graph.removeCells(this.root().getChildCells(true, true), true);
    this.title = graph.title ?? "";
    this.direction = graph.direction ?? "TD";
    const at = layout({ ...graph, ignored: [] }, (n: Node) => size(n.label, n.shape));
    const made = new Map<string, Cell>();
    const origin = (group?: string) => (group ? at.groups.get(group)! : { x: 0, y: 0 });
    for (const s of graph.subgraphs) {
      const [b, o] = [at.groups.get(s.id)!, origin(s.parent)];
      made.set("g:" + s.id, this.addGroup(s.id, s.title, b.x - o.x, b.y - o.y, b.w, b.h, s.parent ? made.get("g:" + s.parent)! : undefined));
    }
    for (const n of graph.nodes) {
      const [b, o] = [at.nodes.get(n.id)!, origin(n.subgraph)];
      made.set(n.id, this.addNode(n.id, n.label, n.shape, b.x - o.x, b.y - o.y, b.w, b.h, n.subgraph ? made.get("g:" + n.subgraph)! : this.root()));
    }
    for (const e of graph.edges) this.addEdge(made.get(e.from)!, made.get(e.to)!, e.label ?? "", e);
    this.routes();
  }

  /** Lays the drawing out again. One step to undo. */
  tidy(): void {
    const now = this.drawing();
    this.graph.clearSelection();
    this.change(() => this.draw(now));
    this.fit();
  }

  add(kind: Kind): void {
    const { shape, label } = KINDS[kind];
    const [w, h] = size(label, shape);
    const picked = this.graph.getSelectionCells();
    const one = picked.length === 1 ? picked[0]! : undefined;
    const before = one && this.isNode(one) ? one : undefined;
    const lane = one && this.isGroup(one) ? one : this.root().getChildCells(true, false).find(this.isLane);
    const parent = before ? before.getParent()! : (lane ?? this.root());
    const kids = parent.getChildCells(true, false).filter((c) => c.isVertex()).map((c) => c.getGeometry()!);
    let x = before ? before.getGeometry()!.x + before.getGeometry()!.width + 70 : Math.max(HEAD + 26, ...(parent === this.root() ? [] : kids.map((g) => g.x + g.width + 70)));
    let y = before ? before.getGeometry()!.y + (before.getGeometry()!.height - h) / 2 : 40;
    if (parent === this.root() && !before) x = 40;
    while (kids.some((g) => x < g.x + g.width + 16 && x + w + 16 > g.x && y < g.y + g.height + 16 && y + h + 16 > g.y)) y += 24;
    let cell!: Cell;
    this.change(() => {
      cell = this.addNode(this.fresh("n"), label, shape, x, y, w, h, parent);
      if (before && kind !== "start") this.addEdge(before, cell, this.exitLabel(before));
      this.settle();
    });
    this.show(cell);
  }
  addLane(): void {
    const lanes = this.root().getChildCells(true, false).filter(this.isLane);
    const end = Math.max(0, ...lanes.map((l) => l.getGeometry()!.y + l.getGeometry()!.height));
    let cell!: Cell;
    this.change(() => {
      cell = this.addGroup(this.fresh("lane"), "Person or team", lanes[0]?.getGeometry()!.x ?? 0, end, 640, 110);
      this.graph.orderCells(true, [cell]);
      this.settle();
    });
    this.show(cell);
  }
  addOutOfScope(): void {
    const end = Math.max(0, ...this.root().getChildCells(true, false).filter((c) => c.isVertex()).map((c) => c.getGeometry()!.y + c.getGeometry()!.height));
    let cell!: Cell;
    this.change(() => {
      cell = this.addGroup(this.fresh("g"), "Out of scope", 0, end + 26, 260, 130);
      this.graph.orderCells(true, [cell]);
    });
    this.show(cell);
  }
  private show(cell: Cell): void {
    this.graph.setSelectionCell(cell);
    this.graph.scrollCellToVisible(cell);
  }

  /** Starts a link from the selected box, or cancels one. */
  link(): void {
    const c = this.graph.getSelectionCells()[0];
    this.linkFrom = !this.linkFrom && this.isNode(c) ? c : undefined;
    this.tell();
  }
  rename(): void {
    const c = this.graph.getSelectionCells()[0];
    if (c) this.graph.startEditingAtCell(c);
  }
  remove(): void { this.graph.removeCells(this.graph.getSelectionCells(), true); }
  setTitle(title: string): void {
    this.title = title;
    this.events.onChange(this.toText());
  }
  /** Ends a label edit, keeping what was typed. */
  commit(): void { this.graph.stopEditing(false); }
  destroy(): void {
    this.commit();
    this.quiet = true;
    this.graph.destroy();
  }
  undo(): void {
    this.undoer.undo();
    this.tellHistory();
  }
  redo(): void {
    this.undoer.redo();
    this.tellHistory();
  }

  /** Shows the whole drawing if its text stays readable; a wider one scrolls. */
  fit(): void {
    const view = this.graph.getView();
    view.scaleAndTranslate(1, 0, 0);
    const b: Rectangle = this.graph.getGraphBounds();
    if (!b.width) return;
    const [w, h] = [this.box.clientWidth, this.box.clientHeight];
    const s = Math.max(0.7, Math.min(1, (w - 32) / b.width, (h - 32) / b.height));
    view.scaleAndTranslate(s, -b.x + Math.max(16, (w - b.width * s) / 2) / s, -b.y + 16 / s);
    this.box.scrollTo(0, 0);
  }
}
