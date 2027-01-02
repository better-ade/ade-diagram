# Surfaces and the output contract

One converter. Surfaces call it and hold no conversion logic of their own.

## Contract (`CONTRACT_VERSION = 1`)

```ts
import { convert, CONTRACT_VERSION, LIMITS } from "ade-diagram";

function convert(source: string): { prompt: string } | { error: ConvertError };
interface ConvertError { code: ErrorCode; message: string; line?: number }
```

Exactly one of `prompt` or `error` is set. `convert` does not throw for bad input.

| `code` | When |
|---|---|
| `EMPTY_INPUT` | Nothing but blank lines and comments, or no nodes |
| `UNSUPPORTED_DIAGRAM` | Not a `flowchart` / `graph` |
| `INVALID_SYNTAX` | A line the reader cannot read |
| `UNSUPPORTED_SYNTAX` | Valid Mermaid the reader does not cover: `@` syntax, links to a subgraph, multi-line `accDescr` |
| `TOO_LARGE` | Over 64 KiB, 500 nodes, 1000 links or 200 subgraphs (`LIMITS`) |
| `TOO_COMPLEX` | Over 200 routes, or the search budget |

Stable: the result shape, the error codes, and the prompt's section headings in order (Why, Actors, Systems and
components, Entities and data, Flows, Capabilities, Constraints, Non-goals, Success signal, Assumptions, Open
Questions, Source map). Wording inside sections may change between releases, so do not parse it.
`message` is fixed text from this package and never contains diagram text.

`parse(source)` returns the graph model (`{ graph }` or `{ error }`); it is not needed by surfaces. A readable
diagram with no nodes is an empty graph there, and `EMPTY_INPUT` only from `convert`.

## Workflows: lanes, Start and End

- A subgraph whose id is `lane` and a number (`lane1`, `lane-2`) is a person or team. They become the actors, with the
  steps in their lane, and a link between two lanes is a handoff. Any other subgraph is a system boundary.
- A round, stadium or circle node labelled Start, Begin, End, Stop or Finish is an event, not an actor or a system. In
  a diagram with lanes, so is any round node that starts or ends the flow.
- Example: `test/fixtures/workflow.mmd` and its `.prompt.md`.

## Workflow app (`app/`)

Draw a workflow or type Mermaid; the prompt is written as you go. Run it with `npm ci && npm run dev` in `app/`.

The canvas is also in the package, for other apps (`app/lib/canvas.d.ts` is its contract):

```ts
import { losses, mountCanvas, NEW_WORKFLOW } from "ade-diagram/canvas"; // about 560 KB: load it only when needed
import "ade-diagram/canvas.css";
const canvas = mountCanvas(host, { text, onChange: (next) => save(next) });
```

- `host` needs a height and must be visible when a text is drawn: the drawing is fitted to it.
- Drawing a text never calls `onChange`. The first change rewrites the whole text, so show `losses(text)` to the person
  before it. Call `commit()` before saving and `destroy()` when done.
- Text that cannot be read shows its error and cannot be edited.
- Colours are the `--wf-*` properties in `app/src/canvas.css`, set on any element around it, also while it is open.
- Works under `script-src 'self'`; needs `style-src 'unsafe-inline'` and `img-src data:`.
- Ship `dist/canvas/THIRD-PARTY-NOTICES.txt` with your app.

## ade-terminal "Spec this diagram" (CAP-6, built in the ade-terminal repo)

1. Call `convert` on the current editor content, unsaved changes included.
2. On `error`, show `message` (and `line`); write nothing.
3. On `prompt`, write `<name>.spec-prompt.md` beside the diagram, never overwriting (`-2`, `-3`), and open it.

Until a release is published, depend on a packed tarball (`npm pack`).
