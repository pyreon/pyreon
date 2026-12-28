// #5209: `renderToStream({ onFlowControl })` hears of each `redirect()` /
// `notFound()` a component threw that the stream contained, so a host can
// answer it (`@pyreon/server` turns a redirect into a 3xx or a client-side
// redirect). Other errors are not flow control and never reach it.
import { ErrorBoundary, h, Suspense } from '@pyreon/core'
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { _markFlowControl } from '@pyreon/reactivity/internal'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderToStream } from '../index'

async function collect(stream: ReadableStream<Uint8Array<ArrayBuffer>>): Promise<string> {
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader()
  let out = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    out += value
  }

  return out
}

/** What the router's `redirect()` and `notFound()` throw, as far as this package sees it (it cannot import the router). */
const flowControl = (message: string): Error => {
  const err = new Error(message)
  _markFlowControl(err)

  return err
}

const redirectThrow = (url: string): Error => flowControl(`redirect to ${url}`)
const notFoundThrow = (): Error => flowControl('not found')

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

  it('hears one inside a released <ErrorBoundary> (#5185): the boundary does not take it, nothing is swapped', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const r = redirectThrow('/after-release')
    // The async child is the shell's real wait, where the boundary is released;
    // the redirect comes after it, so it is a late throw the boundary passes on.
    async function Wait(): Promise<VNodeChild> {
      await tick()
      return h('i', null, 'w')
    }
    const seen: unknown[] = []
    const html = await collect(
      renderToStream(
        h(
          'main',
          null,
          h(ErrorBoundary, { fallback: () => h('p', null, 'caught') }, h(Wait as unknown as ComponentFn, null), h(throwing(r), null)),
        ),
        { onFlowControl: (thrown) => void seen.push(thrown) },
      ),
    )
    expect(seen).toEqual([r])
    expect(html).toBe('<main><!--$--><!--$pas--><i>w</i><!--$pae--><!--pyreon-error--><!--/$--></main>')
    expect(error).not.toHaveBeenCalled()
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

  it("a redirect in a late Suspense boundary's children is not logged as an error either", async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    async function Late(): Promise<VNodeChild> {
      await tick()
      throw redirectThrow('/late')
    }
    await collect(
      renderToStream(h(Suspense, { fallback: h('i', null, 'loading') }, h(Late as unknown as ComponentFn, null)), {
        onFlowControl: () => {},
      }),
    )
    expect(error).not.toHaveBeenCalled()
  })
})

describe('a cancelled render clears a pending Suspense timeout', () => {
  it('the timer is cleared when the render is aborted, not left until it fires', async () => {
    const set = vi.spyOn(globalThis, 'setTimeout')
    const clear = vi.spyOn(globalThis, 'clearTimeout')
    const ac = new AbortController()
    const Never = (() => new Promise<VNodeChild>(() => {})) as unknown as ComponentFn
    const reader = renderToStream(h('main', null, h(Suspense, { fallback: h('i', null, 'loading') }, h(Never, null))), {
      signal: ac.signal,
      suspenseTimeoutMs: 60_000,
    }).pipeThrough(new TextDecoderStream()).getReader()
    await reader.read()
    const timer = set.mock.results[set.mock.calls.findIndex((c) => c[1] === 60_000)]?.value
    expect(timer).toBeDefined()
    ac.abort()
    await tick()
    expect(clear).toHaveBeenCalledWith(timer)
  })
})
