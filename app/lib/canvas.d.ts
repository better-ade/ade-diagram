/** The public types of `ade-diagram/canvas`. `app/src/canvas.ts` is checked against this file. */
export interface CanvasOptions {
  /** The Mermaid text to draw. Drawing it never calls `onChange`. */
  text: string;
  /** The person changed the drawing. `text` is the whole diagram, written again by the canvas.
   * Not called while the drawing is past the size limits of `convert`: the canvas says so until it is undone. */
  onChange(text: string): void;
}

export interface WorkflowCanvas {
  /**
   * Draws other text and starts the undo history again. Does nothing if this text is already shown, so a change can be
   * passed straight back, also with other line ends or without the last one. Called inside `onChange` with other text,
   * it draws that text once the change is finished. Blank text is an empty drawing. Returns why it cannot be drawn, if
   * so; the canvas then shows that and cannot be edited.
   */
  setText(text: string): { message: string; line?: number } | undefined;
  /** Finishes a label that is being typed, calling `onChange`. Call it before saving. */
  commit(): void;
  /** Finishes a label that is being typed, then removes the canvas from the page. Calls after it do nothing. */
  destroy(): void;
}

/** Puts the drawing tools and canvas inside `host`. Needs `ade-diagram/canvas.css`; colours are the `--wf-*` properties. */
export function mountCanvas(host: HTMLElement, options: CanvasOptions): WorkflowCanvas;

/** What the text holds that the canvas does not write back, in words for the person. Empty when nothing would be lost. */
export function losses(text: string): string[];

/** The text of a new workflow: one lane with a Start. */
export const NEW_WORKFLOW: string;
