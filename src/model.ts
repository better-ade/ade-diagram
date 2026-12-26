/** The graph every input format normalizes into. Output generation reads only this. */
export type Shape =
  | "rect" | "round" | "stadium" | "subroutine" | "cylinder" | "circle" | "doublecircle" | "diamond"
  | "hexagon" | "asymmetric" | "parallelogram" | "parallelogram-alt" | "trapezoid" | "trapezoid-alt";

export interface Node {
  id: string;
  label: string;
  shape: Shape;
  subgraph?: string;
  /** Labels this node had before a later line replaced them. */
  earlierLabels?: string[];
}

export interface Edge {
  /** Generated: e1, e2, ... in source order. */
  id: string;
  from: string;
  to: string;
  label?: string;
  style: "solid" | "dotted" | "thick" | "invisible";
  arrow: "forward" | "both" | "none";
}

export interface Subgraph {
  id: string;
  title: string;
  parent?: string;
}

export interface Graph {
  title?: string;
  direction?: "TB" | "TD" | "BT" | "RL" | "LR";
  nodes: Node[];
  edges: Edge[];
  subgraphs: Subgraph[];
  /** Source text of what was read but not interpreted (styling, click, layout). */
  ignored: string[];
}

export type ErrorCode =
  | "EMPTY_INPUT"
  | "UNSUPPORTED_DIAGRAM"
  | "INVALID_SYNTAX"
  | "UNSUPPORTED_SYNTAX"
  | "TOO_LARGE"
  | "TOO_COMPLEX";

export interface ConvertError {
  code: ErrorCode;
  message: string;
  /** 1-based source line, when one line is at fault. */
  line?: number;
}

export class Failure extends Error {
  constructor(readonly detail: ConvertError) {
    super(detail.message);
  }
}

export const LIMITS = {
  bytes: 64 * 1024,
  nodes: 500,
  edges: 1000,
  subgraphs: 200,
  cases: 200,
  steps: 20_000,
} as const;
