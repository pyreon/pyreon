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
import type { VNodeChild } from '@pyreon/core'
import { hydrateRoot, onHydrationMismatch } from '@pyreon/runtime-dom'
import { describe, expect, it } from 'vitest'
import { LATE_SWAP_CASES } from './_late-swap-cases'
import fixture from './fixtures/late-swap.json'

const pinned = fixture as Record<string, { stream: string; string: string }>

/**
 * Parse `html` as a document (its scripts run) with `head` in its `<head>`,
 * and return its `<body>` and what the page recorded in `window.__seen`.
 */
async function parsedWith(head: string, html: string): Promise<{ body: HTMLElement; seen: unknown }> {
  const frame = document.createElement('iframe')
  document.body.appendChild(frame)
  const loaded = new Promise<void>((resolve) => frame.addEventListener('load', () => resolve(), { once: true }))
  frame.srcdoc = `<!doctype html><html><head>${head}</head><body>${html}</body></html>`
  await loaded
  // A violation report is its own task: let it land.
  await new Promise((resolve) => setTimeout(resolve, 20))
  const body = frame.contentDocument?.body
  if (!body) throw new Error('the streamed document has no <body>')
  // Copied out of the frame's realm.
  const seen: unknown = JSON.parse(JSON.stringify((frame.contentWindow as (Window & { __seen?: unknown }) | null)?.__seen ?? null))
  const adopted = document.adoptNode(body)
  frame.remove()

  return { body: adopted, seen }
}

/** Parse `html` as a document (its scripts run), and return its `<body>`. */
async function parsed(html: string): Promise<HTMLElement> {
  return (await parsedWith('', html)).body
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

  // A page under Trusted Types (`require-trusted-types-for 'script'`): an HTML
  // string reaching a DOM sink throws and reports a violation. The swap moves
  // nodes the parser built, so it needs no policy.
  for (const [name, { stream, string }] of Object.entries(pinned)) {
    it(`${name}: swaps under Trusted Types, with no violation`, async () => {
      const csp = `<meta http-equiv="Content-Security-Policy" content="require-trusted-types-for 'script'">`
      const probe =
        '<script>window.__seen=[];document.addEventListener("securitypolicyviolation",function(e){__seen.push(e.violatedDirective)});' +
        'window.addEventListener("error",function(e){__seen.push(String(e.message))})</script>'
      const { body, seen } = await parsedWith(`${csp}${probe}`, stream)
      const expected = await parsed(string)
      expect(seen).toEqual([])
      expect(body.innerHTML).toBe(expected.innerHTML)
    })
  }

  /** Hydrate `html` (parsed, its scripts run) onto `c.page()`: the mismatches, how many elements are new, and which of the page left. */
  async function hydrated(html: string, page: () => VNodeChild): Promise<{ mismatches: unknown[]; made: number; left: string[] }> {
    const body = await parsed(html)
    const host = document.createElement('div')
    host.append(...body.childNodes)
    document.body.appendChild(host)
    const before = [...host.querySelectorAll('*')]
    const mismatches: unknown[] = []
    const off = onHydrationMismatch((ctx) => {
      const { timestamp: _t, ...rest } = ctx as unknown as Record<string, unknown>
      mismatches.push(rest)
    })
    const dispose = hydrateRoot(host, h(() => page(), null))
    off()
    const after = [...host.querySelectorAll('*')]
    dispose()
    host.remove()

    return {
      mismatches,
      made: after.filter((el) => !before.includes(el)).length,
      left: before.filter((el) => !after.includes(el)).map((el) => el.localName),
    }
  }

  for (const c of LATE_SWAP_CASES) {
    it(`${c.name}: hydration adopts the fallback as it adopts the string-mode document`, async () => {
      const swapped = await hydrated(pinned[c.name]!.stream, c.page)
      const plain = await hydrated(pinned[c.name]!.string, c.page)
      expect(swapped).toEqual(plain)
      // No mismatch, the server's nodes adopted; except where hydrating the
      // string-mode document itself mismatches (a tracked gap, `hydrationGap`).
      if (c.hydrationGap === undefined) expect(swapped).toEqual({ mismatches: [], made: 0, left: c.parserMakes ?? [] })
      else expect(swapped.mismatches.length, `#${c.hydrationGap}`).toBeGreaterThan(0)
    })
  }
})
