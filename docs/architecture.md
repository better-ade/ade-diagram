# Architecture

Two packages. The converter is at the repo root and has no runtime dependencies. The workflow app is in `app/`, has its
own `package.json` and lockfile, and imports the converter's source. Nothing in the root depends on `app/`.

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
- No third-party code is vendored. The app's build contains maxGraph (Apache-2.0); its LICENSE and NOTICE text ship in
  `app/public/THIRD-PARTY-NOTICES.txt`. Update that file when the maxGraph version changes.

## Workflow app (`app/`)

```
canvas (src/editor.ts, maxGraph) -> Graph -> src/write.ts -> Mermaid text -> convert() -> prompt
typed Mermaid text -> parse() -> Graph -> src/layout.ts -> canvas
```

- The Mermaid text is the document: it is what is saved in the browser, copied, and converted. The app holds no
  conversion logic. Positions are not saved; `layout()` places the shapes again when text is opened.
- `canvas.ts` is the part other apps install: the tools and the canvas, without the page. `main.ts` is the page around
  it. `vite.canvas.config.ts` builds it into `dist/canvas/` with maxGraph inside, so the package has no dependencies.
- `write.ts` and `layout.ts` are pure and tested without a browser. `parse(write(graph))` gives the same graph, except
  that a label's double quotes and backticks become single quotes, and a backslash in the title becomes a slash.
- Labels are drawn as SVG text, never as HTML. The app makes no network calls of its own.

## Verification command

Approved by the owner on 2026-12-26; the app's part added with approval on 2027-01-01. From the repo root, must exit 0
(the browser tests need Google Chrome):

```sh
npm ci && npx tsc --noEmit && npx vitest run && npm run build &&
  cd app && npm ci && npm run typecheck && npm run e2e
```

Golden fixtures in `test/fixtures/` are compared byte for byte. `vitest` also runs the unit tests in
`app/test/`, and `npm run e2e` builds the app and the installable canvas before testing them. `WEBKIT=1 npm run e2e` also runs the tests in Apple's engine, once
`npx playwright install webkit` has been run; CI does not.
