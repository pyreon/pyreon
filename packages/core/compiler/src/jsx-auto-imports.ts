/**
 * The elements a `.tsx` file uses without importing them. The Vite plugin adds their imports, and the native compiler reads
 * such a tag as the element of the same package, so one file works on every target.
 *
 * It has a subpath of its own (`@pyreon/compiler/jsx-auto-imports`), because both read this one list.
 */
export interface JsxAutoImport {
  readonly source: string
  readonly names: readonly string[]
}

export const JSX_AUTO_IMPORTS: readonly JsxAutoImport[] = [
  {
    source: '@pyreon/primitives',
    names: ['Stack', 'Inline', 'Text', 'Button', 'Press', 'Field', 'Toggle'],
  },
  { source: '@pyreon/core', names: ['For', 'Show'] },
  // A file that imports `@pyreon/runtime-dom` counts as web-only for the native compiler, so a shared one cannot import it.
  { source: '@pyreon/runtime-dom', names: ['TransitionGroup'] },
]
