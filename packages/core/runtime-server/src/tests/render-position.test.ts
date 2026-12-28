/**
 * `_renderPosition` (`@pyreon/runtime-server/internal`): the tree-order slot of
 * the current render. `@pyreon/server`'s stream mode ranks `useHead()` entries
 * by it, so a late Suspense boundary's registrations sit where the boundary
 * sits in the tree, not where it resolved in time.
 */
import { type ComponentFn, h, Suspense, type VNodeChild } from '@pyreon/core'
import { vi } from 'vitest'
import { type RenderToStreamOptions, renderToStream, renderToString, runWithRequestContext } from '../index'
import { _renderPosition, type RenderSlot } from '../internal'

async function drain(s: ReadableStream<Uint8Array<ArrayBuffer>>): Promise<string> {
  const reader = s.pipeThrough(new TextDecoderStream()).getReader()
  let out = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return out
    out += value
  }
}

describe('_renderPosition', () => {
  it('is undefined outside a render', () => {
    expect(_renderPosition()).toBeUndefined()
  })

  it('counts in render order inside a request', async () => {
    const seen: Array<readonly number[] | undefined> = []
    const Take: ComponentFn = () => {
      seen.push(_renderPosition()?.path)
      return null
    }
    await runWithRequestContext(() => renderToString(h('div', null, h(Take, null), h(Take, null))))
    expect(seen).toEqual([[0], [1]])
  })

  it('a late boundary takes its slot where it sits: its children rank under it, later shell content after it', async () => {
    const seen: Record<string, RenderSlot | undefined> = {}
    const take = (name: string): ComponentFn => () => {
      seen[name] = _renderPosition()
      return null
    }
    const Late = (async () => {
      await Promise.resolve()
      return h('div', null, h(take('inner1'), null), h(take('inner2'), null))
    }) as unknown as ComponentFn
    await drain(
      renderToStream(
        h('div', null, h(take('before'), null), h(Suspense, { fallback: null }, h(Late, null)), h(take('after'), null)),
      ),
    )
    const paths = Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, v?.path]))
    // The boundary takes slot 1: its content renders under [1, 1] (the fallback under [1, 0]).
    expect(paths).toEqual({ before: [0], inner1: [1, 1, 0], inner2: [1, 1, 1], after: [2] })
    expect(Object.values(seen).every((s) => s?.fallback === false && s.live())).toBe(true)
  })
})

describe('_renderPosition liveness', () => {
  function deferred(): { promise: Promise<void>; resolve: () => void } {
    let resolve!: () => void
    const promise = new Promise<void>((r) => {
      resolve = r
    })

    return { promise, resolve }
  }

  it('a fallback dies when its boundary swaps; the content stays live', async () => {
    const seen: Record<string, RenderSlot | undefined> = {}
    const take = (name: string): ComponentFn => () => {
      seen[name] = _renderPosition()
      return null
    }
    const gate = deferred()
    const Late = (async () => {
      await gate.promise
      return h(take('content'), null)
    }) as unknown as ComponentFn
    const nestedInFallback = h(Suspense, { fallback: null }, h(take('nested'), null))
    const reader = renderToStream(
      h(Suspense, { fallback: h('div', null, h(take('fallback'), null), nestedInFallback) }, h(Late, null)),
    ).pipeThrough(new TextDecoderStream()).getReader()
    await reader.read()
    expect(seen.fallback?.fallback).toBe(true)
    expect(seen.fallback?.path).toEqual([0, 0, 0])
    expect(seen.fallback?.live()).toBe(true)
    gate.resolve()
    while (!(await reader.read()).done) {
      // drain
    }
    expect(seen.content?.path).toEqual([0, 1, 0])
    expect(seen.content?.fallback).toBe(false)
    expect(seen.content?.live()).toBe(true)
    expect(seen.fallback?.live()).toBe(false)
    // Nested in the fallback: a fallback-scope entry, dead with it.
    expect(seen.nested?.fallback).toBe(true)
    expect(seen.nested?.live()).toBe(false)
  })

  it('content that throws, times out or is aborted dies; the fallback stays live', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const cases: Array<[string, () => VNodeChild, RenderToStreamOptions?]> = [
      ['threw', () => {
        throw new Error('boom')
      }],
      ['timed out', () => h(Never, null), { suspenseTimeoutMs: 1 }],
    ]
    const Never = (() => new Promise(() => {})) as unknown as ComponentFn
    for (const [name, tail, options] of cases) {
      const seen: Record<string, RenderSlot | undefined> = {}
      const take = (key: string): ComponentFn => () => {
        seen[key] = _renderPosition()
        return null
      }
      const Content = (async () => {
        await Promise.resolve()
        return h('div', null, h(take('content'), null), h(tail as ComponentFn, null))
      }) as unknown as ComponentFn
      await drain(renderToStream(h(Suspense, { fallback: h(take('fallback'), null) }, h(Content, null)), options))
      expect(seen.content?.live(), name).toBe(false)
      expect(seen.fallback?.live(), name).toBe(true)
    }
    err.mockRestore()
    warn.mockRestore()
  })

  it('an aborted render: the pending content dies', async () => {
    const seen: Record<string, RenderSlot | undefined> = {}
    const take = (key: string): ComponentFn => () => {
      seen[key] = _renderPosition()
      return null
    }
    const gate = deferred()
    const Content = (async () => {
      await Promise.resolve()
      const node = h('div', null, h(take('content'), null), h((async () => {
        await gate.promise
        return null
      }) as unknown as ComponentFn, null))

      return node
    }) as unknown as ComponentFn
    const ac = new AbortController()
    const reader = renderToStream(h(Suspense, { fallback: null }, h(Content, null)), { signal: ac.signal }).pipeThrough(new TextDecoderStream()).getReader()
    await reader.read()
    await new Promise<void>((r) => queueMicrotask(r))
    ac.abort()
    gate.resolve()
    while (!(await reader.read()).done) {
      // drain
    }
    // Let the boundary's own resolution settle (a macrotask drains every microtask it chains).
    await new Promise<void>((r) => setTimeout(r, 0))
    expect(seen.content?.live()).toBe(false)
  })
})

