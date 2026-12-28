import { query } from '@pyreon/test-utils'
import { expect, it } from 'vitest'
import { SSR_CSS, SSR_HTML } from './styled-over-styled.server'

// `styled-over-styled-ssr.test.ts` checks the two constants against a real render.
it('the same rule wins on the server page and after hydration', async () => {
  const tag = document.head.appendChild(document.createElement('style'))
  tag.setAttribute('data-pyreon-styler', '')
  tag.textContent = SSR_CSS
  const host = document.body.appendChild(document.createElement('main'))
  host.innerHTML = SSR_HTML

  const rules = () => [...(tag.sheet as CSSStyleSheet).cssRules].map((rule) => rule.cssText)
  const sent = rules()

  // The modules run after the page is there, as in an app.
  const { COLOURS, colours, loadLater, page } = await import('./styled-over-styled.fixture')
  const { hydrateRoot, onHydrationMismatch } = await import('@pyreon/runtime-dom')
  loadLater()
  expect(colours(host)).toEqual(COLOURS)

  const button = query(host, '#big')
  const mismatches: unknown[] = []
  const stop = onHydrationMismatch((mismatch) => {
    mismatches.push(mismatch)
  })
  const dispose = hydrateRoot(host, page())
  expect(colours(host)).toEqual(COLOURS)
  expect([mismatches, query(host, '#big') === button]).toEqual([[], true])
  // Every rule of the page is there once: the client wrote none again.
  expect(rules()).toEqual(sent)
  stop()
  dispose()
})
