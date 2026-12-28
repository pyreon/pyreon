/**
 * `lazy()` on the server. A lazy component whose chunk has not settled yet used
 * to render as nothing: the renderers never awaited it. Inside a streamed
 * `<Suspense>` that produced an EMPTY `<template>`, and the swap replaced the
 * fallback with NOTHING — the first request after a lazily-evaluated chunk
 * served a blank boundary. `renderToString` kept the fallback forever instead.
 *
 * The contract now matches async components: both renderers wait for the lazy
 * chunk (the stream does so inside the boundary, after flushing the fallback).
 */
import { type ComponentFn, ErrorBoundary, Suspense, h, lazy } from '@pyreon/core'
import { renderToStream, renderToString } from '../index'

async function read(s: ReadableStream<Uint8Array<ArrayBuffer>>): Promise<string> {
  const r = s.pipeThrough(new TextDecoderStream()).getReader()
  let out = ''
  for (;;) {
    const { value, done } = await r.read()
    if (done) return out
    out += value
  }
}

const Quote: ComponentFn<{ who?: string }> = (p) => h('p', { class: 'q' }, `quote:${p.who ?? 'x'}`)

function slowLazy(ms = 20) {
  return lazy<{ who?: string }>(
    () => new Promise((r) => setTimeout(() => r({ default: Quote }), ms)),
  )
}

describe('lazy() — renderToStream', () => {
  it('streams the lazy child into the Suspense swap template (not an empty one)', async () => {
    const Lazy = slowLazy()
    const html = await read(
      renderToStream(
        h('div', null, h(Suspense, { fallback: h('i', null, 'fb') }, h(Lazy, { who: 'a' }))),
      ),
    )
    expect(html).toContain('<!--$--><template id="pyreon-s-0"></template><i>fb</i><!--/$-->')
    expect(html).toMatch(/<template id="pyreon-t-0"><!--\$--><p class="q">quote:a<\/p><!--\/\$--><\/template>/)
    // The fallback is flushed BEFORE the resolved content.
    expect(html.indexOf('<i>fb</i>')).toBeLessThan(html.indexOf('quote:a'))
  })

  it('awaits a lazy nested below the Suspense boundary', async () => {
    const Lazy = slowLazy()
    const html = await read(
      renderToStream(
        h(Suspense, { fallback: h('i', null, 'fb') }, h('section', null, h(Lazy, { who: 'n' }))),
      ),
    )
    expect(html).toMatch(/<template id="pyreon-t-0"><section><!--\$--><p class="q">quote:n<\/p><!--\/\$--><\/section><\/template>/)
  })

  it('a lazy that FAILS to load keeps the fallback (no swap)', async () => {
    const Broken = lazy<Record<string, never>>(
      () => new Promise((_, rej) => setTimeout(() => rej(new Error('chunk 404')), 5)),
    )
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const html = await read(
      renderToStream(h(Suspense, { fallback: h('i', null, 'fb') }, h(Broken, {}))),
    )
    err.mockRestore()
    expect(html).toContain('<i>fb</i>')
    expect(html).not.toContain('<template id="pyreon-t-0">')
  })

  it('awaits a lazy outside any Suspense, like an async component', async () => {
    const Lazy = slowLazy()
    const html = await read(renderToStream(h('main', null, h(Lazy, { who: 'o' }))))
    expect(html).toContain('<main><!--$--><p class="q">quote:o</p><!--/$--></main>')
  })
})

describe('lazy() — renderToString', () => {
  it('renders the lazy child inside Suspense instead of the fallback', async () => {
    const Lazy = slowLazy()
    const html = await renderToString(
      h('div', null, h(Suspense, { fallback: h('i', null, 'fb') }, h(Lazy, { who: 's' }))),
    )
    expect(html).toContain('quote:s')
    expect(html).not.toContain('<i>fb</i>')
  })

  it('awaits a lazy outside any Suspense', async () => {
    const Lazy = slowLazy()
    const html = await renderToString(h('main', null, h(Lazy, { who: 't' })))
    expect(html).toBe('<main><!--$--><p class="q">quote:t</p><!--/$--></main>')
  })

  it('an already-loaded lazy renders synchronously-shaped output (no extra wait)', async () => {
    const Lazy = slowLazy(1)
    await renderToString(h(Lazy, {}))
    const html = await renderToString(h(Suspense, { fallback: 'fb' }, h(Lazy, { who: 'w' })))
    expect(html).toContain('quote:w')
  })

  it('a lazy that FAILS to load rejects the render like a throwing component', async () => {
    const Broken = lazy<Record<string, never>>(() => Promise.reject(new Error('chunk 404')))
    await expect(renderToString(h('main', null, h(Broken, {})))).rejects.toThrow('chunk 404')
  })
})

// #5194 — the module-level lazy is shared by every request. A failed load used
// to be kept forever: one dropped chunk request broke that component on every
// later request until the server restarted. The failing request still throws;
// the next request loads again. And a lazy no request has rendered yet loads
// nothing.
describe('lazy() — a failed load is retried by the next request (#5194)', () => {
  it('request 1 rejects, request 2 loads and renders', async () => {
    let calls = 0
    const Flaky = lazy<{ who?: string }>(() => {
      calls++
      return calls === 1 ? Promise.reject(new Error('chunk 404')) : Promise.resolve({ default: Quote })
    })
    await expect(renderToString(h('main', null, h(Flaky, {})))).rejects.toThrow('chunk 404')
    const html = await renderToString(h('main', null, h(Flaky, { who: 'r' })))
    expect(html).toBe('<main><!--$--><p class="q">quote:r</p><!--/$--></main>')
    expect(calls).toBe(2)
  })

  it('a streamed request after a failure swaps the retried content in', async () => {
    let calls = 0
    const Flaky = lazy<{ who?: string }>(() => {
      calls++
      return calls === 1 ? Promise.reject(new Error('chunk 404')) : Promise.resolve({ default: Quote })
    })
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const first = await read(renderToStream(h(Suspense, { fallback: h('i', null, 'fb') }, h(Flaky, {}))))
    err.mockRestore()
    expect(first).not.toContain('quote:')
    const second = await read(renderToStream(h(Suspense, { fallback: h('i', null, 'fb') }, h(Flaky, { who: 's' }))))
    expect(second).toContain('quote:s')
  })

  it('two concurrent streamed requests sharing one failed load: the second waits for the retry', async () => {
    let calls = 0
    const Flaky = lazy<{ who?: string }>(() => {
      calls++
      return calls === 1
        ? new Promise((_, reject) => setTimeout(() => reject(new Error('chunk 404')), 10))
        : Promise.resolve({ default: Quote })
    })
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const [a, b] = await Promise.all([
      read(renderToStream(h(Suspense, { fallback: h('i', null, 'fb') }, h(Flaky, { who: 'a' })))),
      read(renderToStream(h(Suspense, { fallback: h('i', null, 'fb') }, h(Flaky, { who: 'b' })))),
    ])
    err.mockRestore()
    expect(a).not.toContain('quote:')
    expect(b).toContain('quote:b')
    expect(calls).toBe(2)
  })

  it('two concurrent string requests sharing one failed load: the second waits for the retry', async () => {
    let calls = 0
    const Flaky = lazy<{ who?: string }>(() => {
      calls++
      return calls === 1
        ? new Promise((_, reject) => setTimeout(() => reject(new Error('chunk 404')), 10))
        : Promise.resolve({ default: Quote })
    })
    const [a, b] = await Promise.allSettled([
      renderToString(h('main', null, h(Flaky, { who: 'a' }))),
      renderToString(h('main', null, h(Flaky, { who: 'b' }))),
    ])
    expect(a.status).toBe('rejected')
    expect(b).toEqual({ status: 'fulfilled', value: '<main><!--$--><p class="q">quote:b</p><!--/$--></main>' })
  })

  it('a lazy no render has used yet requests nothing', async () => {
    let calls = 0
    lazy(() => {
      calls++
      return Promise.resolve({ default: Quote })
    })
    await renderToString(h('main', null, 'x'))
    expect(calls).toBe(0)
  })
})

describe('lazy(): one page holds a lazy that fails several times (#5458)', () => {
  const failing = (ms: number) => {
    const calls = { n: 0 }
    const Broken = lazy<Record<string, never>>(async () => {
      if (++calls.n > 50) return new Promise(() => {})
      if (ms > 0) await new Promise((r) => setTimeout(r, ms))
      throw new Error('chunk 404')
    })

    return { calls, Broken }
  }
  const page = (places: number, place: () => ReturnType<typeof h>) => h('main', null, ...Array.from({ length: places }, place))
  const count = (html: string, part: string) => html.split(part).length - 1

  describe.each([
    [2, 0],
    [3, 0],
    [2, 10],
    [3, 10],
  ])('%i places, %i ms', (places, ms) => {
    let err: { mockRestore: () => void }
    beforeEach(() => {
      err = vi.spyOn(console, 'error').mockImplementation(() => {})
    })
    afterEach(() => err.mockRestore())

    it('a stream ends, and every <Suspense> keeps its fallback', async () => {
      const { calls, Broken } = failing(ms)
      const html = await read(
        renderToStream(page(places, () => h(Suspense, { fallback: h('i', null, 'fb') }, h(Broken, {})))),
      )
      expect(count(html, '<i>fb</i>')).toBe(places)
      expect(html).not.toContain('pyreon-t-')
      expect(calls.n).toBeLessThanOrEqual(places)
    })

    it('a string ends, and every <ErrorBoundary> shows its error', async () => {
      const { calls, Broken } = failing(ms)
      const html = await renderToString(
        page(places, () =>
          h(ErrorBoundary, {
            fallback: (e: unknown) => h('b', null, (e as Error).message),
            children: () => h(Suspense, { fallback: h('i', null, 'fb') }, h(Broken, {})),
          }),
        ),
      )
      expect(count(html, '<b>chunk 404</b>')).toBe(places)
      expect(calls.n).toBeLessThanOrEqual(places)
    })
  })
})
