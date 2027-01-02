/**
 * The stable contract every surface calls. See docs/surfaces.md.
 * Pure and deterministic: no network, filesystem, clock, DOM or model.
 */
import { parseMermaid } from "./mermaid.js";
import { Failure, LIMITS, type ConvertError, type Graph } from "./model.js";
import { render } from "./render.js";

export { LIMITS };
export type { ConvertError, ErrorCode, Edge, Graph, Node, Shape, Subgraph } from "./model.js";

/** Bumped when the shape of `convert`'s input or result changes incompatibly. */
export const CONTRACT_VERSION = 1;

export type ParseResult = { graph: Graph; error?: never } | { error: ConvertError; graph?: never };
export type ConvertResult = { prompt: string; error?: never } | { error: ConvertError; prompt?: never };

function utf8Length(text: string): number {
  let bytes = 0;
  for (const c of text) {
    const n = c.codePointAt(0)!;
    bytes += n < 0x80 ? 1 : n < 0x800 ? 2 : n < 0x10000 ? 3 : 4;
  }
  return bytes;
}

function read(source: string): Graph {
  if (source.length > LIMITS.bytes || utf8Length(source) > LIMITS.bytes) {
    throw new Failure({ code: "TOO_LARGE", message: `The diagram is over ${LIMITS.bytes} bytes.` });
  }
  // Blank lines and comments only.
  if (source.split(/\r\n|\r|\n/).every((l) => /^\s*(%%(?!\{)[^]*)?$/.test(l))) {
    throw new Failure({ code: "EMPTY_INPUT", message: "The diagram is empty." });
  }
  return parseMermaid(source);
}

function guard<T>(run: () => T): T | { error: ConvertError } {
  try {
    return run();
  } catch (e) {
    if (e instanceof Failure) return { error: e.detail };
    throw e;
  }
}

export function parse(source: string): ParseResult {
  return guard(() => ({ graph: read(source) }));
}

export function convert(source: string): ConvertResult {
  return guard(() => {
    const graph = read(source);
    if (graph.nodes.length === 0) throw new Failure({ code: "EMPTY_INPUT", message: "The diagram has no nodes." });
    return { prompt: render(graph) };
  });
}
