// <ErrorBoundary> during a server render (#5185). A child that throws while the
// server renders renders the boundary's fallback in its place, in string and
// stream mode, and the rest of the page is unchanged. Before the fix
// `renderToString` rejected (the page answered 500) and the stream wrote
// `<!--pyreon-error-->` where the fallback belonged.
import {
  createContext,
  ErrorBoundary,
  h,
  provide,
  registerErrorHandler,
  Suspense,
  useContext,
} from '@pyreon/core'
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { createErrorBoundary } from '@pyreon/core/internal'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderToStream, renderToString } from '../index'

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

/** Every chunk the stream delivered, in order. */
async function chunks(stream: ReadableStream<string>): Promise<string[]> {
  const reader = stream.getReader()
  const out: string[] = []
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    out.push(value)
  }

  return out
}

const tick = (ms = 1) => new Promise<void>((r) => setTimeout(r, ms))

const Boom: ComponentFn = () => {
  throw new Error('boom')
}

const fallback = (err: unknown): VNodeChild => h('p', { class: 'fb' }, `fallback: ${(err as Error).message}`)

const page = (child: VNodeChild): VNodeChild =>
  h('main', null, h('h1', null, 'before'), h(ErrorBoundary, { fallback }, child), h('footer', null, 'after'))

const FALLBACK_RANGE = '<!--$--><!--pyreon-eb:Error:boom--><p class="fb">fallback: boom</p><!--/$-->'
const EXPECTED = `<main><h1>before</h1>${FALLBACK_RANGE}<footer>after</footer></main>`

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

function quiet(): void {
  vi.spyOn(console, 'error').mockImplementation(() => {})
}

describe('<ErrorBoundary> in renderToString', () => {
  it('renders the fallback in place of a child that throws, the rest of the page intact', async () => {
    quiet()
    expect(await renderToString(page(h(Boom, null)) as never)).toBe(EXPECTED)
  })

  it('renders the children unchanged when nothing throws', async () => {
    const html = await renderToString(page(h('span', null, 'ok')) as never)
    expect(html).toBe('<main><h1>before</h1><!--$--><span>ok</span><!--/$--><footer>after</footer></main>')
  })

  it('catches a throw deep in the subtree, after siblings rendered (their output is dropped)', async () => {
    quiet()
    const Deep: ComponentFn = () => h('section', null, h('b', null, 'partial'), h('div', null, h(Boom, null)))
    const html = await renderToString(page(h(Deep, null)) as never)
    expect(html).toBe(EXPECTED)
    expect(html).not.toContain('partial')
  })

  it('catches an async child that rejects', async () => {
    quiet()
    async function Rejects(): Promise<VNodeChild> {
      await tick()
      throw new Error('boom')
    }
    expect(await renderToString(page(h(Rejects as unknown as ComponentFn, null)) as never)).toBe(EXPECTED)
  })

  it('catches a throw from a children accessor', async () => {
    quiet()
    const html = await renderToString(
      page(() => {
        throw new Error('boom')
      }) as never,
    )
    expect(html).toBe(EXPECTED)
  })

  it('the nearest boundary takes the error; a throwing fallback goes to the boundary outside', async () => {
    quiet()
    const inner = h(ErrorBoundary, { fallback: (e: unknown) => h('i', null, `inner ${(e as Error).message}`) }, h(Boom, null))
    expect(await renderToString(h(ErrorBoundary, { fallback }, h('div', null, inner)) as never)).toBe(
      '<!--$--><div><!--$--><!--pyreon-eb:Error:boom--><i>inner boom</i><!--/$--></div><!--/$-->',
    )

    const throwingFallback = h(
      ErrorBoundary,
      {
        fallback: () => {
          throw new Error('fallback broke')
        },
      },
      h(Boom, null),
    )
    expect(await renderToString(h(ErrorBoundary, { fallback }, h('div', null, throwingFallback)) as never)).toBe(
      '<!--$--><!--pyreon-eb:Error:fallback%20broke--><p class="fb">fallback: fallback broke</p><!--/$-->',
    )
  })

  it('without an enclosing boundary the error still rejects the render', async () => {
    await expect(renderToString(h('div', null, h(Boom, null)) as never)).rejects.toThrow('boom')
  })

  it('passes redirect() and notFound() through: they are not errors', async () => {
    quiet()
    const redirectErr = Object.assign(new Error('Redirect to /login'), {
      [Symbol.for('pyreon.redirect')]: { url: '/login', status: 307 },
    })
    const notFoundErr = Object.assign(new Error('Not Found'), { [Symbol.for('pyreon.notFound')]: true })
    const Redirects: ComponentFn = () => {
      throw redirectErr
    }
    const NotFound: ComponentFn = () => {
      throw notFoundErr
    }
    await expect(renderToString(page(h(Redirects, null)) as never)).rejects.toBe(redirectErr)
    await expect(renderToString(page(h(NotFound, null)) as never)).rejects.toBe(notFoundErr)

    // A boundary built to take notFound() (NotFoundBoundary's shape) catches it
    // through a plain boundary between the two.
    const NotFoundCatch = createErrorBoundary((e) => e === notFoundErr)
    const html = await renderToString(
      h(NotFoundCatch, { fallback: () => h('p', null, '404') }, h(ErrorBoundary, { fallback }, h(NotFound, null))) as never,
    )
    expect(html).toBe('<!--$--><!--pyreon-eb:Error:Not%20Found--><p>404</p><!--/$-->')
  })

  it('pops the context frames a throwing subtree left, so siblings after it read their own context', async () => {
    quiet()
    const Ctx = createContext('outer')
    const Provides: ComponentFn = () => {
      provide(Ctx, 'leaked')
      return h(Boom, null)
    }
    const Reader: ComponentFn = () => h('span', null, useContext(Ctx))
    const html = await renderToString(h('div', null, h(ErrorBoundary, { fallback }, h(Provides, null)), h(Reader, null)) as never)
    expect(html).toBe(`<div>${FALLBACK_RANGE}<span>outer</span></div>`)
  })

  it('reports the caught error to registerErrorHandler', async () => {
    quiet()
    const seen: unknown[] = []
    const off = registerErrorHandler((ctx) => seen.push(ctx.error))
    try {
      await renderToString(page(h(Boom, null)) as never)
    } finally {
      off()
    }
    expect(seen).toHaveLength(1)
    expect((seen[0] as Error).message).toBe('boom')
  })

  it('keeps concurrent renders apart: one failing request does not touch another', async () => {
    quiet()
    async function Slow(props: { fail: boolean; id: string }): Promise<VNodeChild> {
      await tick(props.fail ? 2 : 1)
      if (props.fail) throw new Error('boom')
      return h('b', null, props.id)
    }
    const render = (fail: boolean, id: string) =>
      renderToString(page(h(Slow as unknown as ComponentFn<{ fail: boolean; id: string }>, { fail, id })) as never)
    const [a, b, c] = await Promise.all([render(true, 'a'), render(false, 'b'), render(true, 'c')])
    expect(a).toBe(EXPECTED)
    expect(b).toBe('<main><h1>before</h1><!--$--><!--$pas--><b>b</b><!--$pae--><!--/$--><footer>after</footer></main>')
    expect(c).toBe(EXPECTED)
  })

  it('writes nothing of the error into production HTML', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    const html = await renderToString(
      h(ErrorBoundary, { fallback: (e: unknown) => h('p', null, String(e)) }, h(Boom, null)) as never,
    )
    expect(html).not.toContain('boom')
    expect(html).toContain('<!--$--><!--pyreon-eb--><p>Error: [Pyreon] This part of the page failed to render on the server.')
  })
})

describe('<ErrorBoundary> in renderToStream', () => {
  it('renders the fallback in place of a child that throws', async () => {
    quiet()
    expect(await collect(renderToStream(page(h(Boom, null)) as never))).toBe(EXPECTED)
  })

  it('renders the children unchanged when nothing throws', async () => {
    expect(await collect(renderToStream(page(h('span', null, 'ok')) as never))).toBe(
      '<main><h1>before</h1><!--$--><span>ok</span><!--/$--><footer>after</footer></main>',
    )
  })

  it('a child that fails after the shell flushed sends nothing of the failed attempt', async () => {
    quiet()
    // The awaited child is a flush point: what rendered before it goes out.
    async function LateBoom(): Promise<VNodeChild> {
      await tick(2)
      throw new Error('boom')
    }
    const Partial: ComponentFn = () => h('section', null, h('b', null, 'partial'), h(LateBoom as unknown as ComponentFn, null))
    const out = await chunks(renderToStream(page(h(Partial, null)) as never))
    expect(out.length).toBeGreaterThan(1)
    expect(out[0]).toBe('<main><h1>before</h1>')
    expect(out.join('')).toBe(EXPECTED)
    expect(out.join('')).not.toContain('partial')
  })

  it('a boundary after an earlier flush point still renders its fallback', async () => {
    quiet()
    async function Waits(): Promise<VNodeChild> {
      await tick()
      return h('em', null, 'waited')
    }
    const out = await chunks(
      renderToStream(h('div', null, h(Waits as unknown as ComponentFn, null), h(ErrorBoundary, { fallback }, h(Boom, null))) as never),
    )
    expect(out.length).toBeGreaterThan(1)
    expect(out.join('')).toBe(`<div><!--$pas--><em>waited</em><!--$pae-->${FALLBACK_RANGE}</div>`)
  })

  it('nested boundaries and a throwing fallback behave as in string mode', async () => {
    quiet()
    const inner = h(ErrorBoundary, { fallback: (e: unknown) => h('i', null, `inner ${(e as Error).message}`) }, h(Boom, null))
    expect(await collect(renderToStream(h(ErrorBoundary, { fallback }, h('div', null, inner)) as never))).toBe(
      '<!--$--><div><!--$--><!--pyreon-eb:Error:boom--><i>inner boom</i><!--/$--></div><!--/$-->',
    )
    const throwingFallback = h(
      ErrorBoundary,
      {
        fallback: () => {
          throw new Error('fallback broke')
        },
      },
      h(Boom, null),
    )
    expect(await collect(renderToStream(h(ErrorBoundary, { fallback }, h('div', null, throwingFallback)) as never))).toBe(
      '<!--$--><!--pyreon-eb:Error:fallback%20broke--><p class="fb">fallback: fallback broke</p><!--/$-->',
    )
  })

  it('passes redirect() through: the boundary does not render its fallback for it', async () => {
    quiet()
    const Redirects: ComponentFn = () => {
      throw Object.assign(new Error('Redirect to /login'), { [Symbol.for('pyreon.redirect')]: { url: '/login', status: 307 } })
    }
    const html = await collect(renderToStream(page(h(Redirects, null)) as never))
    expect(html).not.toContain('fallback:')
  })

  it('a Suspense boundary inside a failed attempt never swaps, and a later one still can', async () => {
    quiet()
    async function Slow(props: { label: string }): Promise<VNodeChild> {
      await tick(5)
      return h('b', null, props.label)
    }
    const SlowC = Slow as unknown as ComponentFn<{ label: string }>
    const FailsAfterSuspense: ComponentFn = () =>
      h('div', null, h(Suspense, { fallback: h('i', null, 'loading A') }, h(SlowC, { label: 'A' })), h(Boom, null))
    const html = await collect(
      renderToStream(
        h(
          'main',
          null,
          h(ErrorBoundary, { fallback }, h(FailsAfterSuspense, null)),
          h(Suspense, { fallback: h('i', null, 'loading B') }, h(SlowC, { label: 'B' })),
        ) as never,
      ),
    )
    expect(html).not.toContain('loading A')
    expect(html).not.toContain('pyreon-t-0')
    // The swap helper went out with the dropped attempt; the next boundary writes it again.
    expect(html).toContain('function __NS(')
    expect(html.indexOf('function __NS(')).toBeLessThan(html.indexOf('__NS("pyreon-s-1"'))
    expect(html).toContain('<template id="pyreon-t-1"><!--$--><!--$pas--><b>B</b><!--$pae--><!--/$--></template>')
  })

  it('a late Suspense child that throws keeps the Suspense fallback (the boundary was already written)', async () => {
    quiet()
    async function LateBoom(): Promise<VNodeChild> {
      await tick(2)
      throw new Error('boom')
    }
    const html = await collect(
      renderToStream(
        h(ErrorBoundary, { fallback }, h(Suspense, { fallback: h('i', null, 'loading') }, h(LateBoom as unknown as ComponentFn, null))) as never,
      ),
    )
    expect(html).toContain('<i>loading</i>')
    expect(html).not.toContain('fallback: boom')
    expect(html).not.toContain('<template')
  })

  it('a shell component error stays contained while a Suspense boundary resolves', async () => {
    quiet()
    // Before, the in-flight boundary raised a stream-wide counter, so a shell
    // component that threw meanwhile escaped and errored the whole stream.
    async function Slow(): Promise<VNodeChild> {
      await tick(5)
      return h('b', null, 'slow')
    }
    async function ThenBoom(): Promise<VNodeChild> {
      await tick(1)
      throw new Error('shell boom')
    }
    const html = await collect(
      renderToStream(
        h(
          'div',
          null,
          h(Suspense, { fallback: h('i', null, 'loading') }, h(Slow as unknown as ComponentFn, null)),
          h(ThenBoom as unknown as ComponentFn, null),
        ) as never,
      ),
    )
    // The failed async component's range is closed, so hydration can find its end.
    expect(html).toContain('<!--$pas--><!--pyreon-error--><!--$pae--></div>')
    expect(html).toContain('<template id="pyreon-t-0"><!--$--><!--$pas--><b>slow</b><!--$pae--><!--/$--></template>')
  })

  it('writes nothing of the error into production HTML', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    const html = await collect(
      renderToStream(h(ErrorBoundary, { fallback: (e: unknown) => h('p', null, String(e)) }, h(Boom, null)) as never),
    )
    expect(html).not.toContain('boom')
    expect(html).toContain('<!--$--><!--pyreon-eb--><p>Error: [Pyreon] This part of the page failed to render on the server.')
  })
})
