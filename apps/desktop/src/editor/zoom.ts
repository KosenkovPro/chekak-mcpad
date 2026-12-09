/**
 * The zoom of the editor.
 *
 * The size of the letters follows the zoom and the wheel of the mouse with
 * the Ctrl key changes it. The zoom belongs to the whole application, not to
 * a single document, therefore it is kept in the storage of the browser and
 * survives the restart.
 */

import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

/** The smallest zoom of the editor. */
export const MIN_ZOOM = 0.6;

/** The biggest zoom of the editor. */
export const MAX_ZOOM = 2.5;

/** One step of the zoom. */
export const ZOOM_STEP = 0.1;

/** The steps of the size of the letters in the themes. */
const STEPS = ["xs", "sm", "md", "lg", "xl", "xxl"] as const;

/** Where the zoom of the editor is kept. */
const STORAGE_KEY = "mcpad.zoom";

/** Holds the zoom inside the allowed borders. */
export function clampZoom(value: number): number {
  if (Number.isNaN(value)) return 1;
  const rounded = Math.round(value * 100) / 100;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, rounded));
}

/**
 * The next zoom of the editor.
 *
 * The wheel of the mouse goes up to make the letters bigger and down to make
 * them smaller.
 */
export function nextZoom(current: number, up: boolean): number {
  return clampZoom(up ? current + ZOOM_STEP : current - ZOOM_STEP);
}

/** Reads the zoom of the previous run. */
export function readZoom(): number {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return 1;
    return clampZoom(Number.parseFloat(raw));
  } catch {
    // A machine that forbids the storage simply starts with the usual size.
    return 1;
  }
}

/** Keeps the zoom for the next run. */
export function saveZoom(value: number): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, String(clampZoom(value)));
  } catch {
    // The zoom is lost, the editor still works.
  }
}

/**
 * The sizes of the letters of the editor for the given zoom.
 *
 * The sizes come from the tokens of the active theme, therefore the editor
 * keeps the proportions of the design whatever the zoom is.
 */
export function editorFontSizes(zoom: number): Record<string, string> {
  const sizes: Record<string, string> = {};
  if (typeof window === "undefined" || typeof document === "undefined") return sizes;

  const root = getComputedStyle(document.documentElement);
  for (const step of STEPS) {
    const raw = root.getPropertyValue(`--mcpad-typography-font-size-${step}`).trim();
    const value = Number.parseFloat(raw);
    if (Number.isFinite(value) && value > 0) {
      sizes[step] = `${Math.round(value * zoom * 100) / 100}px`;
    }
  }
  return sizes;
}

/**
 * Sets the sizes of the letters of the editor on the given element.
 *
 * The sizes are custom properties of the editor, therefore the theme keeps
 * the lead of the colours and the proportions.
 */
export function applyEditorZoom(element: HTMLElement, zoom: number): void {
  for (const [step, size] of Object.entries(editorFontSizes(zoom))) {
    element.style.setProperty(`--mcpad-editor-font-size-${step}`, size);
  }
}

/**
 * The theme of the editor for the given zoom.
 *
 * CodeMirror measures the lines of the editor again whenever its theme
 * changes, therefore the numbers of the gutter stand at the height of their
 * lines after the zoom. The theme holds no colour of its own: the sizes come
 * from the tokens of the active theme.
 */
export function zoomTheme(zoom: number): Extension {
  return EditorView.theme({
    "&": {
      "--mcpad-editor-zoom": String(zoom),
    },
  });
}
