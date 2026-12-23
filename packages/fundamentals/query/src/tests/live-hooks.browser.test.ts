/**
 * Real Chromium: the server's HTML of a page with live hooks hydrates without
 * a mismatch. `live-hooks.ssr.test.ts` proves that this is the server's HTML.
 */
import * as query from '@pyreon/query/browser'
import { hydrateRoot, onHydrationMismatch } from '@pyreon/runtime-dom'
import { expect, it } from 'vitest'
import { livePage, SERVER_HTML, SERVER_HTML_DISABLED } from './live-hooks.fixture'

it.each([
  { enabled: true, html: SERVER_HTML },
  { enabled: false, html: SERVER_HTML_DISABLED },
])('the server HTML of the live hooks hydrates without a mismatch (enabled: $enabled)', ({ enabled, html }) => {
  const mismatches: unknown[] = []
  const stop = onHydrationMismatch((mismatch) => mismatches.push(mismatch))
  const el = document.createElement('div')
  el.innerHTML = html
  document.body.appendChild(el)
  const paragraph = el.querySelector('#live')
  const dispose = hydrateRoot(el, livePage(query, new query.QueryClient(), { enabled }) as never)
  try {
    expect(mismatches).toEqual([])
    expect(el.querySelector('#live'), 'the server element is kept').toBe(paragraph)
    // Enabled, the connections start here, in the browser.
    expect(paragraph?.outerHTML).toBe(html)
  } finally {
    dispose()
    stop()
    el.remove()
  }
})
