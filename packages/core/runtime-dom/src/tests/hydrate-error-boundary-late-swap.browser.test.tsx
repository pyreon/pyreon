/**
 * Real-Chromium lock for #5185's late-failure swap. A streamed `<ErrorBoundary>`
 * whose children failed after its content went out closes what they opened,
 * closes its range, and writes a script that replaces the range with the
 * fallback (inside `<svg>`/`<math>`, once the stream is back in HTML content).
 * `renderToStream` does not run in the page, so the bytes come from
 * `fixtures/late-swap.json`, which `late-swap-fixture.test.ts` keeps equal to
 * what the renderer writes. Each stream is parsed by the browser's own parser
 * in an iframe, so its scripts run as in a streamed document; the result must
 * be exactly the string-mode document, and it must hydrate onto the fallback.
 */
import { h } from '@pyreon/core'
import { hydrateRoot, onHydrationMismatch } from '@pyreon/runtime-dom'
import { describe, expect, it } from 'vitest'
import { LATE_SWAP_CASES } from './_late-swap-cases'
import fixture from './fixtures/late-swap.json'

const pinned = fixture as Record<string, { stream: string; string: string }>

/** Parse `html` as a document (its scripts run), and return its `<body>`. */
async function parsed(html: string): Promise<HTMLElement> {
  const frame = document.createElement('iframe')
  document.body.appendChild(frame)
  const loaded = new Promise<void>((resolve) => frame.addEventListener('load', () => resolve(), { once: true }))
  frame.srcdoc = `<!doctype html><html><body>${html}</body></html>`
  await loaded
  const body = frame.contentDocument?.body
  if (!body) throw new Error('the streamed document has no <body>')
  const adopted = document.adoptNode(body)
  frame.remove()

  return adopted
}

describe('a streamed <ErrorBoundary> whose children failed after the release (real Chromium)', () => {
  it('every case is pinned', () => {
    for (const c of LATE_SWAP_CASES) expect(pinned[c.name], c.name).toBeDefined()
    expect(Object.keys(pinned)).toContain('compiled template (ssrTemplate): a hole rejects after its statics went out')
  })

  for (const [name, { stream, string }] of Object.entries(pinned)) {
    it(`${name}: the swapped stream is the string-mode document`, async () => {
      const swapped = await parsed(stream)
      const expected = await parsed(string)
      expect(swapped.innerHTML).toBe(expected.innerHTML)
      // Same tree, namespaces included (a fallback in <svg>/<math> is SVG/MathML).
      const ns = (root: HTMLElement) => [...root.querySelectorAll('*')].map((e) => `${e.localName}:${e.namespaceURI}`)
      expect(ns(swapped)).toEqual(ns(expected))
    })
  }

  for (const c of LATE_SWAP_CASES) {
    it(`${c.name}: hydration adopts the fallback, with no mismatch`, async () => {
      const body = await parsed(pinned[c.name]!.stream)
      const host = document.createElement('div')
      host.append(...body.childNodes)
      document.body.appendChild(host)
      const before = [...host.querySelectorAll('*')]
      const mismatches: unknown[] = []
      const off = onHydrationMismatch((ctx) => mismatches.push(ctx))
      const dispose = hydrateRoot(host, h(() => c.page(), null))
      off()
      expect(mismatches).toEqual([])
      // The server's nodes were adopted, not rebuilt.
      expect([...host.querySelectorAll('*')]).toEqual(before)
      dispose()
      host.remove()
    })
  }
})
