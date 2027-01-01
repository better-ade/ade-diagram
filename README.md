# ade-diagram

Internal ADE tool: turns a Mermaid flowchart into a draft spec prompt for `bmad-spec`. Deterministic and offline,
with no model: the draft lists what the diagram says, marks what it inferred and asks about what it left out.

```ts
import { convert } from "ade-diagram";
const { prompt, error } = convert("flowchart TD\n  U[Customer] --> API[Order API]");
```

To draw a workflow instead of writing Mermaid, run the app: `cd app && npm ci && npm run dev`.

- Contract and errors: `docs/surfaces.md`
- Design and verification command: `docs/architecture.md`
- Example: `test/fixtures/order-submission.mmd` and its `.prompt.md`
