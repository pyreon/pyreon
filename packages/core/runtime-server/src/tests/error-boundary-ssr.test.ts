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
import { createErrorBoundary, _readServerFallback } from '@pyreon/core/internal'
import { _markFlowControl } from '@pyreon/reactivity/internal'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderToStream, renderToString, runWithRequestContext } from '../index'
import { _openHandlerScope, _requestShowedFallback } from '../internal'

/** What the router's `redirect()` and `notFound()` throw, as far as this package sees it (it cannot import the router). */
const flowControl = (message: string): Error => {
  const err = new Error(message)
  _markFlowControl(err)

  return err
}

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

/** Every chunk the stream delivered, in order. */
async function chunks(stream: ReadableStream<Uint8Array<ArrayBuffer>>): Promise<string[]> {
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader()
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

/** The late-swap script body (#5185), locked byte for byte (the browser test pins the same). */
const LATE_SWAP =
  '(function(i,k,s){var t=s.previousSibling,w=document.createTreeWalker(document,128),m,e,n,p,d=0,f,x,z,c,a=[],j;' +
  'while(m=w.nextNode())if(m.data==="pyreon-l:"+i)break;' +
  'e=m&&m.previousSibling;n=e&&e.previousSibling;p=e&&e.parentNode;' +
  'for(;;){if(!n){if(p&&/^(TBODY|TR|COLGROUP)$/.test(p.nodeName)){n=p.previousSibling;p=p.parentNode;continue}break}' +
  'if(n.nodeType===8){if(n.data==="/$")d++;else if(n.data==="$"){if(!d)break;d--}}n=n.previousSibling}' +
  'if(n&&e.nodeType===8&&e.data==="/$"){f=t&&t.content;' +
  'if(f){if(k){x=f.firstChild;while(x.firstChild)f.insertBefore(x.firstChild,x);f.removeChild(x)}' +
  'z=e.parentNode;for(c=n;c!==e;)if(c.contains(e))c=c.firstChild;else{a.push(c);c=c.nextSibling}' +
  'if(n.parentNode!==z){while((x=f.firstChild)&&/^(#c|TEM)/.test(x.nodeName))n.parentNode.insertBefore(x,n);' +
  'if(!/^(T[DHR]|COL)$/.test((x||s).nodeName))n.parentNode.insertBefore(f,n)}z.insertBefore(f,e);' +
  'for(j=0;j<a.length;j++)a[j].remove();e.remove()}}m&&m.remove();t&&t.remove();s.remove();' +
  'z&&!z.firstChild&&document.addEventListener("readystatechange",function(){z.firstChild||z.remove()},{once:1})})'

/** What a released boundary writes after its range when its children failed late (#5185). */
const lateSwap = (range: string, id = 0, nonce = ''): string =>
  `<!--pyreon-l:${id}--><template>${range}</template><script${nonce}>${LATE_SWAP}(${id},0,document.currentScript)</script>`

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
    const redirectErr = flowControl('Redirect to /login')
    const notFoundErr = flowControl('Not Found')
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
    const NotFoundCatch = createErrorBoundary({ accepts: (e) => e === notFoundErr })
    const html = await renderToString(
      h(NotFoundCatch, { fallback: () => h('p', null, '404') }, h(ErrorBoundary, { fallback }, h(NotFound, null))) as never,
    )
    // It has no `read` (NotFoundBoundary's shape), so no marker: hydration
    // renders its fallback again from the children's throw.
    expect(html).toBe('<!--$--><p>404</p><!--/$-->')
    // One that adopts (a route's error page) gets the marker.
    const Adopting = createErrorBoundary({ accepts: (e) => e === notFoundErr, read: _readServerFallback })
    const adopted = await renderToString(h(Adopting, { fallback: () => h('p', null, '404') }, h(NotFound, null)) as never)
    expect(adopted).toBe('<!--$--><!--pyreon-eb:Error:Not%20Found--><p>404</p><!--/$-->')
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

  it("the shell's next real wait releases a held boundary: what it holds goes out before the wait ends", async () => {
    let settle!: () => void
    const gate = new Promise<void>((r) => {
      settle = r
    })
    async function Slow(): Promise<VNodeChild> {
      await gate
      return h('i', null, 'late')
    }
    const Content: ComponentFn = () => h('section', null, h('b', null, 'early'), h(Slow as unknown as ComponentFn, null))
    const reader = renderToStream(page(h(Content, null)) as never).pipeThrough(new TextDecoderStream()).getReader()
    // Nothing settles the child until the content before it has arrived.
    const first = await reader.read()
    expect(first.value).toBe('<main><h1>before</h1><!--$--><section><b>early</b><!--$pas-->')
    settle()
    let rest = ''
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      rest += value
    }
    expect(rest).toBe('<i>late</i><!--$pae--></section><!--/$--><footer>after</footer></main>')
  })

  it('a failure after the release swaps the whole range for the fallback (#5185)', async () => {
    quiet()
    // The awaited child is the shell's real wait: the boundary is released
    // there, its content so far already sent. The failure after it leaves the
    // component out while the children finish (the markup stays balanced),
    // then the fallback goes out in a template with the script that replaces
    // the range with it. Swapped, the document is EXPECTED (string mode).
    async function LateBoom(): Promise<VNodeChild> {
      await tick(2)
      throw new Error('boom')
    }
    const Partial: ComponentFn = () => h('section', null, h('b', null, 'partial'), h(LateBoom as unknown as ComponentFn, null))
    const out = await chunks(renderToStream(page(h(Partial, null)) as never))
    expect(out.length).toBeGreaterThan(1)
    expect(out[0]).toBe('<main><h1>before</h1><!--$--><section><b>partial</b><!--$pas-->')
    expect(out.join('')).toBe(
      `<main><h1>before</h1><!--$--><section><b>partial</b><!--$pas--><!--pyreon-error--><!--$pae--></section><!--/$-->${lateSwap(FALLBACK_RANGE)}<footer>after</footer></main>`,
    )
  })

  it('a late failure is reported once, as a caught error, and marks the request', async () => {
    const seen: unknown[] = []
    const off = registerErrorHandler((ctx) => void seen.push(ctx.error))
    quiet()
    async function LateBoom(): Promise<VNodeChild> {
      await tick(2)
      throw new Error('boom')
    }
    const Partial: ComponentFn = () => h('section', null, h('b', null, 'partial'), h(LateBoom as unknown as ComponentFn, null))
    try {
      await collect(renderToStream(page(h(Partial, null)) as never))
    } finally {
      off()
    }
    expect(seen.map((e) => (e as Error).message)).toEqual(['boom'])
  })

  it('the swap script carries the stream nonce', async () => {
    quiet()
    async function LateBoom(): Promise<VNodeChild> {
      await tick(2)
      throw new Error('boom')
    }
    const html = await collect(renderToStream(page(h('div', null, h(LateBoom as unknown as ComponentFn, null))) as never, { nonce: 'n0nce' }))
    expect(html).toContain(`<!--pyreon-l:0--><template>${FALLBACK_RANGE}</template><script nonce="n0nce">(function(i,k,s){`)
  })

  it('a released boundary passes on what it does not take: redirect() is left out as before', async () => {
    quiet()
    const redirecting = flowControl('redirect')
    async function LateRedirect(): Promise<VNodeChild> {
      await tick(2)
      throw redirecting
    }
    const html = await collect(renderToStream(page(h('div', null, h(LateRedirect as unknown as ComponentFn, null))) as never))
    expect(html).toBe(
      '<main><h1>before</h1><!--$--><div><!--$pas--><!--pyreon-error--><!--$pae--></div><!--/$--><footer>after</footer></main>',
    )
  })

  it('an inner boundary takes its own late failure; the outer range stays', async () => {
    quiet()
    async function LateBoom(): Promise<VNodeChild> {
      await tick(2)
      throw new Error('boom')
    }
    const inner = h(ErrorBoundary, { fallback }, h('p', null, h(LateBoom as unknown as ComponentFn, null)))
    const html = await collect(renderToStream(h(ErrorBoundary, { fallback }, h('div', null, h('b', null, 'outer'), inner)) as never))
    expect(html).toBe(
      `<!--$--><div><b>outer</b><!--$--><p><!--$pas--><!--pyreon-error--><!--$pae--></p><!--/$-->${lateSwap(FALLBACK_RANGE)}</div><!--/$-->`,
    )
  })

  it('nested held boundaries are released together, outermost first', async () => {
    async function Waits(): Promise<VNodeChild> {
      await tick(2)
      return h('i', null, 'waited')
    }
    const inner = h(ErrorBoundary, { fallback }, h('p', null, h('b', null, 'inner'), h(Waits as unknown as ComponentFn, null)))
    const out = await chunks(renderToStream(h(ErrorBoundary, { fallback }, h('div', null, h('b', null, 'outer'), inner)) as never))
    expect(out[0]).toBe('<!--$--><div><b>outer</b><!--$--><p><b>inner</b><!--$pas-->')
    expect(out.join('')).toBe(
      '<!--$--><div><b>outer</b><!--$--><p><b>inner</b><!--$pas--><i>waited</i><!--$pae--></p><!--/$--></div><!--/$-->',
    )
  })

  it("a boundary inside a late Suspense boundary's content is never released: its failure still renders the fallback", async () => {
    quiet()
    async function LateBoom(): Promise<VNodeChild> {
      await tick(2)
      throw new Error('boom')
    }
    const html = await collect(
      renderToStream(
        h(
          Suspense,
          { fallback: h('i', null, 'loading') },
          h(ErrorBoundary, { fallback }, h('section', null, h('b', null, 'partial'), h(LateBoom as unknown as ComponentFn, null))),
        ) as never,
      ),
    )
    expect(html).toContain(`<template id="pyreon-t-0">${FALLBACK_RANGE}</template>`)
    expect(html).not.toContain('partial')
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
      throw flowControl('Redirect to /login')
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
    // The swap helper is no part of the dropped attempt.
    expect(html.split('function __NS(')).toHaveLength(2)
    expect(html.indexOf('function __NS(')).toBeLessThan(html.indexOf('__NS("pyreon-s-1"'))
    expect(html).toContain('<template id="pyreon-t-1"><!--$pas--><b>B</b><!--$pae--></template>')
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
    expect(html).not.toContain('pyreon-t-')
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
    expect(html).toContain('<template id="pyreon-t-0"><!--$pas--><b>slow</b><!--$pae--></template>')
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

describe('the request records that a boundary showed its fallback (#5185)', () => {
  it('renderToString: set when a boundary caught, not when nothing threw; read in the request', async () => {
    quiet()
    const failed = await runWithRequestContext(async () => {
      await renderToString(page(h(Boom, null)) as never)
      return _requestShowedFallback()
    })
    const clean = await runWithRequestContext(async () => {
      await renderToString(page(h('span', null, 'ok')) as never)
      return _requestShowedFallback()
    })
    expect([failed, clean]).toEqual([true, false])
    expect(_requestShowedFallback()).toBe(false)
  })

  it('a handler scope sees it, from a stream too', async () => {
    quiet()
    async function Waits(): Promise<VNodeChild> {
      await tick(2)
      return h('i', null, 'waited')
    }
    const scope = _openHandlerScope(new Request('http://localhost/'))
    const html = await scope.run(() =>
      collect(renderToStream(h('div', null, h(Waits as unknown as ComponentFn, null), page(h(Boom, null))) as never)),
    )
    expect(html).toContain('fallback: boom')
    expect(scope.showedFallback).toBe(true)
    scope.release()
    const other = _openHandlerScope(new Request('http://localhost/'))
    await other.run(() => collect(renderToStream(page(h('span', null, 'ok')) as never)))
    expect(other.showedFallback).toBe(false)
    other.release()
  })

  it('a <Suspense> boundary that timed out counts too: the page keeps its fallback', async () => {
    quiet()
    async function Slow(): Promise<VNodeChild> {
      await tick(30)
      return h('i', null, 'late')
    }
    const suspended = (): VNodeChild =>
      h('div', null, h(Suspense, { fallback: h('b', null, 'waiting') }, h(Slow as unknown as ComponentFn, null)))
    for (const [suspenseTimeoutMs, showed] of [[1, true], [5_000, false]] as const) {
      const scope = _openHandlerScope(new Request('http://localhost/'))
      const html = await scope.run(() => collect(renderToStream(suspended() as never, { suspenseTimeoutMs })))
      expect(html.includes('<i>late</i>')).toBe(!showed)
      expect(scope.showedFallback).toBe(showed)
      scope.release()
    }
    // A boundary that failed counts as well: this one only timed out.
    expect(console.error).not.toHaveBeenCalled()
  })
})
