import type { HighlightedCode } from './example-code'

/**
 * Where the code of every live example is. Its own module, loaded on the first
 * "Show code" click: the list alone is larger than the button.
 */
const codes = import.meta.glob<HighlightedCode>('../examples/**/*.tsx', { query: '?code' })

/** Loads the code of one example; `path` as in the Markdown (`./examples/….tsx`). */
export const loadExampleCode = (path: string): Promise<HighlightedCode> => codes[path.replace(/^\.\//, '../')]!()
