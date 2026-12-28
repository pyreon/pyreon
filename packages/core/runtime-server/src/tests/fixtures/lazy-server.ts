/** Two requests for a page behind `lazy()`. Run by `lazy-ssr-process.test.ts`. */
import { h, lazy } from '@pyreon/core'
import { renderToString } from '@pyreon/runtime-server'

const Page = lazy(() => import('./shared-state'))
const first = await renderToString(h(Page, {}))
const { count, seen } = await import('./shared-state')
count.set(5)
const second = await renderToString(h(Page, {}))
// oxlint-disable-next-line no-console
console.log(JSON.stringify({ first, second, seen }))
