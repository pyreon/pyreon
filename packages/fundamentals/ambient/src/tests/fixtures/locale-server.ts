/**
 * Prints the label's server HTML under the locale given as the first argument. Run with bun (which resolves the workspace
 * packages to their sources) by the `renderLocaleLabel` browser command in `vitest.browser.config.ts`, because
 * `@pyreon/runtime-server` cannot run in the page.
 */
import { h } from '@pyreon/core'
import { renderToString } from '@pyreon/runtime-server'
import { Label, Root } from './locale-app'

process.stdout.write(await renderToString(h(Root, { tag: process.argv[2] as string }, h(Label, null))))
