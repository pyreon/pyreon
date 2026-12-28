/**
 * #5013 review — `renderToStream({ shellPrefix, interleave })`.
 *
 * The first design held EVERY flush until the whole shell had rendered, so a
 * shell that awaited (an async component outside Suspense) sent nothing,
 * not even the template's `<head>` with its stylesheets, until the await
 * settled: progressive streaming was gone. The prefix is now written at the
 * stream's FIRST flush point (the shell's first real wait, the first 4 KB
 * batch, or the end of the shell), so nothing waits longer than the
 * synchronous render up to that point. A wait inside a Suspense boundary's
 * children is not a flush point of the shell. Chunk boundaries are observed
 * with controlled promises, never timers.
 */
import { type ComponentFn, h, Suspense } from '@pyreon/core'
import { vi } from 'vitest'
import { renderToStream } from '../index'

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void
  const promise = new Promise<void>((r) => {
    resolve = r
  })

  return { promise, resolve }
}

describe('renderToStream shellPrefix', () => {
  it('a synchronous shell: the prefix is called once, at the end of the shell, ahead of it in one chunk', async () => {
    const order: string[] = []
    function Page() {
      order.push('render')
      return h('main', null, 'shell')
    }
    const reader = renderToStream(h(Page, null), {
      shellPrefix: () => {
        order.push('prefix')
        return '<head/>'
      },
    }).pipeThrough(new TextDecoderStream()).getReader()
    const first = await reader.read()
    expect(first.value).toBe('<head/><main>shell</main>')
    expect((await reader.read()).done).toBe(true)
    expect(order).toEqual(['render', 'prefix'])
  })

  it('a shell that awaits outside Suspense: the prefix and everything before the await go out at the await', async () => {
    const gate = deferred()
    const prefix = vi.fn(() => '<head/>')
    const Slow = (async () => {
      await gate.promise
      return h('p', null, 'slow')
    }) as unknown as ComponentFn
    const reader = renderToStream(h('main', null, h('header', null, 'top'), h(Slow, null), h('footer', null, 'end')), {
      shellPrefix: prefix,
    }).pipeThrough(new TextDecoderStream()).getReader()
    const first = (await reader.read()).value as string
    expect(first.startsWith('<head/><main><header>top</header>')).toBe(true)
    expect(first).not.toContain('slow')
    gate.resolve()
    let rest = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      rest += value
    }
    expect(rest).toContain('<p>slow</p>')
    expect(rest).toContain('<footer>end</footer>')
    expect(prefix).toHaveBeenCalledTimes(1)
  })

  it('a shell over 4 KB: the prefix goes out with the first batch', async () => {
    const rows = Array.from({ length: 40 }, (_, i) => h('p', null, `${i} ${'x'.repeat(400)}`))
    const reader = renderToStream(h('main', null, ...rows), { shellPrefix: () => '<head/>' }).pipeThrough(new TextDecoderStream()).getReader()
    const chunks: string[] = []
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
    }
    expect(chunks.length).toBeGreaterThan(2)
    expect(chunks[0]?.startsWith('<head/><main>')).toBe(true)
    expect((chunks[0] as string).length).toBeLessThan(6000)
  })

  it('a Suspense child\'s wait is not a flush point of the shell: the prefix sees what the whole sync shell registered', async () => {
    const gate = deferred()
    let siblingRendered = false
    const Child = (async () => {
      await gate.promise
      return h('p', null, 'late')
    }) as unknown as ComponentFn
    function After() {
      siblingRendered = true
      return h('footer', null, 'after')
    }
    let sawSibling: boolean | undefined
    const reader = renderToStream(h('main', null, h(Suspense, { fallback: 'fb' }, h(Child, null)), h(After, null)), {
      shellPrefix: () => {
        sawSibling = siblingRendered
        return '<head/>'
      },
    }).pipeThrough(new TextDecoderStream()).getReader()
    const first = (await reader.read()).value as string
    expect(sawSibling).toBe(true)
    expect(first.startsWith('<head/>')).toBe(true)
    expect(first).toContain('<footer>after</footer>')
    gate.resolve()
    for (;;) if ((await reader.read()).done) break
  })

  it('a throwing shellPrefix is logged with [Pyreon] and the stream goes on without it', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const reader = renderToStream(h('main', null, 'shell'), {
      shellPrefix: () => {
        throw new Error('boom')
      },
    }).pipeThrough(new TextDecoderStream()).getReader()
    const first = await reader.read()
    const logged = String(error.mock.calls[0]?.[0])
    error.mockRestore()
    expect(first.value).toBe('<main>shell</main>')
    expect(logged.startsWith('[Pyreon]')).toBe(true)
  })
})

describe('renderToStream interleave', () => {
  it('is written after the shell, after each swap and at the end; never before the prefix', async () => {
    const gate = deferred()
    const calls: string[] = []
    let n = 0
    const Child = (async () => {
      await gate.promise
      return h('p', null, 'late')
    }) as unknown as ComponentFn
    const reader = renderToStream(h('main', null, h(Suspense, { fallback: 'fb' }, h(Child, null))), {
      shellPrefix: () => {
        calls.push('prefix')
        return ''
      },
      interleave: () => {
        calls.push('interleave')
        return `<i${n++}/>`
      },
    }).pipeThrough(new TextDecoderStream()).getReader()
    const first = (await reader.read()).value as string
    expect(first.endsWith('</main><i0/>')).toBe(true)
    gate.resolve()
    let rest = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      rest += value
    }
    expect(rest).toMatch(/__NS\("pyreon-s-0","pyreon-t-0"\)<\/script><i1\/>/)
    expect(rest.endsWith('<i2/>')).toBe(true)
    expect(calls[0]).toBe('prefix')
  })

  it('is told which call is the last one, once everything has rendered', async () => {
    const Child = (async () => h('p', null, 'late')) as unknown as ComponentFn
    const last: boolean[] = []
    const stream = renderToStream(h('main', null, h(Suspense, { fallback: 'fb' }, h(Child, null))), {
      interleave: (isLast) => {
        last.push(isLast)
        return ''
      },
    })
    for await (const _ of stream) void _
    expect(last.length).toBeGreaterThan(1)
    expect(last.indexOf(true)).toBe(last.length - 1)
  })

  it('unset hooks leave the stream byte- and chunk-identical', async () => {
    const read = async (s: ReadableStream<Uint8Array<ArrayBuffer>>) => {
      const r = s.pipeThrough(new TextDecoderStream()).getReader()
      const out: string[] = []
      for (;;) {
        const { done, value } = await r.read()
        if (done) return out
        out.push(value)
      }
    }
    const app = () => h('main', null, h('p', null, 'a'), h('p', null, 'b'))
    expect(await read(renderToStream(app()))).toEqual(await read(renderToStream(app(), { interleave: () => '' })))
  })
})
