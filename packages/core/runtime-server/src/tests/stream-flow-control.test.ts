// #5209: `renderToStream({ onFlowControl })` hears of each `redirect()` /
// `notFound()` a component threw that the stream contained, so a host can
// answer it (`@pyreon/server` turns a redirect into a 3xx or a client-side
// redirect). Other errors are not flow control and never reach it.
import { ErrorBoundary, h, Suspense } from '@pyreon/core'
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderToStream } from '../index'

async function collect(stream: ReadableStream<string>): Promise<string> {
  const reader = stream.getReader()
  let out = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    out += value
  }

  return out
}

/** A thrown value with the router's realm-shared redirect brand. */
const redirectThrow = (url: string): Error =>
  Object.assign(new Error('redirect'), { [Symbol.for('pyreon.redirect')]: { url, status: 307 } })

const notFoundThrow = (): Error => Object.assign(new Error('not found'), { [Symbol.for('pyreon.notFound')]: true })

const throwing =
  (err: unknown): ComponentFn =>
  () => {
    throw err
  }

const tick = () => new Promise<void>((r) => setTimeout(r, 2))

afterEach(() => vi.restoreAllMocks())

describe('renderToStream onFlowControl', () => {
  it('hears a redirect() and a notFound() the stream left out, not an ordinary error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const r = redirectThrow('/login')
    const nf = notFoundThrow()
    const seen: unknown[] = []
    const html = await collect(
      renderToStream(h('main', null, h(throwing(r), null), h(throwing(nf), null), h(throwing(new Error('boom')), null)), {
        onFlowControl: (thrown) => void seen.push(thrown),
      }),
    )
    expect(seen).toEqual([r, nf])
    expect(html).toBe('<main><!--pyreon-error--><!--pyreon-error--><!--pyreon-error--></main>')
  })

  it("hears one an <ErrorBoundary> passes on, and one in a late Suspense boundary's children", async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const inBoundary = redirectThrow('/a')
    const late = redirectThrow('/b')
    async function Late(): Promise<VNodeChild> {
      await tick()
      throw late
    }
    const seen: unknown[] = []
    await collect(
      renderToStream(
        h(
          'main',
          null,
          h(ErrorBoundary, { fallback: () => h('p', null, 'caught') }, h(throwing(inBoundary), null)),
          h(Suspense, { fallback: h('i', null, 'loading') }, h(Late as unknown as ComponentFn, null)),
        ),
        { onFlowControl: (thrown) => void seen.push(thrown) },
      ),
    )
    expect(seen).toEqual([inBoundary, late])
  })

  it('a component redirect() is not logged as a render error when a host takes it', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    await collect(renderToStream(h(throwing(redirectThrow('/x')), null), { onFlowControl: () => {} }))
    expect(error).not.toHaveBeenCalled()
  })

  it('a throwing onFlowControl is logged and the stream goes on', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const html = await collect(
      renderToStream(h('main', null, h(throwing(redirectThrow('/x')), null), h('p', null, 'rest')), {
        onFlowControl: () => {
          throw new Error('hook failed')
        },
      }),
    )
    expect(html).toBe('<main><!--pyreon-error--><p>rest</p></main>')
    expect(error.mock.calls.flat().join(' ')).toContain('onFlowControl threw')
  })
})
