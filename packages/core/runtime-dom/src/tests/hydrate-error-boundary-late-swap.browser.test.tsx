/**
 * Real-Chromium lock for #5185's late-failure swap. A streamed `<ErrorBoundary>`
 * whose children failed after its content went out writes the fallback in a
 * `<template>` after its range, with a script that replaces the range with it.
 * `renderToStream` does not run in the page, so the streamed HTML below is
 * exactly what it emits (`error-boundary-ssr.test.ts` in runtime-server locks
 * the same bytes; regenerate both if the shape changes). The page is parsed by
 * the browser's own parser in an iframe, so the inline script runs as it does
 * in a streamed document; the result must be what string mode renders, and it
 * must hydrate onto the fallback.
 */
import { ErrorBoundary, h } from '@pyreon/core'
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { hydrateRoot, onHydrationMismatch } from '@pyreon/runtime-dom'
import { describe, expect, it } from 'vitest'

const LATE_SWAP =
  '(function(s){var t=s.previousSibling,e=t&&t.previousSibling,n=e&&e.previousSibling,d=0;' +
  'while(n){if(n.nodeType===8){if(n.data==="/$")d++;else if(n.data==="$"){if(!d)break;d--}}n=n.previousSibling}' +
  'if(n){var r=document.createRange();r.setStartBefore(n);r.setEndAfter(e);r.deleteContents();' +
  't.parentNode.insertBefore(t.content.cloneNode(!0),t)}t.remove();s.remove()})(document.currentScript)'

const FALLBACK_RANGE = '<!--$--><!--pyreon-eb:Error:boom--><p class="fb">fallback: boom</p><!--/$-->'
const swap = (range: string): string => `<template>${range}</template><script>${LATE_SWAP}</script>`

/** The string-mode document of `page(<failing child>)`. */
const STRING_MODE = `<main><h1>before</h1>${FALLBACK_RANGE}<footer>after</footer></main>`

/** Parse `html` as a document (scripts run), and return its `<main>`. */
async function parsed(html: string): Promise<HTMLElement> {
  const frame = document.createElement('iframe')
  document.body.appendChild(frame)
  const loaded = new Promise<void>((resolve) => frame.addEventListener('load', () => resolve(), { once: true }))
  frame.srcdoc = `<!doctype html><html><body>${html}</body></html>`
  await loaded
  const main = frame.contentDocument?.querySelector('main')
  if (!main) throw new Error('the streamed document has no <main>')
  const adopted = document.adoptNode(main)
  frame.remove()

  return adopted
}

const fallback = (err: unknown): VNodeChild => h('p', { class: 'fb' }, `fallback: ${(err as Error).message}`)

const page = (child: VNodeChild): VNodeChild =>
  h('main', null, h('h1', null, 'before'), h(ErrorBoundary, { fallback }, child), h('footer', null, 'after'))

describe('a streamed <ErrorBoundary> whose children failed after the release (real Chromium)', () => {
  it('the swap leaves exactly the string-mode document, and hydration adopts the fallback', async () => {
    const main = await parsed(
      `<main><h1>before</h1><!--$--><section><b>partial</b><!--$pas--><!--pyreon-error--><!--$pae--></section><!--/$-->${swap(FALLBACK_RANGE)}<footer>after</footer></main>`,
    )
    expect(main.outerHTML).toBe(STRING_MODE)

    let childRuns = 0
    const Partial: ComponentFn = () => {
      childRuns++
      throw new Error('boom')
    }
    const host = document.createElement('div')
    host.appendChild(main)
    document.body.appendChild(host)
    const serverP = host.querySelector('p.fb')
    const mismatches: unknown[] = []
    const off = onHydrationMismatch((ctx) => mismatches.push(ctx))
    const dispose = hydrateRoot(host, page(h(Partial, null)))
    expect(mismatches).toEqual([])
    expect(childRuns).toBe(0)
    expect(host.querySelector('p.fb')).toBe(serverP)
    expect(host.querySelector('footer')?.textContent).toBe('after')
    off()
    dispose()
    host.remove()
  })

  it('ranges nested in the failed range are removed with it (the walk counts depth)', async () => {
    const main = await parsed(
      `<main><h1>before</h1><!--$--><!--$--><i>a</i><!--$--><i>b</i><!--/$--><!--/$--><section><!--pyreon-error--></section><!--/$-->${swap(FALLBACK_RANGE)}<footer>after</footer></main>`,
    )
    expect(main.outerHTML).toBe(STRING_MODE)
  })

  it('only the failed boundary is swapped: a range before it stays', async () => {
    const main = await parsed(
      `<main><h1>before</h1><!--$--><i>kept</i><!--/$--><!--$--><section><!--pyreon-error--></section><!--/$-->${swap(FALLBACK_RANGE)}<footer>after</footer></main>`,
    )
    expect(main.outerHTML).toBe(`<main><h1>before</h1><!--$--><i>kept</i><!--/$-->${FALLBACK_RANGE}<footer>after</footer></main>`)
  })
})
