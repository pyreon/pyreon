/**
 * #5013 review — `renderToStream({ shellPrefix, interleave, beforePart })`.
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
import { type ComponentFn, ErrorBoundary, For, h, Suspense } from '@pyreon/core'
import { vi } from 'vitest'
import { _ssr, _ssrDeferred, _ssrNode, renderToStream } from '../index'
import { backends, pageOf } from './stream-page'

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

describe('renderToStream beforePart', () => {
  const Late = (async (props: { text: string }) => {
    await new Promise((done) => setImmediate(done))

    return h('p', null, props.text)
  }) as unknown as ComponentFn<{ text: string }>

  /** The whole stream, with `[1]`, `[2]`, … where the hook was called. */
  async function read(root: ReturnType<typeof h>, options: Parameters<typeof renderToStream>[1] = {}): Promise<string> {
    let n = 0
    let html = ''
    for await (const chunk of renderToStream(root, { beforePart: () => `[${++n}]`, ...options }).pipeThrough(new TextDecoderStream())) html += chunk

    return html
  }

  it('is written in front of each awaited component of the shell', async () => {
    const html = await read(h('main', null, h('b', null, 'top'), h(Late, { text: 'one' }), h(Late, { text: 'two' })))

    expect(html).toBe('<main><b>top</b><!--$pas-->[1]<p>one</p><!--$pae--><!--$pas-->[2]<p>two</p><!--$pae--></main>')
  })

  it('is written in front of a promise that is a child', async () => {
    expect(await read(h('main', null, Promise.resolve(h('p', null, 'one')) as never))).toContain('[1]<p>one</p>')
  })

  it('is written in front of a promise in a compiled template', async () => {
    const Page: ComponentFn = () =>
      _ssrDeferred(() => _ssr(['<main>', '', '</main>'], Promise.resolve('<p>one</p>'), _ssrNode(h(Late, { text: 'two' })))) as never

    expect(await read(h(Page, null))).toBe('<main>[1]<p>one</p><!--$pas-->[2]<p>two</p><!--$pae--></main>')
  })

  it('is written in front of the rows of a list that waited', async () => {
    const html = await read(h('ul', null, h(For, { each: ['one', 'two'], by: (text: string) => text, children: (text: string) => h(Late, { text }) })))

    expect(html.indexOf('[1]')).toBeGreaterThan(0)
    expect(html.indexOf('[1]')).toBeLessThan(html.indexOf('<p>one</p>'))
    expect(html.indexOf('[2]')).toBeLessThan(html.indexOf('<p>two</p>'))
  })

  it('is written in front of a boundary that catches errors, whose child waited', async () => {
    const html = await read(h('main', null, h(ErrorBoundary, { fallback: () => 'failed' }, h(Late, { text: 'one' }))))

    expect(html).toMatch(/\[1\]<p>one<\/p>/)
  })

  it('is written in front of the swap of a `<Suspense>`, once, and not for the waits inside it', async () => {
    const html = await read(h('main', null, h(Suspense, { fallback: 'wait' }, h('div', null, h(Late, { text: 'one' }), h(Late, { text: 'two' })))))

    expect(html).toContain('[1]<template id="pyreon-t-0">')
    expect(html).not.toContain('[2]')
  })

  describe.each(backends)('a `<Suspense>` that a compiled layout gets as its children (%s)', (_, compile) => {
    const Layout = pageOf('export const Page = (props) => <main><section>{props.children}</section></main>', compile)
    /** What stands behind each call of the hook. The layout is a part of its own while something in it waits. */
    const behind = (html: string): string[] => [...html.matchAll(/\[\d\](<[^>]*>)/g)].map((match) => match[1]!)

    it('is written in front of the swap, once, and not for the waits inside it', async () => {
      const content = h('div', null, h(Late, { text: 'one' }), h(Late, { text: 'two' }))
      const html = await read(h(Layout, { children: h(Suspense, { fallback: 'wait' }, content) }))

      expect(behind(html)).toEqual(['<main>', '<template id="pyreon-t-0">'])
      expect(html).toContain('<p>two</p>')
    })

    it('is written in front of each swap of two', async () => {
      const part = (text: string) => h(Suspense, { fallback: 'wait' }, h(Late, { text }))
      const html = await read(h(Layout, { children: [part('one'), part('two')] }))

      expect(behind(html)).toEqual(['<main>', '<template id="pyreon-t-0">', '<template id="pyreon-t-1">'])
    })

    it('is written in front of the layout for a fallback that waits', async () => {
      const html = await read(h(Layout, { children: h(Suspense, { fallback: h(Late, { text: 'wait' }) }, h(Late, { text: 'one' })) }))

      expect(html).toContain('<p>wait</p>')
      expect(behind(html)).toEqual(['<main>', '<template id="pyreon-t-0">'])
    })

    it('is not written for content that is there at once', async () => {
      const html = await read(h(Layout, { children: h(Suspense, { fallback: 'wait' }, h('p', null, 'one')) }))

      expect(html).toContain('<p>one</p>')
      expect(behind(html)).toEqual([])
    })

    it('is not written for content whose place an `<ErrorBoundary>` took out', async () => {
      const Fails = (() => {
        throw new Error('no data')
      }) as ComponentFn
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})
      const held = h(ErrorBoundary, { fallback: () => 'failed' }, h(Suspense, { fallback: 'wait' }, h(Late, { text: 'one' })), h(Fails, null))
      const html = await read(h(Layout, { children: held }))
      error.mockRestore()

      expect(html).toContain('failed')
      expect(html).not.toContain('one')
      expect(behind(html)).toEqual(['<main>'])
    })
  })

  it('waits for the prefix', async () => {
    const html = await read(h(Late, { text: 'one' }), { shellPrefix: () => '<head/>' })

    expect(html).toBe('<head/><!--$pas-->[1]<p>one</p><!--$pae-->')
  })

  it('a hook that throws is logged and skipped', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const html = await read(h(Late, { text: 'one' }), {
      beforePart: () => {
        throw new Error('no')
      },
    })

    expect(html).toBe('<!--$pas--><p>one</p><!--$pae-->')
    expect(String(error.mock.calls[0]![0])).toContain('options.beforePart threw')
    error.mockRestore()
  })
})
