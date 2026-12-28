import { ErrorBoundary, h, Suspense } from '@pyreon/core'
import type { ComponentFn } from '@pyreon/core'
import { renderToStream } from '../index'

async function collectStream(stream: ReadableStream<Uint8Array<ArrayBuffer>>): Promise<string> {
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader()
  let out = ''
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    out += value
  }
  return out
}

// PR #233 follow-up: when an async child inside a Suspense boundary
// rejects mid-stream, what happens? The fallback should stay visible,
// the swap must NOT be emitted, and the stream must close (not hang
// waiting for a resolution that will never come).

describe('renderToStream — Suspense boundary rejection', () => {
  test('keeps fallback visible and closes stream when async child rejects', async () => {
    async function Rejects(): Promise<ReturnType<typeof h>> {
      await new Promise<void>((r) => setTimeout(r, 5))
      throw new Error('deliberate test failure')
    }

    const vnode = h(Suspense, {
      fallback: h('p', { id: 'fallback' }, 'loading...'),
      children: h(Rejects as unknown as ComponentFn, null),
    })

    // If the stream hangs, this test will time out. Passing means it
    // closed cleanly via controller.close().
    const html = await collectStream(renderToStream(vnode))

    // Fallback placeholder + content are present
    expect(html).toContain('id="pyreon-s-0"')
    expect(html).toContain('loading...')

    // NO swap template or __NS invocation for this boundary — those only
    // emit on successful resolution. The __NS helper FUNCTION is always
    // inlined once per stream; distinguish definition vs call.
    expect(html).not.toContain('id="pyreon-t-0"')
    expect(html).not.toContain('__NS("pyreon-s-0"')
  })

  test('one rejecting boundary does not abort siblings — other content still streams', async () => {
    async function Rejects(): Promise<ReturnType<typeof h>> {
      await new Promise<void>((r) => setTimeout(r, 5))
      throw new Error('sibling rejection')
    }
    async function Resolves(): Promise<ReturnType<typeof h>> {
      await new Promise<void>((r) => setTimeout(r, 10))
      return h('span', { id: 'ok' }, 'ok')
    }

    const vnode = h(
      'div',
      null,
      h(Suspense, {
        fallback: h('span', { id: 'fb-a' }, 'fb-a'),
        children: h(Rejects as unknown as ComponentFn, null),
      }),
      h(Suspense, {
        fallback: h('span', { id: 'fb-b' }, 'fb-b'),
        children: h(Resolves as unknown as ComponentFn, null),
      }),
    )

    const html = await collectStream(renderToStream(vnode))

    // Both fallbacks shipped
    expect(html).toContain('id="fb-a"')
    expect(html).toContain('id="fb-b"')
    // The resolving sibling's swap still went through. The rejecting
    // sibling (boundary id 0) must NOT swap; the resolving one (id 1)
    // must. Assert the specific invocations.
    expect(html).toContain('id="ok"')
    expect(html).not.toContain('__NS("pyreon-s-0"')
    expect(html).toContain('__NS("pyreon-s-1"')
  })

  test('a waiting part that is dropped neither ends the stream before the others nor holds it open', async () => {
    const answers = (id: string, ms: number, fails = false) =>
      (async () => {
        await new Promise<void>((r) => setTimeout(r, ms))
        if (fails) throw new Error(id)

        return h('b', null, `<${id}>`)
      }) as unknown as ComponentFn
    const Never = (() => new Promise(() => {})) as unknown as ComponentFn
    const content = (...children: ReturnType<typeof h>[]) => h(Suspense, { fallback: h('i', null, 'wait') }, h('main', null, ...children))
    const vnode = h(
      'div',
      null,
      // Its place is taken by the fallback of its own boundary; the one beside it is waited for.
      content(h(ErrorBoundary, { fallback: () => h('u', null, 'dropped') }, h(answers('fails', 5, true), null)), h(answers('slow', 40), null)),
      // Dropped at the limit.
      content(h(answers('never shown', 5), null), h(Never, null)),
    )
    const started = Date.now()
    const html = await collectStream(renderToStream(vnode, { suspenseTimeoutMs: 80 }))
    expect(html).toContain('<u>dropped</u>')
    expect(html).toContain('&lt;slow&gt;')
    expect(html).not.toContain('never shown')
    expect(html.match(/__NS\("pyreon-s-\d+"/g)).toHaveLength(1)
    expect(Date.now() - started).toBeLessThan(2000)
  })
})
