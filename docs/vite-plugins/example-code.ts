import { readFile } from 'node:fs/promises'
import type { Plugin } from 'vite'
import { highlight } from './product-content'

/**
 * The source of a live example, for its "Show code" button
 * (`src/docs-ui/example-code.tsx`):
 *
 *   import { html } from '../examples/machine/toggle-on-off.tsx?code'
 *
 * `html` is the file, highlighted at build time for both themes, so no
 * highlighter ships to the browser. Each file is its own chunk, which loads
 * when a reader asks for the code.
 */
const QUERY = '?code'
const PREFIX = '\0example-code:'
/** Ends the virtual id in `.js`, so no plugin compiles the module as the `.tsx` file it is named after. */
const SUFFIX = '.js'

/** The module for one example file. Exported for tests. */
export async function exampleCodeModule(source: string): Promise<string> {
  return `export const html = ${JSON.stringify(await highlight(source.trimEnd()))}`
}

export default function exampleCode(): Plugin {
  return {
    name: 'pyreon-docs-example-code',
    enforce: 'pre',
    async resolveId(source, importer) {
      if (!source.endsWith(QUERY)) return null
      const file = await this.resolve(source.slice(0, -QUERY.length), importer, { skipSelf: true })

      return file && `${PREFIX}${file.id}${SUFFIX}`
    },
    async load(id) {
      if (!id.startsWith(PREFIX)) return null
      const file = id.slice(PREFIX.length, -SUFFIX.length)
      this.addWatchFile(file)

      return { code: await exampleCodeModule(await readFile(file, 'utf8')), map: null }
    },
  }
}
