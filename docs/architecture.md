# Architecture

One package at the repo root. No runtime dependencies.

```
source text -> src/mermaid.ts (strict flowchart reader) -> Graph (src/model.ts) -> src/render.ts -> prompt
                                                                     src/index.ts: the public contract
```

- Output generation reads only `Graph`, so a second input format (mxGraph XML, Phase 2) adds a reader only.
- The converter is pure and deterministic: no model, network, filesystem, clock or DOM.
- Diagram text is untrusted. It reaches the prompt only through `quote()` in `src/render.ts`; ids are restricted
  to letters, digits, `_`, `-` and `.` by the reader.
- **Own reader, not Mermaid's parser.** `mermaid@11.17.2` in plain Node fails with
  `DOMPurify.addHook is not a function` (tried 2026-12-26), so it needs a DOM. The trade-off: a valid Mermaid
  construct the reader does not know returns `INVALID_SYNTAX` or `UNSUPPORTED_SYNTAX`, never a partial prompt.
- No third-party code is vendored. If Phase 2 embeds draw.io or maxGraph (Apache-2.0), keep their LICENSE and
  NOTICE files.

## Verification command

Approved by the owner on 2026-12-26. From the repo root, must exit 0:

```sh
npm ci && npx tsc --noEmit && npx vitest run && npm run build
```

Golden fixtures in `test/fixtures/` are compared byte for byte.
