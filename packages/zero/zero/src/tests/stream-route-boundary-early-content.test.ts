// @vitest-environment node
/**
 * #5185 review: every zero route carries an `errorComponent`, so every route
 * renders inside an error boundary. A streamed page must still deliver the
 * content in front of an awaited async child BEFORE that child resolves: the
 * boundary holds its children back only until the shell's first real wait.
 * Ordering, not milliseconds: the test settles the child itself, after it has
 * read the early content.
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { describe, expect, it } from 'vitest'
import { createServer } from '../entry-server'

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void
  const promise = new Promise<void>((r) => {
    resolve = r
  })

  return { promise, resolve }
}

describe('stream mode: a route error boundary does not hold back early content', () => {
  for (const withErrorPage of [true, false]) {
    it(`content before an awaited async child arrives before the child resolves (errorComponent: ${withErrorPage})`, async () => {
      const gate = deferred()
      const Slow: ComponentFn = (async () => {
        await gate.promise
        return h('p', null, 'LATE-CONTENT')
      }) as unknown as ComponentFn
      const Page: ComponentFn = () => h('main', null, h('h1', null, 'EARLY-CONTENT'), h(Slow, null))
      const ErrorPage: ComponentFn = () => h('p', null, 'error page')
      const handler = createServer({
        routes: [{ path: '/', component: Page, ...(withErrorPage ? { errorComponent: ErrorPage } : {}) }],
        config: { mode: 'ssr', ssr: { mode: 'stream' } },
      })
      const res = await handler(new Request('http://x/'))
      expect(res.status).toBe(200)
      // Safety only: when the early content is (wrongly) held back behind the
      // child, settle it anyway so the assertions below fail instead of the
      // test hanging. The early content then arrives together with the child.
      const safety = setTimeout(gate.resolve, 1000)
      const reader = (res.body as ReadableStream<Uint8Array>).getReader()
      const decoder = new TextDecoder()
      let total = ''
      // Read until the early content is in: the child is still pending.
      while (!total.includes('EARLY-CONTENT')) {
        const { done, value } = await reader.read()
        if (done) break
        total += decoder.decode(value, { stream: true })
      }
      expect(total).toContain('EARLY-CONTENT')
      expect(total).not.toContain('LATE-CONTENT')
      clearTimeout(safety)
      gate.resolve()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        total += decoder.decode(value, { stream: true })
      }
      expect(total).toContain('LATE-CONTENT')
      expect(total).not.toContain('error page')
    })
  }
})
