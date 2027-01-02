import type { Extension } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import type { Computed, Signal } from '@pyreon/reactivity'

// ─── Editor config ───────────────────────────────────────────────────────────

export type EditorLanguage =
  | 'javascript'
  | 'typescript'
  | 'jsx'
  | 'tsx'
  | 'html'
  | 'css'
  | 'json'
  | 'markdown'
  | 'python'
  | 'rust'
  | 'sql'
  | 'xml'
  | 'yaml'
  | 'cpp'
  | 'java'
  | 'go'
  | 'php'
  | 'ruby'
  | 'shell'
  | 'plain'

export type EditorTheme = 'light' | 'dark' | Extension

export interface EditorConfig {
  /** Initial value */
  value?: string
  /** Language for syntax highlighting — lazy-loaded */
  language?: EditorLanguage
  /** Theme — 'light', 'dark', or a custom CodeMirror theme extension. Absent: 'light', or the app's colour mode (`<PyreonUI mode>` / `<ColorModeProvider mode>`) when a mounted `<CodeEditor>` sits below one. */
  theme?: EditorTheme
  /** Show line numbers — default: true */
  lineNumbers?: boolean
  /** Read-only mode — default: false */
  readOnly?: boolean
  /**
   * Whether the editor content is user-interactive — default: true. Sets
   * `EditorView.editable` (live-reconfigurable via `editor.editable.set()`).
   * Distinct from `readOnly`: `editable: false` removes `contenteditable`
   * entirely (no cursor, no focus — a pure display surface), while
   * `readOnly: true` keeps the cursor/selection but blocks user-input
   * transactions (`EditorState.readOnly`).
   */
  editable?: boolean
  /** Enable code folding — default: true */
  foldGutter?: boolean
  /** Enable bracket matching — default: true */
  bracketMatching?: boolean
  /** Enable autocomplete — default: true */
  autocomplete?: boolean
  /**
   * Enable search (Cmd/Ctrl+F) — default: true. `false` omits the search
   * keymap and selection-match highlighting; the programmatic
   * `openSearchPanel(editor)` helper still works (deliberate escape hatch).
   */
  search?: boolean
  /** Enable lint/diagnostics — default: false */
  lint?: boolean
  /** Enable indent guides — default: true */
  highlightIndentGuides?: boolean
  /** Vim key bindings. Needs `@replit/codemirror-vim` in the app. Default: false */
  vim?: boolean
  /** Has no effect for now: the Emacs package loses its key bindings in a production bundle. Default: false */
  emacs?: boolean
  /** Tab size — default: 2 */
  tabSize?: number
  /** Enable line wrapping — default: false */
  lineWrapping?: boolean
  /**
   * Accessible name for the editor. CodeMirror's content area is a
   * `role="textbox"` but has no name unless one is supplied — a screen reader
   * otherwise announces just "edit text, multiline". Set on the content DOM via
   * `aria-label`. Defaults to `"Code editor"`; override with something specific
   * like `"TypeScript source"` or the field's purpose.
   */
  ariaLabel?: string
  /** Placeholder text when empty */
  placeholder?: string
  /** Enable minimap — default: false */
  minimap?: boolean
  /**
   * Content Security Policy nonce for the stylesheet CodeMirror injects.
   *
   * CodeMirror writes its theme and layout CSS into a `<style>` element in the
   * document `<head>` (generated class names, so there is no static file to
   * load instead). Under `style-src` without `'unsafe-inline'` that element is
   * refused and the editor renders unstyled, unless it carries the page's
   * nonce: pass the same value as the `'nonce-…'` source in the policy. Sets
   * CodeMirror's `EditorView.cspNonce`.
   */
  nonce?: string | undefined
  /** Additional CodeMirror extensions */
  extensions?: Extension[]
  /** Called when value changes */
  onChange?: (value: string) => void
  /**
   * Called if mounting the CodeMirror engine fails — a throwing extension or a
   * failed dynamic import of a language grammar. Without this, a mount failure
   * surfaces only as an unhandled promise rejection (the editor silently never
   * mounts). When provided it takes the error; otherwise a `[Pyreon]`-prefixed
   * message is logged in development.
   */
  onError?: (error: Error) => void
}

// ─── Editor instance ─────────────────────────────────────────────────────────

export interface EditorInstance {
  /** Current editor value — reactive signal */
  value: Signal<string>
  /** Current language — reactive signal */
  language: Signal<EditorLanguage>
  /** Current theme — reactive signal */
  theme: Signal<EditorTheme>
  /** Read-only state — reactive signal */
  readOnly: Signal<boolean>
  /**
   * Whether the editor content is user-interactive — reactive signal backing
   * `EditorView.editable`. See `EditorConfig.editable` for the
   * editable-vs-readOnly distinction.
   */
  editable: Signal<boolean>
  /** Cursor position — reactive */
  cursor: Computed<{ line: number; col: number }>
  /** Current selection — reactive */
  selection: Computed<{ from: number; to: number; text: string }>
  /** Line count — reactive */
  lineCount: Computed<number>
  /** Whether the editor has focus — reactive */
  focused: Signal<boolean>
  /** The underlying CodeMirror EditorView — null until mounted */
  view: Signal<EditorView | null>
  /** Focus the editor */
  focus: () => void
  /** Insert text at cursor */
  insert: (text: string) => void
  /** Replace selection */
  replaceSelection: (text: string) => void
  /** Select a range */
  select: (from: number, to: number) => void
  /** Select all */
  selectAll: () => void
  /** Go to a specific line */
  goToLine: (line: number) => void
  /** Undo */
  undo: () => void
  /** Redo */
  redo: () => void
  /** Fold all */
  foldAll: () => void
  /** Unfold all */
  unfoldAll: () => void
  /** Set diagnostics (lint errors/warnings) */
  setDiagnostics: (diagnostics: Diagnostic[]) => void
  /** Clear all diagnostics */
  clearDiagnostics: () => void
  /** Highlight a specific line (e.g., error line, current execution) */
  highlightLine: (line: number, className: string) => void
  /** Clear all line highlights */
  clearLineHighlights: () => void
  /** Set gutter markers (breakpoints, error icons) */
  setGutterMarker: (line: number, marker: GutterMarker) => void
  /** Clear all gutter markers */
  clearGutterMarkers: () => void
  /** Add a custom keybinding */
  addKeybinding: (key: string, handler: () => boolean | undefined) => void
  /** Get the text of a specific line */
  getLine: (line: number) => string
  /** Get word at cursor position */
  getWordAtCursor: () => string
  /** Scroll to a specific position */
  scrollTo: (pos: number) => void
  /** The editor configuration */
  config: EditorConfig
  /** Dispose — clean up view and listeners */
  dispose: () => void
}

// ─── Diagnostic ──────────────────────────────────────────────────────────────

export interface Diagnostic {
  /** Start position (character offset) */
  from: number
  /** End position (character offset) */
  to: number
  /** Severity */
  severity: 'error' | 'warning' | 'info' | 'hint'
  /** Message */
  message: string
  /** Optional source (e.g., "typescript", "eslint") */
  source?: string
}

// ─── Gutter marker ───────────────────────────────────────────────────────────

export interface GutterMarker {
  /** CSS class for the marker element */
  class?: string
  /** Text content (e.g., emoji or icon) */
  text?: string
  /** Tooltip on hover */
  title?: string
}

// ─── Component props ─────────────────────────────────────────────────────────

export interface CodeEditorProps {
  /** The editor to show. Read once: it is mounted into the element. For another one, make another `<CodeEditor>`. */
  instance: EditorInstance
  style?: string
  class?: string
}

export interface DiffEditorProps {
  /** Original (left) content */
  original: string | Signal<string>
  /** Modified (right) content */
  modified: string | Signal<string>
  /** Language for both panels */
  language?: EditorLanguage
  /** Theme */
  theme?: EditorTheme
  /**
   * Show a unified (inline) diff instead of side-by-side — default: false.
   * Renders ONE editor (the modified document) with the original shown as
   * deleted-chunk widgets via @codemirror/merge's `unifiedMergeView`. When
   * `readOnly` is false the unified view shows per-chunk accept/reject
   * controls.
   */
  inline?: boolean
  /** Read-only — default: true */
  readOnly?: boolean
  style?: string
  class?: string
  /**
   * Content Security Policy nonce for the stylesheet CodeMirror injects.
   *
   * CodeMirror writes its theme and layout CSS into a `<style>` element in the
   * document `<head>` (generated class names, so there is no static file to
   * load instead). Under `style-src` without `'unsafe-inline'` that element is
   * refused and the diff view renders unstyled, unless it carries the page's
   * nonce: pass the same value as the `'nonce-…'` source in the policy. Sets
   * CodeMirror's `EditorView.cspNonce`.
   */
  nonce?: string | undefined
  /**
   * Called if building the diff view fails (a failed language-grammar import or
   * a throwing extension). Without this, the failure surfaces only as an
   * unhandled promise rejection; otherwise a `[Pyreon]` message logs in dev.
   */
  onError?: (error: Error) => void
}

// ─── Tabs ────────────────────────────────────────────────────────────────────

export interface Tab {
  /** Unique tab identifier — defaults to name */
  id?: string
  /** File name displayed in the tab */
  name: string
  /** Language for syntax highlighting */
  language?: EditorLanguage
  /** File content */
  value: string
  /** Whether the tab has unsaved changes */
  modified?: boolean
  /** Whether the tab can be closed — default: true */
  closable?: boolean
}

export interface TabbedEditorConfig {
  /** Initial tabs */
  tabs?: Tab[]
  /** Theme — 'light', 'dark', or custom */
  theme?: EditorTheme
  /** Editor config applied to all tabs */
  editorConfig?: Omit<EditorConfig, 'value' | 'language' | 'theme'>
}

export interface TabbedEditorInstance {
  /** The underlying editor instance */
  editor: EditorInstance
  /** All open tabs — reactive */
  tabs: Signal<Tab[]>
  /** Active tab — reactive */
  activeTab: Computed<Tab | null>
  /** Active tab ID — reactive */
  activeTabId: Signal<string>
  /** Open a new tab (or switch to it if already open) */
  openTab: (tab: Tab) => void
  /** Close a tab by ID */
  closeTab: (id: string) => void
  /** Switch to a tab by ID */
  switchTab: (id: string) => void
  /** Rename a tab */
  renameTab: (id: string, name: string) => void
  /** Mark a tab as modified/saved */
  setModified: (id: string, modified: boolean) => void
  /** Reorder tabs */
  moveTab: (fromIndex: number, toIndex: number) => void
  /** Get tab by ID */
  getTab: (id: string) => Tab | undefined
  /** Close all tabs */
  closeAll: () => void
  /** Close all tabs except the given one */
  closeOthers: (id: string) => void
  /** Dispose */
  dispose: () => void
}

export interface TabbedEditorProps {
  /** The tabs and their editor. Read once, like the `instance` of a `<CodeEditor>`. */
  instance: TabbedEditorInstance
  style?: string
  class?: string
}
