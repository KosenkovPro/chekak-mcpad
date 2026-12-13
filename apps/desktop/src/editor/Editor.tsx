import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Compartment, EditorState, Prec, Transaction } from "@codemirror/state";
import type { Extension } from "@codemirror/state";
import {
  EditorView,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import {
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
} from "@codemirror/autocomplete";
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentOnInput,
} from "@codemirror/language";
import { highlightSelectionMatches, selectNextOccurrence } from "@codemirror/search";
import { markdown } from "@codemirror/lang-markdown";
import { languages } from "@codemirror/language-data";

import { mcpadEditorTheme, mcpadHighlighting } from "./editorTheme.ts";
import { caretInProperties, createNoteHeader } from "./noteHeader.ts";
import { previewExtensions, sourceExtensions } from "./livePreview.ts";
import type { EditorMode } from "./livePreview.ts";
import { applyEditorZoom, nextZoom, zoomTheme } from "./zoom.ts";
import { editorText } from "./text.ts";
import { iconMarkup } from "../ui/Icon.tsx";
import { frontmatterBlock } from "../workspace/markdown.ts";
import {
  DEFAULT_SEARCH_OPTIONS,
  buildReplaceAll,
  compilePattern,
  expandReplacement,
  findMatches,
  findNextHit,
} from "./search.ts";
import type { SearchHit, SearchOptions } from "./search.ts";

export interface CursorPosition {
  /** Line of the caret, counted from one. */
  line: number;
  /** Column of the caret, counted from one. */
  column: number;
  /** Number of the selected characters. */
  selected: number;
  /** Number of the lines of the document. */
  lines: number;
  /** Number of the characters of the document. */
  chars: number;
}

/** What the shell can ask of an editor. */
export interface EditorHandle {
  /** Moves the caret to the given line. */
  gotoLine: (line: number) => void;
  /** Opens the search panel. */
  openSearch: (replace?: boolean) => void;
  /** Moves the focus into the editor. */
  focus: () => void;
  /** Switches between the live preview and the source mode. */
  toggleMode: () => void;
}

export interface EditorProps {
  /** Content of the document. */
  value: string;
  /**
   * Identifies the note the content belongs to.
   *
   * Another key means another note: the editor then starts from a clean state
   * instead of replacing the text of the note it showed before.
   */
  documentKey: string;
  /** The name of the note that stands above its text. */
  title?: string;
  /** Whether the editor rejects changes. */
  readOnly?: boolean;
  /** Called on every change, with the new content. */
  onChange?: (value: string) => void;
  /** Called when the caret moves. */
  onCursor?: (position: CursorPosition) => void;
  /** Called when the mode of the editor changes. */
  onModeChange?: (mode: EditorMode) => void;
  /** Whether the search panel may be opened. */
  searchable?: boolean;
  /** Called when the user asks for the line number field. */
  onRequestGotoLine?: () => void;
  /** The size of the letters of the editor. */
  zoom?: number;
  /** The user changed the size of the letters. */
  onZoomChange?: (zoom: number) => void;
  /** Whether the lines of the document are numbered. */
  lineNumbers?: boolean;
}

/** The gutter of the numbers of the lines; an empty list hides the numbers. */
function gutterExtensions(on: boolean): Extension[] {
  return on ? [lineNumbers(), highlightActiveLineGutter()] : [];
}

/**
 * Counts with the right Russian form of the word.
 *
 * `1 совпадение`, `2 совпадения`, `5 совпадений`.
 */
function plural(count: number, one: string, few: string, many: string): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} ${one}`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) {
    return `${count} ${few}`;
  }
  return `${count} ${many}`;
}

/**
 * The text editor.
 *
 * The component owns the CodeMirror instance and keeps it in sync with the
 * `value` property. All colours come from the design tokens, the editor itself
 * contains no colour value.
 *
 * The search panel is a part of MCPad instead of the panel of CodeMirror, so
 * it speaks the language of the application and follows the active theme.
 */
export const Editor = forwardRef<EditorHandle, EditorProps>(function Editor(
  {
    value,
    documentKey,
    title = "",
    readOnly = false,
    onChange,
    onCursor,
    onModeChange,
    searchable = true,
    onRequestGotoLine,
    zoom = 1,
    onZoomChange,
    lineNumbers = true,
  },
  ref,
) {
  const host = useRef<HTMLDivElement | null>(null);
  const view = useRef<EditorView | null>(null);
  const readOnlyCompartment = useRef(new Compartment()).current;
  const previewCompartment = useRef(new Compartment()).current;
  const zoomCompartment = useRef(new Compartment()).current;
  const gutterCompartment = useRef(new Compartment()).current;
  /** The block above the text: the name of the note and its properties. */
  const header = useRef(createNoteHeader(iconMarkup)).current;
  const modeApplied = useRef(false);
  /** The note the editor shows; another key means another note. */
  const keyRef = useRef(documentKey);
  /** The shell is handing its own text over, it is no edit of the user. */
  const outside = useRef(false);

  const onChangeRef = useRef(onChange);
  const onCursorRef = useRef(onCursor);
  const onModeChangeRef = useRef(onModeChange);
  const gotoRequestRef = useRef(onRequestGotoLine);
  const searchableRef = useRef(searchable);
  const zoomRef = useRef(zoom);
  const onZoomChangeRef = useRef(onZoomChange);
  const titleRef = useRef(title);
  const lineNumbersRef = useRef(lineNumbers);
  onChangeRef.current = onChange;
  onCursorRef.current = onCursor;
  onModeChangeRef.current = onModeChange;
  gotoRequestRef.current = onRequestGotoLine;
  searchableRef.current = searchable;
  zoomRef.current = zoom;
  onZoomChangeRef.current = onZoomChange;
  titleRef.current = title;
  lineNumbersRef.current = lineNumbers;

  const [searchOpen, setSearchOpen] = useState(false);
  const [pattern, setPattern] = useState("");
  const [replacement, setReplacement] = useState("");
  const [options, setOptions] = useState<SearchOptions>(DEFAULT_SEARCH_OPTIONS);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [broken, setBroken] = useState(false);
  const [message, setMessage] = useState("");
  const [docVersion, setDocVersion] = useState(0);
  const [mode, setMode] = useState<EditorMode>("preview");

  // A state that is built anew reads the mode and the lock of this moment.
  const modeRef = useRef(mode);
  const readOnlyRef = useRef(readOnly);
  modeRef.current = mode;
  readOnlyRef.current = readOnly;

  const searchInput = useRef<HTMLInputElement | null>(null);
  const replaceInput = useRef<HTMLInputElement | null>(null);

  const patternRef = useRef(pattern);
  const replacementRef = useRef(replacement);
  const optionsRef = useRef(options);
  patternRef.current = pattern;
  replacementRef.current = replacement;
  optionsRef.current = options;

  /** Collects the matches of the current pattern in the given state. */
  const collect = useCallback((state: EditorState) => {
    const compiled = compilePattern(patternRef.current, optionsRef.current);
    if (!compiled) {
      return { hits: [] as SearchHit[], broken: patternRef.current.length > 0 };
    }
    return { hits: findMatches(state.doc.toString(), compiled), broken: false };
  }, []);

  /** Moves the caret to the next or to the previous match. */
  const runSearch = useCallback(
    (backwards: boolean) => {
      const instance = view.current;
      if (!instance) return;

      const found = collect(instance.state);
      if (found.broken || !found.hits.length) return;

      const head = instance.state.selection.main.head;
      const hit = findNextHit(found.hits, head, backwards);
      if (!hit) return;

      instance.dispatch({
        selection: { anchor: hit.from, head: hit.to },
        scrollIntoView: true,
        userEvent: "select.search",
      });
      instance.focus();
    },
    [collect],
  );

  /** Replaces the match under the caret and moves to the next one. */
  const replaceCurrent = useCallback(() => {
    const instance = view.current;
    if (!instance) return;

    const selection = instance.state.selection.main;
    const found = collect(instance.state);
    if (found.broken) return;

    const hit = found.hits.find(
      (item) => item.from === selection.from && item.to === selection.to,
    );
    if (!hit) {
      runSearch(false);
      return;
    }

    const insert = optionsRef.current.regexp
      ? expandReplacement(replacementRef.current, hit)
      : replacementRef.current;

    instance.dispatch({ changes: { from: hit.from, to: hit.to, insert } });
    setMessage("Заменено");

    const next = collect(instance.state);
    const following = findNextHit(next.hits, hit.from + insert.length);
    if (following) {
      instance.dispatch({
        selection: { anchor: following.from, head: following.to },
        scrollIntoView: true,
      });
    }
  }, [collect, runSearch]);

  /** Replaces every match at once. */
  const replaceAll = useCallback(() => {
    const instance = view.current;
    if (!instance) return;

    const found = collect(instance.state);
    if (found.broken || !found.hits.length) return;

    const change = buildReplaceAll(
      instance.state.doc.toString(),
      found.hits,
      replacementRef.current,
      optionsRef.current.regexp,
    );
    if (!change) return;

    instance.dispatch({ changes: { from: change.from, to: change.to, insert: change.insert } });
    setMessage(`Заменено: ${found.hits.length}`);
  }, [collect]);

  /** Opens the search panel and moves the focus into the right field. */
  const openSearch = useCallback((replace?: boolean) => {
    if (!searchableRef.current) return;
    setSearchOpen(true);
    window.setTimeout(() => {
      if (replace) replaceInput.current?.focus();
      else searchInput.current?.focus();
    }, 0);
  }, []);

  /** Closes the search panel and returns the focus to the document. */
  const closeSearch = useCallback(() => {
    setSearchOpen(false);
    view.current?.focus();
  }, []);

  /** Moves the caret to the given line. */
  const gotoLine = useCallback((line: number) => {
    const instance = view.current;
    if (!instance) return;

    const total = instance.state.doc.lines;
    const target = Math.min(Math.max(1, Math.trunc(line)), total);
    const position = instance.state.doc.line(target);

    instance.dispatch({ selection: { anchor: position.from }, scrollIntoView: true });
    instance.focus();
  }, []);

  /**
   * Switches between the live preview and the source mode.
   *
   * The editor keeps its document, its caret and its history: only the layer
   * of the preview is exchanged, therefore the note stays where the user left
   * it.
   */
  const toggleMode = useCallback(() => {
    setMode((current) => (current === "preview" ? "source" : "preview"));
  }, []);

  // The shell shows the mode of the editor it looks at, so the mode is told
  // again whenever this editor becomes the one in front of the user.
  useEffect(() => {
    onModeChangeRef.current?.(mode);
  }, [mode, onModeChange]);

  /** Tells the shell where the caret stands. */
  const reportCursor = useCallback((state: EditorState) => {
    const head = state.selection.main.head;
    const line = state.doc.lineAt(head);
    const selection = state.selection.main;
    onCursorRef.current?.({
      line: line.number,
      column: head - line.from + 1,
      selected: selection.to - selection.from,
      lines: state.doc.lines,
      chars: state.doc.length,
    });
  }, []);

  /** Builds the state of the editor for the given text. */
  const createState = useCallback(
    (doc: string) => {
      // A note with CRLF reaches the editor with its carriage returns, and the
      // places of the properties are counted in the text CodeMirror holds.
      const text = editorText(doc);
      const properties = frontmatterBlock(text);
      // The caret starts with the text of the note, below its properties.
      const anchor = properties ? Math.min(properties.to + 1, text.length) : 0;

      return EditorState.create({
        doc: text,
        selection: { anchor },
        extensions: [
          gutterCompartment.of(gutterExtensions(lineNumbersRef.current)),
          highlightSpecialChars(),
          history(),
          foldGutter(),
          drawSelection(),
          dropCursor(),
          EditorState.allowMultipleSelections.of(true),
          indentOnInput(),
          bracketMatching(),
          closeBrackets(),
          highlightActiveLine(),
          highlightSelectionMatches(),
          EditorView.lineWrapping,
          // The grammar of the language a block of code names is loaded when
          // the block appears, the way the package of the languages does it.
          markdown({ codeLanguages: languages }),
          mcpadEditorTheme,
          mcpadHighlighting,
          header.initial({
            properties,
            caretInside: caretInProperties(properties, [{ from: anchor, to: anchor }]),
            title: titleRef.current,
            showProperties: modeRef.current === "preview",
          }),
          previewCompartment.of(
            modeRef.current === "preview" ? previewExtensions() : sourceExtensions(),
          ),
          zoomCompartment.of(zoomTheme(zoomRef.current)),
          // The caret steps into the properties from below at their end, so the
          // move comes before the one of CodeMirror.
          Prec.high(keymap.of([{ key: "ArrowUp", run: (view) => header.stepIntoProperties(view) }])),
          // The shortcuts of MCPad come first, so they win over the defaults.
          keymap.of([
            { key: "Mod-f", run: () => (openSearch(false), true) },
            { key: "Mod-h", run: () => (openSearch(true), true) },
            { key: "Mod-g", run: () => (gotoRequestRef.current?.(), true) },
            { key: "F3", run: () => (runSearch(false), true) },
            { key: "Shift-F3", run: () => (runSearch(true), true) },
            { key: "Mod-d", run: selectNextOccurrence },
          ]),
          keymap.of([
            ...closeBracketsKeymap,
            ...defaultKeymap,
            ...historyKeymap,
            ...foldKeymap,
            ...completionKeymap,
            indentWithTab,
          ]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              // The text the shell hands over is already its own; only what
              // the user types or pastes is a change of the note.
              if (!outside.current) onChangeRef.current?.(update.state.doc.toString());
              setDocVersion((version) => version + 1);
            }
            if (update.selectionSet || update.docChanged) reportCursor(update.state);
          }),
          readOnlyCompartment.of(EditorState.readOnly.of(readOnlyRef.current)),
        ],
      });
    },
    [gutterCompartment, header, previewCompartment, readOnlyCompartment, reportCursor, zoomCompartment],
  );

  useImperativeHandle(
    ref,
    () => ({
      gotoLine,
      openSearch,
      focus: () => view.current?.focus(),
      toggleMode,
    }),
    [gotoLine, openSearch, toggleMode],
  );

  useEffect(() => {
    if (!host.current) return;

    const instance = new EditorView({ state: createState(value), parent: host.current });
    view.current = instance;

    // The wheel of the mouse with the Ctrl key changes the size of the letters.
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      const next = nextZoom(zoomRef.current, event.deltaY < 0);
      zoomRef.current = next;
      onZoomChangeRef.current?.(next);
    };
    instance.scrollDOM.addEventListener("wheel", onWheel, { passive: false });
    applyEditorZoom(instance.dom, zoomRef.current);

    // The state bar needs the size of the document right away, before the
    // first move of the caret.
    reportCursor(instance.state);

    return () => {
      instance.scrollDOM.removeEventListener("wheel", onWheel);
      instance.destroy();
      view.current = null;
    };
    // The editor is created once and updated through the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The text of the shell reaches the editor without being an edit of the
  // user: another note takes the place of this one, an agent wrote the note,
  // its encoding changed or the rest of a huge file was loaded.
  useEffect(() => {
    const instance = view.current;
    if (!instance) return;

    const switched = keyRef.current !== documentKey;
    keyRef.current = documentKey;
    // The editor holds the text without carriage returns: a note with CRLF
    // is the same text there and must not be written into it again.
    const text = editorText(value);
    if (!switched && instance.state.doc.toString() === text) return;

    if (switched) {
      // Another note starts with a clean state: the history, the caret and
      // the selection of the note before it never leak into this one.
      instance.setState(createState(value));
      setDocVersion((version) => version + 1);
    } else {
      // The same note with another text: the caret follows the change, and
      // the change stays out of the history of the user.
      outside.current = true;
      try {
        instance.dispatch({
          changes: { from: 0, to: instance.state.doc.length, insert: text },
          annotations: Transaction.addToHistory.of(false),
        });
      } finally {
        outside.current = false;
      }
    }

    reportCursor(instance.state);
  }, [createState, documentKey, reportCursor, value]);

  // The size of the letters follows the zoom of the application.
  useEffect(() => {
    const instance = view.current;
    if (!instance) return;
    applyEditorZoom(instance.dom, zoom);
    // A new theme tells CodeMirror to measure the lines of the editor again,
    // therefore the numbers of the gutter follow the height of their lines.
    instance.dispatch({
      effects: zoomCompartment.reconfigure(zoomTheme(zoom)),
    });
  }, [zoom, zoomCompartment]);

  useEffect(() => {
    view.current?.dispatch({
      effects: readOnlyCompartment.reconfigure(EditorState.readOnly.of(readOnly)),
    });
  }, [readOnly, readOnlyCompartment]);

  // The numbers of the lines follow the choice of the application.
  useEffect(() => {
    view.current?.dispatch({
      effects: gutterCompartment.reconfigure(gutterExtensions(lineNumbers)),
    });
  }, [gutterCompartment, lineNumbers]);

  // The mode changes the layer of the editor, not the editor itself: the
  // document, the caret, the selection and the history stay where they are.
  useEffect(() => {
    if (!modeApplied.current) {
      modeApplied.current = true;
      return;
    }
    const instance = view.current;
    if (!instance) return;
    instance.dispatch({
      effects: [
        previewCompartment.reconfigure(
          mode === "preview" ? previewExtensions() : sourceExtensions(),
        ),
        ...header.effects(instance, titleRef.current, mode === "preview"),
      ],
    });
  }, [mode, previewCompartment, header]);

  // The name of the note stands above its text.
  useEffect(() => {
    const instance = view.current;
    if (!instance) return;
    const effects = header.effects(instance, titleRef.current, modeRef.current === "preview");
    if (effects.length > 0) instance.dispatch({ effects });
  }, [header, title]);

  // The matches are counted a moment after the pattern changes, so typing
  // stays smooth even in a big document.
  useEffect(() => {
    if (!searchOpen) return;
    const timer = window.setTimeout(() => {
      const instance = view.current;
      if (!instance) return;
      const found = collect(instance.state);
      setHits(found.hits);
      setBroken(found.broken);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [pattern, options, docVersion, searchOpen, collect]);

  return (
    <div className="editor">
      {searchOpen && (
        <div className="editor-search">
          <div className="editor-search-row">
            <input
              className="editor-search-input"
              ref={searchInput}
              value={pattern}
              placeholder="Найти"
              spellCheck={false}
              onChange={(event) => setPattern(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  runSearch(event.shiftKey);
                }
                if (event.key === "Escape") {
                  event.preventDefault();
                  closeSearch();
                }
              }}
            />
            <label className="editor-search-flag">
              <input
                type="checkbox"
                checked={options.regexp}
                onChange={(event) =>
                  setOptions((current) => ({ ...current, regexp: event.target.checked }))
                }
              />
              .*
            </label>
            <label className="editor-search-flag">
              <input
                type="checkbox"
                checked={options.caseSensitive}
                onChange={(event) =>
                  setOptions((current) => ({
                    ...current,
                    caseSensitive: event.target.checked,
                  }))
                }
              />
              Учитывать регистр
            </label>
            <label className="editor-search-flag">
              <input
                type="checkbox"
                checked={options.wholeWord}
                disabled={options.regexp}
                onChange={(event) =>
                  setOptions((current) => ({
                    ...current,
                    wholeWord: event.target.checked,
                  }))
                }
              />
              Целые слова
            </label>
            <span className="editor-search-count">
              {broken
                ? "Неверное выражение"
                : pattern
                  ? plural(hits.length, "совпадение", "совпадения", "совпадений")
                  : ""}
            </span>
            <button type="button" onClick={() => runSearch(true)} title="Найти раньше">
              ↑
            </button>
            <button type="button" onClick={() => runSearch(false)} title="Найти далее">
              ↓
            </button>
            <button type="button" onClick={closeSearch} title="Закрыть">
              ✕
            </button>
          </div>
          <div className="editor-search-row">
            <input
              className="editor-search-input"
              ref={replaceInput}
              value={replacement}
              placeholder="Заменить на"
              spellCheck={false}
              onChange={(event) => setReplacement(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  replaceCurrent();
                }
                if (event.key === "Escape") {
                  event.preventDefault();
                  closeSearch();
                }
              }}
            />
            <button type="button" onClick={replaceCurrent}>
              Заменить
            </button>
            <button type="button" onClick={replaceAll}>
              Заменить всё
            </button>
            <span className="editor-search-message">{message}</span>
          </div>
        </div>
      )}
      <div className="editor-host" ref={host} />
    </div>
  );
});
