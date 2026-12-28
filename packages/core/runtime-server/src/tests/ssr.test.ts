import type { ComponentFn, VNode } from '@pyreon/core'
import {
  createContext,
  For,
  Fragment,
  h,
  onUnmount,
  provide,
  pushContext,
  Suspense,
  useContext,
} from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import {
  _ssrAttr,
  configureStoreIsolation,
  renderToStream,
  renderToString,
  runWithRequestContext,
} from '../index'

async function collectStream(stream: ReadableStream<Uint8Array<ArrayBuffer>>): Promise<string> {
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader()
  const chunks: string[] = []
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
  }
  return chunks.join('')
}

// ─── renderToString ───────────────────────────────────────────────────────────

describe('renderToString — elements', () => {
  test('renders a simple element', async () => {
    expect(await renderToString(h('div', null))).toBe('<div></div>')
  })

  test('renders void element self-closing', async () => {
    expect(await renderToString(h('br', null))).toBe('<br />')
  })

  test('renders static text child', async () => {
    expect(await renderToString(h('p', null, 'hello'))).toBe('<p>hello</p>')
  })

  test('escapes text content', async () => {
    expect(await renderToString(h('p', null, '<script>'))).toBe('<p>&lt;script&gt;</p>')
  })

  test('renders nested elements', async () => {
    const vnode = h('ul', null, h('li', null, 'a'), h('li', null, 'b'))
    expect(await renderToString(vnode)).toBe('<ul><li>a</li><li>b</li></ul>')
  })

  test('renders null as empty string', async () => {
    expect(await renderToString(null)).toBe('')
  })
})

describe('renderToString — props', () => {
  test('renders static string prop', async () => {
    expect(await renderToString(h('div', { class: 'box' }))).toBe(`<div class="box"></div>`)
  })

  test('renders boolean prop (true → attribute name only)', async () => {
    const html = await renderToString(h('input', { disabled: true }))
    expect(html).toContain('disabled')
  })

  test('omits false prop', async () => {
    const html = await renderToString(h('input', { disabled: false }))
    expect(html).not.toContain('disabled')
  })

  test('omits event handlers', async () => {
    const html = await renderToString(h('button', { onClick: () => {} }))
    expect(html).not.toContain('onClick')
    expect(html).not.toContain('on-click')
  })

  test('omits key and ref', async () => {
    const html = await renderToString(h('div', { key: 'k', ref: null }))
    expect(html).not.toContain('key')
    expect(html).not.toContain('ref')
  })

  test('renders style object', async () => {
    const html = await renderToString(h('div', { style: { color: 'red', fontSize: '16px' } }))
    expect(html).toContain('color: red')
    expect(html).toContain('font-size: 16px')
  })

  test('renders boolean aria-* state as the string "true"/"false" (not presence-only)', async () => {
    // ARIA state attrs are string enums — a boolean must serialize to its
    // literal value so assistive tech reads the state, and so SSR matches the
    // client's applyStaticProp (no hydration mismatch).
    expect(await renderToString(h('button', { 'aria-checked': true }))).toBe(
      `<button aria-checked="true"></button>`,
    )
    expect(await renderToString(h('button', { 'aria-checked': false }))).toBe(
      `<button aria-checked="false"></button>`,
    )
    const html = await renderToString(h('div', { 'aria-expanded': true, 'aria-selected': false }))
    expect(html).toContain('aria-expanded="true"')
    expect(html).toContain('aria-selected="false"')
  })

  test('keeps HTML boolean attrs presence-based (disabled, NOT disabled="true")', async () => {
    const html = await renderToString(h('input', { disabled: true, hidden: true }))
    expect(html).not.toContain('disabled="true"')
    expect(html).toContain('disabled')
    expect(html).toContain('hidden')
  })

  test('keeps data-* booleans presence-based (NOT data-active="true")', async () => {
    const html = await renderToString(h('div', { 'data-active': true }))
    expect(html).not.toContain('data-active="true"')
    expect(html).toContain('data-active')
  })
})

describe('renderToString — reactive props (signal snapshots)', () => {
  test('snapshots a reactive prop getter', async () => {
    const count = signal(42)
    const html = await renderToString(h('span', { 'data-count': () => count() }))
    expect(html).toBe(`<span data-count="42"></span>`)
  })

  test('snapshots a reactive child getter', async () => {
    const name = signal('world')
    const html = await renderToString(h('p', null, () => name()))
    expect(html).toBe('<p>world</p>')
  })
})

// The sanitized `innerHTML` prop is DOM-based and cannot run in Node, so its
// SSR/stream twins FAIL LOUD (see the XSS regression suite) rather than emit
// raw markup that would execute at initial parse. `dangerouslySetInnerHTML` is
// raw by design and still renders as inner CONTENT (not a literal attribute).
describe('a signal handed over as it is, without a function around it', () => {
  const warn = vi.spyOn(console, 'warn')
  beforeEach(() => void warn.mockReset())
  afterAll(() => warn.mockRestore())

  const text = signal('a')
  const list = signal(['a', 'b'])
  const raw = signal({ __html: '<b>a</b>' })
  test.each<[string, () => VNode, string]>([
    ['a child', () => h('p', null, text), '<p>a</p>'],
    ['one of the children', () => h('p', null, text, h('i', null)), '<p><!--$-->a<!--/$--><i></i></p>'],
    ['an attribute', () => h('p', { title: text }), '<p title="a"></p>'],
    ['a class', () => h('p', { class: text }), '<p class="a"></p>'],
    ['a value', () => h('input', { value: text }), '<input value="a" />'],
    ['dangerouslySetInnerHTML', () => h('p', { dangerouslySetInnerHTML: raw }), '<p><b>a</b></p>'],
    [
      'the list of a For',
      () => h('ul', null, h(For, { each: list, by: (x: string) => x, children: (x: string) => h('li', null, x) })),
      '<li>a</li>',
    ],
  ])('%s: its value, and no warning', async (_what, view, expected) => {
    expect(await renderToString(view())).toContain(expected)
    expect(await collectStream(renderToStream(view()))).toContain(expected)
    expect(warn).not.toHaveBeenCalled()
  })

  test('a row of a For gets its item, also one that is undefined', async () => {
    const rows: unknown[][] = []
    const view = h(For, {
      each: () => [undefined, 1],
      by: String,
      children: (...args: unknown[]) => {
        rows.push(args)

        return h('li', null)
      },
    })
    await renderToString(view)
    expect(rows).toEqual([[undefined], [1]])
  })
})

describe('renderToString — innerHTML / dangerouslySetInnerHTML inner-content rendering', () => {
  test('non-empty innerHTML THROWS during SSR (cannot sanitize server-side)', async () => {
    await expect(renderToString(h('span', { innerHTML: '<em>x</em>' }))).rejects.toThrow(
      /sanitized `innerHTML` prop cannot be sanitized during SSR/,
    )
  })

  test('dangerouslySetInnerHTML renders as inner content, not as an attribute', async () => {
    const html = await renderToString(h('span', { dangerouslySetInnerHTML: { __html: '<em>x</em>' } }))
    expect(html).toBe('<span><em>x</em></span>')
    expect(html).not.toContain('dangerouslySetInnerHTML=')
  })

  test('reactive innerHTML accessor is invoked (not stringified) but still THROWS', async () => {
    // The accessor IS called (no stringified closure leaks), then the non-empty
    // result trips the fail-loud guard — the payload never reaches output.
    let called = false
    const icon = signal('<svg>moon</svg>')
    const html = renderToString(h('span', { innerHTML: () => { called = true; return icon() } }))
    await expect(html).rejects.toThrow(/cannot be sanitized during SSR/)
    expect(called).toBe(true)
  })

  test('reactive dangerouslySetInnerHTML accessor is called at render time', async () => {
    const inner = signal('<em>x</em>')
    const html = await renderToString(
      h('div', { dangerouslySetInnerHTML: () => ({ __html: inner() }) }),
    )
    expect(html).toBe('<div><em>x</em></div>')
    expect(html).not.toContain('=>')
  })

  test('empty/null innerHTML falls back to children', async () => {
    const html = await renderToString(h('span', { innerHTML: '' }, h('em', null, 'child')))
    expect(html).toBe('<span><em>child</em></span>')
  })
})

describe('renderToString — Fragment', () => {
  test('renders Fragment children without wrapper', async () => {
    const vnode = h(Fragment, null, h('span', null, 'a'), h('span', null, 'b'))
    expect(await renderToString(vnode)).toBe('<span>a</span><span>b</span>')
  })
})

describe('renderToString — components', () => {
  test('renders a component', async () => {
    const Greeting = (props: { name: string }) => h('p', null, `Hello, ${props.name}!`)
    const html = await renderToString(h(Greeting, { name: 'Pyreon' }))
    expect(html).toBe('<p>Hello, Pyreon!</p>')
  })

  test('renders a component returning null', async () => {
    const Empty = () => null
    const html = await renderToString(h(Empty, null))
    expect(html).toBe('')
  })
})

// ─── renderToStream ───────────────────────────────────────────────────────────

describe('renderToStream', () => {
  async function collect(stream: ReadableStream<Uint8Array<ArrayBuffer>>): Promise<string> {
    const reader = stream.pipeThrough(new TextDecoderStream()).getReader()
    let result = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      result += value
    }
    return result
  }

  test('streams a simple element', async () => {
    const html = await collect(renderToStream(h('div', null, 'hi')))
    expect(html).toBe('<div>hi</div>')
  })

  test('streams null as empty', async () => {
    expect(await collect(renderToStream(null))).toBe('')
  })

  test('streams chunks progressively — opening tag before children', async () => {
    // An async child that resolves after a delay.
    // The parent opening tag must be enqueued BEFORE the child resolves.
    const chunks: string[] = []
    async function SlowChild() {
      await new Promise<void>((r) => setTimeout(r, 5))
      return h('span', null, 'done')
    }
    const stream = renderToStream(h('div', null, h(SlowChild as unknown as ComponentFn, null)))
    const reader = stream.pipeThrough(new TextDecoderStream()).getReader()
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
    }
    // The opening tag is delivered BEFORE the child resolves: output is
    // batched, but flushed at every real wait (here: the async component).
    expect(chunks[0]).toBe('<div><!--$pas-->')
    expect(chunks[0]).not.toContain('done')
    // Async-component output is wrapped in `<!--$pas-->/<!--$pae-->`
    // sentinel markers so the client hydrate can find the SSR DOM range
    // corresponding to the still-pending Promise and attach reactivity.
    expect(chunks.join('')).toBe('<div><!--$pas--><span>done</span><!--$pae--></div>')
  })

  test('streams async component output', async () => {
    async function Async() {
      await new Promise<void>((r) => setTimeout(r, 1))
      return h('p', null, 'async')
    }
    const html = await collect(renderToStream(h(Async as unknown as ComponentFn, null)))
    // Async component output is bracketed with async-hydrate markers.
    expect(html).toBe('<!--$pas--><p>async</p><!--$pae-->')
  })
})

// ─── Concurrent SSR isolation ────────────────────────────────────────────────

describe('concurrent SSR — context isolation', () => {
  test('two concurrent renderToString calls do not share context', async () => {
    const Ctx = createContext('default')

    // Each HeadInjector runs inside its own ALS scope.
    // If context were shared, the second render would see the first's value.
    function makeInjector(value: string): ComponentFn {
      return function Injector() {
        pushContext(new Map([[Ctx.id, value]]))
        return h('span', null, () => useContext(Ctx))
      }
    }

    // Stagger start slightly so they interleave
    const [html1, html2] = await Promise.all([
      renderToString(h(makeInjector('request-A'), null)),
      renderToString(h(makeInjector('request-B'), null)),
    ])

    expect(html1).toBe('<span>request-A</span>')
    expect(html2).toBe('<span>request-B</span>')
  })

  test('concurrent renders with async components stay isolated', async () => {
    const Ctx = createContext('none')

    function makeApp(value: string): ComponentFn {
      return async function App() {
        // Inject context, then yield (simulates async data loading)
        pushContext(new Map([[Ctx.id, value]]))
        await new Promise<void>((r) => setTimeout(r, 5))
        return h('div', null, () => useContext(Ctx))
      } as unknown as ComponentFn
    }

    const [html1, html2] = await Promise.all([
      renderToString(h(makeApp('R1'), null)),
      renderToString(h(makeApp('R2'), null)),
    ])

    // Async-component output is bracketed with `<!--$pas-->/<!--$pae-->`
    // sentinel markers — the hydrate-side handshake for attaching reactivity.
    expect(html1).toBe('<!--$pas--><div>R1</div><!--$pae-->')
    expect(html2).toBe('<!--$pas--><div>R2</div><!--$pae-->')
  })
})

// ─── Streaming Suspense SSR ───────────────────────────────────────────────────

describe('renderToStream — Suspense boundaries', () => {
  test('streams fallback immediately, then resolved content with swap', async () => {
    async function Slow(): Promise<ReturnType<typeof h>> {
      await new Promise<void>((r) => setTimeout(r, 10))
      return h('p', { id: 'resolved' }, 'loaded')
    }

    const vnode = h(Suspense, {
      fallback: h('p', { id: 'fallback' }, 'loading...'),
      children: h(Slow as unknown as unknown as ComponentFn, null),
    })

    const html = await collectStream(renderToStream(vnode))

    // Fallback placeholder was emitted
    expect(html).toContain('id="pyreon-s-0"')
    expect(html).toContain('loading...')
    // Resolved content emitted in template + swap
    expect(html).toContain('id="pyreon-t-0"')
    expect(html).toContain('loaded')
    expect(html).toContain('__NS')
  })

  test('renderToStream emits chunks progressively (placeholder before resolution)', async () => {
    const chunkOrder: string[] = []

    async function SlowContent(): Promise<ReturnType<typeof h>> {
      await new Promise<void>((r) => setTimeout(r, 10))
      return h('span', null, 'done')
    }

    const vnode = h(
      'div',
      null,
      h(Suspense, {
        fallback: h('span', { id: 'fb' }, 'wait'),
        children: h(SlowContent as unknown as unknown as ComponentFn, null),
      }),
      h('p', null, 'after'),
    )

    const reader = renderToStream(vnode).pipeThrough(new TextDecoderStream()).getReader()
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      chunkOrder.push(value)
    }

    const full = chunkOrder.join('')
    // Placeholder chunk must appear before the resolved template chunk
    const placeholderIdx = full.indexOf('pyreon-s-0')
    const templateIdx = full.indexOf('pyreon-t-0')
    expect(placeholderIdx).toBeGreaterThanOrEqual(0)
    expect(templateIdx).toBeGreaterThan(placeholderIdx)
    // "after" sibling is in the HTML (not blocked by Suspense)
    expect(full).toContain('<p>after</p>')
  })

  test('renderToString renders Suspense children synchronously (no streaming)', async () => {
    async function Data(): Promise<ReturnType<typeof h>> {
      return h('span', null, 'ssr-data')
    }

    const vnode = h(Suspense, {
      fallback: h('span', null, 'fb'),
      children: h(Data as unknown as unknown as ComponentFn, null),
    })

    const html = await renderToString(vnode)
    // renderToString should render fallback via Suspense's sync path
    // (Suspense on server with non-lazy child just shows the fallback or children)
    expect(typeof html).toBe('string')
    expect(html.length).toBeGreaterThan(0)
  })
})

// ─── Configurable Suspense timeout (renderToStream options.suspenseTimeoutMs) ─

describe('renderToStream — suspenseTimeoutMs config', () => {
  async function collect(stream: ReadableStream<Uint8Array<ArrayBuffer>>): Promise<string> {
    const reader = stream.pipeThrough(new TextDecoderStream()).getReader()
    const chunks: string[] = []
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
    }
    return chunks.join('')
  }

  test('explicit short timeout drops post-resolve content for slow boundary', async () => {
    // Boundary takes 100ms to resolve; timeout fires at 20ms → fallback
    // stays visible, no `__NS(` swap call lands. The hard-coded 30_000
    // default would let it through; this asserts the config knob is
    // actually honored end-to-end.
    async function Slow() {
      await new Promise<void>((r) => setTimeout(r, 100))
      return h('div', null, 'resolved-too-late')
    }
    const vnode = h(Suspense, {
      fallback: h('span', null, 'still-loading'),
      children: h(Slow as unknown as ComponentFn, null),
    })
    const html = await collect(renderToStream(vnode, { suspenseTimeoutMs: 20 }))
    // Fallback was emitted before timeout fired
    expect(html).toContain('still-loading')
    // Resolved content was dropped (timed out)
    expect(html).not.toContain('resolved-too-late')
    expect(html).not.toMatch(/__NS\(\s*["']pyreon-s-/)
  })

  test('default 30s timeout preserves pre-config behavior (fast boundary completes)', async () => {
    // Boundary completes in 10ms — well within the 30_000 default.
    // Asserts the default path still works (no regression from
    // adding the option).
    async function Fast() {
      await new Promise<void>((r) => setTimeout(r, 10))
      return h('div', null, 'arrived')
    }
    const vnode = h(Suspense, {
      fallback: h('span', null, 'briefly-loading'),
      children: h(Fast as unknown as ComponentFn, null),
    })
    // No suspenseTimeoutMs → falls back to 30_000 default.
    const html = await collect(renderToStream(vnode))
    expect(html).toContain('briefly-loading') // fallback was emitted
    expect(html).toContain('arrived') // resolved content swapped in
    expect(html).toMatch(/__NS\(\s*["']pyreon-s-0/) // swap call landed
  })

  test('invalid timeout values fall back to default (0, NaN, negative)', async () => {
    // Each of these should be treated as "use the default 30_000"
    // rather than "fire immediately" (a 0ms timeout that fired
    // synchronously would drop EVERY boundary, breaking apps that
    // pass an invalid value through a config layer).
    async function Fast() {
      await new Promise<void>((r) => setTimeout(r, 10))
      return h('div', null, 'arrived')
    }
    const vnode = h(Suspense, {
      fallback: h('span', null, 'briefly-loading'),
      children: h(Fast as unknown as ComponentFn, null),
    })

    for (const bad of [0, -1, Number.NaN]) {
      const html = await collect(
        renderToStream(vnode, { suspenseTimeoutMs: bad }),
      )
      expect(html, `value ${bad} should fall back to default and let the boundary resolve`).toContain('arrived')
    }
  })

  test('Infinity disables the timeout — boundary resolves regardless of duration', async () => {
    // Apps that legitimately need long async work (exports, reports,
    // scheduled SSR jobs) can opt out of the timeout entirely. The
    // race is skipped — only the AbortSignal can stop a hung boundary.
    async function Fast() {
      await new Promise<void>((r) => setTimeout(r, 10))
      return h('div', null, 'arrived')
    }
    const vnode = h(Suspense, {
      fallback: h('span', null, 'briefly-loading'),
      children: h(Fast as unknown as ComponentFn, null),
    })
    const html = await collect(
      renderToStream(vnode, { suspenseTimeoutMs: Infinity }),
    )
    expect(html).toContain('briefly-loading')
    expect(html).toContain('arrived')
    expect(html).toMatch(/__NS\(\s*["']pyreon-s-0/)
  })
})

// ─── Concurrent SSR — context isolation ───────────────────────────────────────

describe('concurrent SSR — context isolation', () => {
  test("50 concurrent requests with async components don't bleed context", async () => {
    const ReqIdCtx = createContext('none')

    // Async component that reads context after a variable delay — simulates DB/fetch latency
    async function AsyncReader(props: { delay: number }): Promise<VNode> {
      await new Promise<void>((r) => setTimeout(r, props.delay))
      const id = useContext(ReqIdCtx)
      return h('span', null, id)
    }

    // Wrapper component that injects a per-request context value then renders AsyncReader
    function RequestWrapper(props: { reqId: string; delay: number }): VNode {
      pushContext(new Map([[ReqIdCtx.id, props.reqId]]))
      return h(AsyncReader as unknown as unknown as ComponentFn, { delay: props.delay })
    }

    const N = 50
    const results = await Promise.all(
      Array.from({ length: N }, (_, i) =>
        renderToString(
          h(RequestWrapper, { reqId: `req-${i}`, delay: Math.floor(Math.random() * 20) }),
        ),
      ),
    )

    // Every render must see its own context value, never another request's
    results.forEach((html, i) => {
      expect(html).toContain(`req-${i}`)
    })
  })

  test('context is isolated even when all requests resolve in reverse order', async () => {
    const ReqIdCtx = createContext('none')

    async function SlowReader(props: { delay: number }): Promise<VNode> {
      await new Promise<void>((r) => setTimeout(r, props.delay))
      return h('span', null, useContext(ReqIdCtx))
    }

    const N = 10
    const results = await Promise.all(
      Array.from({ length: N }, (_, i) => {
        // Higher index = shorter delay → resolves first in reverse order
        const delay = (N - i) * 5
        return renderToString(
          h(
            ((props: { reqId: string; delay: number }): VNode => {
              pushContext(new Map([[ReqIdCtx.id, props.reqId]]))
              return h(SlowReader as unknown as unknown as ComponentFn, { delay: props.delay })
            }) as unknown as ComponentFn,
            { reqId: `id-${i}`, delay },
          ),
        )
      }),
    )

    results.forEach((html, i) => {
      // Async-component output is bracketed with async-hydrate sentinel markers.
      expect(html).toBe(`<!--$pas1--><span>id-${i}</span><!--$pae-->`)
    })
  })
})

// ─── configureStoreIsolation ────────────────────────────────────────────────

describe('configureStoreIsolation', () => {
  test('activates store isolation — withStoreContext wraps in ALS', async () => {
    let provider: (() => Map<string, unknown> | undefined) | null = null
    const mockSetProvider = (fn: () => Map<string, unknown> | undefined) => {
      provider = fn
    }
    configureStoreIsolation(mockSetProvider)
    expect(provider, 'no provider was installed').not.toBeNull()
    const read = provider as unknown as () => Map<string, unknown> | undefined

    // OUTSIDE a render there is no request scope, so the provider yields
    // `undefined` — the registry's signal to use its process default. It used
    // to fabricate a fresh Map here, which silently dropped any store written
    // outside a render.
    expect(read()).toBeUndefined()

    // INSIDE a render it yields that request's own Map, and two renders never
    // share one. That is the property this API exists for, and asserting it
    // here is strictly stronger than the old `toBeInstanceOf(Map)` check.
    let a: Map<string, unknown> | undefined
    let b: Map<string, unknown> | undefined
    const html = await renderToString(
      h(() => {
        a = read()
        return h('div', null, 'store-iso')
      }, null),
    )
    await renderToString(
      h(() => {
        b = read()
        return h('div', null, 'x')
      }, null),
    )
    expect(a).toBeInstanceOf(Map)
    expect(b).toBeInstanceOf(Map)
    expect(a).not.toBe(b)
    expect(html).toBe('<div>store-iso</div>')
  })
})

// ─── runWithRequestContext ───────────────────────────────────────────────────

describe('runWithRequestContext', () => {
  test('provides isolated context for async operations', async () => {
    const Ctx = createContext('default')
    const result = await runWithRequestContext(async () => {
      pushContext(new Map([[Ctx.id, 'request-val']]))
      return useContext(Ctx)
    })
    expect(result).toBe('request-val')
  })

  test('two concurrent runWithRequestContext calls are isolated', async () => {
    const Ctx = createContext('none')
    const [r1, r2] = await Promise.all([
      runWithRequestContext(async () => {
        pushContext(new Map([[Ctx.id, 'ctx-A']]))
        await new Promise<void>((r) => setTimeout(r, 5))
        return useContext(Ctx)
      }),
      runWithRequestContext(async () => {
        pushContext(new Map([[Ctx.id, 'ctx-B']]))
        await new Promise<void>((r) => setTimeout(r, 5))
        return useContext(Ctx)
      }),
    ])
    expect(r1).toBe('ctx-A')
    expect(r2).toBe('ctx-B')
  })
})

// ─── renderToString — uncovered branches ─────────────────────────────────────

describe('renderToString — For component', () => {
  test('renders For with hydration markers', async () => {
    const items = signal(['a', 'b', 'c'])
    const vnode = For({
      each: items,
      by: (item: unknown) => item as string,
      children: (item: unknown) => h('li', null, item as string),
    })
    const html = await renderToString(vnode)
    expect(html).toContain('<!--pyreon-for-->')
    expect(html).toContain('<!--/pyreon-for:a b c-->')
    expect(html).toContain('<li>a</li>')
    expect(html).toContain('<li>b</li>')
    expect(html).toContain('<li>c</li>')
  })
})

describe('renderToString — array children', () => {
  test('renders array of VNodes', async () => {
    const arr = [h('span', null, 'x'), h('span', null, 'y')]
    // Components can return arrays
    const Comp: ComponentFn = () => arr as unknown as VNode
    const html = await renderToString(h(Comp, null))
    expect(html).toContain('<span>x</span>')
    expect(html).toContain('<span>y</span>')
  })
})

describe('renderToString — class and style edge cases', () => {
  test('renders class as array', async () => {
    const html = await renderToString(h('div', { class: ['foo', null, 'bar', false, 'baz'] }))
    expect(html).toContain('class="foo bar baz"')
  })

  test('renders class as object (truthy/falsy)', async () => {
    const html = await renderToString(h('div', { class: { active: true, hidden: false, bold: 1 } }))
    expect(html).toContain('active')
    expect(html).toContain('bold')
    expect(html).not.toContain('hidden')
  })

  test('renders empty class as class="" (CSR parity), nullish class as no attribute', async () => {
    // The client materializes class="" for an empty-string resolution
    // (presence contract — [class] selectors); SSR emitting it too keeps
    // pre/post-hydration CSS identical and lets hydration adopt without an
    // attribute write. Nullish keeps the null-omit contract.
    expect(await renderToString(h('div', { class: '' }))).toBe('<div class=""></div>')
    expect(await renderToString(h('div', { class: null }))).toBe('<div></div>')
    expect(await renderToString(h('div', { class: undefined }))).toBe('<div></div>')
  })

  test('renders numeric class value as string', async () => {
    // cx() converts numbers to strings — class="42" is valid HTML
    const html = await renderToString(h('div', { class: 42 }))
    expect(html).toBe('<div class="42"></div>')
  })

  test('renders class from array', async () => {
    const html = await renderToString(h('div', { class: ['foo', false, 'bar'] }))
    expect(html).toBe('<div class="foo bar"></div>')
  })

  test('renders class from object', async () => {
    const html = await renderToString(
      h('div', { class: { active: true, hidden: false, bold: true } }),
    )
    expect(html).toBe('<div class="active bold"></div>')
  })

  test('renders class from nested array/object', async () => {
    const html = await renderToString(h('div', { class: ['base', { active: true }, ['nested']] }))
    expect(html).toBe('<div class="base active nested"></div>')
  })

  test('renders style as string', async () => {
    const html = await renderToString(h('div', { style: 'color: red' }))
    expect(html).toContain('style="color: red"')
  })

  test('preserves CSS custom-property names verbatim (parity with client applyStyleProp)', async () => {
    // Custom properties (`--x`) are case-sensitive; kebab-casing corrupts the
    // name. Mirrors the client `--`-guard in runtime-dom's applyStyleProp.
    // This is the SSR serialization the CPSE inline-custom-property path
    // depends on (e.g. `style={{ '--u-1n2k4': '2.25rem' }}`).
    const html = await renderToString(
      h('div', { style: { '--u-1n2k4': '2.25rem', '--Brand': 'red', fontSize: '16px' } }),
    )
    expect(html).toContain('--u-1n2k4: 2.25rem') // lowercase hash (the CPSE shape)
    expect(html).toContain('--Brand: red') // uppercase survives (the parity fix)
    expect(html).not.toContain('--brand') // …NOT kebab-corrupted
    expect(html).toContain('font-size: 16px') // non-custom props still kebab
  })

  test('renders empty style object as no attribute', async () => {
    // normalizeStyle with non-object/non-string falls through to return ""
    const html = await renderToString(h('div', { style: 42 }))
    expect(html).toBe('<div></div>')
  })

  test('className takes every value that class takes', async () => {
    for (const value of [['a', { b: true, c: false }], { b: true }, 'a b', '', true, false, null]) {
      const html = await renderToString(h('p', { class: value }))
      expect(await renderToString(h('p', { className: value })), JSON.stringify(value)).toBe(html)
      expect(_ssrAttr('p', 'className', value), JSON.stringify(value)).toBe(_ssrAttr('p', 'class', value))
    }
    expect(await renderToString(h('p', { className: ['a', { b: true, c: false }] }))).toBe('<p class="a b"></p>')
  })

  test('renders className → class and htmlFor → for', async () => {
    const html = await renderToString(h('label', { className: 'lbl', htmlFor: 'inp' }))
    expect(html).toContain('class="lbl"')
    expect(html).toContain('for="inp"')
  })

  test('lowercases a name that is in no standard, as setAttribute does', async () => {
    for (const [prop, attr] of [['dataTestId', 'datatestid'], ['acceptTypes', 'accepttypes'], ['httpMethod', 'httpmethod'], ['TITLE', 'title']]) {
      expect(await renderToString(h('my-upload', { [prop!]: 'val' }))).toBe(`<my-upload ${attr}="val"></my-upload>`)
    }
  })

  // Standard HTML attrs that the spec defines as LOWERCASE-NO-DASH —
  // NOT kebab. Pyreon's JSX types use React-style camelCase (`srcSet`,
  // `fetchPriority`, `crossOrigin`) for ergonomics + TypeScript type
  // checking, but the rendered HTML MUST use the lowercase form. Before
  // the toAttrName allow-list landed, the kebab default emitted
  // `src-set`/`fetch-priority`/`cross-origin` — non-standard names
  // browsers silently ignore. That broke `<Image priority>`'s body
  // <img>'s fetchpriority hint (issue #1351 follow-up).
  test('maps HTML-spec lowercase attrs (srcSet → srcset, fetchPriority → fetchpriority, etc.)', async () => {
    const html = await renderToString(
      h('img', {
        srcSet: '/a.jpg 1x',
        fetchPriority: 'high',
        crossOrigin: 'anonymous',
        referrerPolicy: 'no-referrer',
      }),
    )
    expect(html).toContain('srcset="/a.jpg 1x"')
    expect(html).toContain('fetchpriority="high"')
    expect(html).toContain('crossorigin="anonymous"')
    expect(html).toContain('referrerpolicy="no-referrer"')
    // Negative — none of these standard attrs should ship with a dash.
    expect(html).not.toContain('src-set')
    expect(html).not.toContain('fetch-priority')
    expect(html).not.toContain('cross-origin')
    expect(html).not.toContain('referrer-policy')
  })

  // `accept-charset` and `http-equiv` are the two genuinely kebab HTML
  // attrs — JSX camelCase `acceptCharset` / `httpEquiv` MUST map to the
  // dashed form (not the all-lowercase default).
  test('maps HTML-spec kebab attrs (acceptCharset → accept-charset, httpEquiv → http-equiv)', async () => {
    const html = await renderToString(
      h('form', { acceptCharset: 'UTF-8' }, h('meta', { httpEquiv: 'refresh' })),
    )
    expect(html).toContain('accept-charset="UTF-8"')
    expect(html).toContain('http-equiv="refresh"')
  })

  test('maps tabIndex / readOnly / maxLength / colSpan to lowercase HTML attrs', async () => {
    const html = await renderToString(
      h('input', { tabIndex: 0, readOnly: true, maxLength: 50 }),
    )
    expect(html).toContain('tabindex="0"')
    // Boolean attrs render bare (no `=""`) per Pyreon's SSR convention.
    expect(html).toContain('readonly')
    expect(html).not.toContain('read-only')
    expect(html).toContain('maxlength="50"')
  })

  // PR E expansion — additional HTML camelCase attrs that the spec
  // defines as lowercase-no-dash. Pre-fix these all kebabed wrong
  // (`useMap → use-map`, `frameBorder → frame-border`, etc.) and
  // browsers silently ignored them.
  test('maps form-level / iframe / media camelCase attrs to lowercase HTML', async () => {
    const html = await renderToString(
      h('form', { noValidate: true },
        h('iframe', {
          frameBorder: 0,
          marginHeight: 0,
          marginWidth: 0,
          allowFullScreen: true,
        }),
        h('img', { useMap: '#m1' }),
        h('video', {
          controlsList: 'nodownload',
          disablePictureInPicture: true,
          disableRemotePlayback: true,
        }),
        h('input', { radioGroup: 'g1' }),
        h('track', { srcLang: 'en' }),
        h('button', { popoverTarget: 'p1', popoverTargetAction: 'show' }),
      ),
    )
    expect(html).toContain('novalidate')
    expect(html).toContain('frameborder="0"')
    expect(html).toContain('marginheight="0"')
    expect(html).toContain('marginwidth="0"')
    expect(html).toContain('allowfullscreen')
    expect(html).toContain('usemap="#m1"')
    expect(html).toContain('controlslist="nodownload"')
    expect(html).toContain('disablepictureinpicture')
    expect(html).toContain('disableremoteplayback')
    expect(html).toContain('radiogroup="g1"')
    expect(html).toContain('srclang="en"')
    expect(html).toContain('popovertarget="p1"')
    expect(html).toContain('popovertargetaction="show"')
    // Negative — no kebab forms anywhere.
    expect(html).not.toContain('no-validate')
    expect(html).not.toContain('frame-border')
    expect(html).not.toContain('use-map')
    expect(html).not.toContain('allow-full-screen')
    expect(html).not.toContain('controls-list')
    expect(html).not.toContain('popover-target')
  })
})

describe('renderToString — SVG attribute mapping (PR E)', () => {
  // SVG attrs split into TWO classes per the SVG spec:
  //   1. camelCase canonical — `viewBox`, `preserveAspectRatio`, etc.
  //      MUST stay camelCase or the browser ignores them.
  //   2. CSS-property style kebab — `stroke-width`, `text-anchor`,
  //      etc. MUST be kebab-cased; SVG inherits CSS property names.
  //
  // The default `toAttrName` fallback (replace [A-Z] with `-<lower>`)
  // is WRONG for class 1: `viewBox` becomes `view-box`. PR E adds
  // SVG_ATTRIBUTE_MAP to handle both classes correctly.
  //
  // Before this PR, user-written `<svg>` JSX hit the bug silently —
  // theme.tsx + favicon.ts authors wrote `stroke-width` manually as
  // a workaround. The framework now handles either source spelling
  // correctly.

  test('SVG camelCase attrs preserve canonical form (viewBox, preserveAspectRatio)', async () => {
    const html = await renderToString(
      h('svg', { viewBox: '0 0 24 24', preserveAspectRatio: 'xMidYMid meet' }),
    )
    expect(html).toContain('viewBox="0 0 24 24"')
    expect(html).toContain('preserveAspectRatio="xMidYMid meet"')
    expect(html).not.toContain('view-box')
    expect(html).not.toContain('preserve-aspect-ratio')
  })

  test('SVG presentation attrs become kebab CSS-property style (strokeWidth → stroke-width)', async () => {
    const html = await renderToString(
      h('path', {
        strokeWidth: 2,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        fillOpacity: 0.5,
        textAnchor: 'middle',
      }),
    )
    expect(html).toContain('stroke-width="2"')
    expect(html).toContain('stroke-linecap="round"')
    expect(html).toContain('stroke-linejoin="round"')
    expect(html).toContain('fill-opacity="0.5"')
    expect(html).toContain('text-anchor="middle"')
    // Negative — none collapse to a single lowercase token.
    expect(html).not.toContain('strokewidth')
    expect(html).not.toContain('strokelinecap')
    expect(html).not.toContain('textanchor')
  })

  test('SVG gradient / pattern / filter camelCase attrs preserved', async () => {
    const html = await renderToString(
      h('linearGradient', {
        gradientUnits: 'userSpaceOnUse',
        gradientTransform: 'rotate(45)',
      }),
    )
    expect(html).toContain('gradientUnits="userSpaceOnUse"')
    expect(html).toContain('gradientTransform="rotate(45)"')
  })

  test('SVG single-word attrs (cx, cy, r, fill, stroke) — already lowercase, pass through unchanged', async () => {
    // These have no uppercase chars, so the toAttrName fallback never
    // fires. The test locks the no-mutation behavior.
    const html = await renderToString(
      h('circle', { cx: 12, cy: 12, r: 5, fill: 'red', stroke: 'blue' }),
    )
    expect(html).toContain('cx="12"')
    expect(html).toContain('cy="12"')
    expect(html).toContain('r="5"')
    expect(html).toContain('fill="red"')
    expect(html).toContain('stroke="blue"')
  })

  test('user-written kebab SVG attrs (stroke-width via kebab) ALSO work (back-compat)', async () => {
    // theme.tsx + favicon.ts use kebab directly. Must keep working —
    // toAttrName handles them via the fallback (no uppercase → pass
    // through unchanged).
    const html = await renderToString(
      h('path', { 'stroke-width': '2', 'stroke-linecap': 'round' }),
    )
    expect(html).toContain('stroke-width="2"')
    expect(html).toContain('stroke-linecap="round"')
  })

  test('SVG markerEnd / clipPath / floodColor — CSS-property style kebab', async () => {
    const html = await renderToString(
      h('g', {
        markerEnd: 'url(#arrow)',
        markerStart: 'url(#dot)',
        clipPath: 'url(#clip)',
        clipRule: 'evenodd',
        floodColor: 'red',
        stopColor: 'blue',
      }),
    )
    expect(html).toContain('marker-end="url(#arrow)"')
    expect(html).toContain('marker-start="url(#dot)"')
    expect(html).toContain('clip-path="url(#clip)"')
    expect(html).toContain('clip-rule="evenodd"')
    expect(html).toContain('flood-color="red"')
    expect(html).toContain('stop-color="blue"')
  })
})

describe('renderToString — URL injection blocking', () => {
  test('blocks javascript: in href', async () => {
    const html = await renderToString(h('a', { href: 'javascript:alert(1)' }))
    expect(html).not.toContain('javascript')
    expect(html).toBe('<a></a>')
  })

  test('blocks data: in src', async () => {
    const html = await renderToString(h('img', { src: 'data:text/html,<h1>hi</h1>' }))
    expect(html).not.toContain('data:')
  })
})

describe('renderToString — null/undefined/boolean prop values', () => {
  test('omits null and undefined props', async () => {
    const html = await renderToString(h('div', { 'data-a': null, 'data-b': undefined }))
    expect(html).toBe('<div></div>')
  })

  test('renders number children', async () => {
    const html = await renderToString(h('span', null, 42))
    expect(html).toBe('<span>42</span>')
  })

  test('omits true children (booleans render nothing, as on the client)', async () => {
    const html = await renderToString(h('span', null, true))
    expect(html).toBe('<span></span>')
  })

  test('omits false children', async () => {
    const html = await renderToString(h('span', null, false))
    expect(html).toBe('<span></span>')
  })

  // SSR↔client parity for the recommended ARIA shape `aria-x={cond ? 'true' : undefined}`.
  // The undefined branch must be ABSENT in the SSR HTML — matching the client
  // template fast path's `_setAttr` (= applyAttrProp), which removeAttributes on
  // nullish. A divergence here (SSR absent vs client `="undefined"`) was a latent
  // hydration mismatch before the compiler `attrSetter` mirrored applyStaticProp.
  test('aria-disabled={undefined} branch is ABSENT (client-hydration parity)', async () => {
    expect(await renderToString(h('button', { 'aria-disabled': undefined }))).toBe(
      '<button></button>',
    )
    expect(await renderToString(h('button', { 'aria-disabled': 'true' }))).toBe(
      '<button aria-disabled="true"></button>',
    )
    // Boolean HTML attr: `hidden={false}` absent, matching client presence semantics.
    expect(await renderToString(h('div', { hidden: false }))).toBe('<div></div>')
  })
})

describe('renderToString — component with children via h()', () => {
  test('mergeChildrenIntoProps passes children to component', async () => {
    const Wrapper: ComponentFn = (props: Record<string, unknown>) => {
      return h('div', null, props.children as VNode)
    }
    const html = await renderToString(h(Wrapper, null, h('span', null, 'child')))
    expect(html).toBe('<div><span>child</span></div>')
  })

  test('mergeChildrenIntoProps passes multiple children as array', async () => {
    const Wrapper: ComponentFn = (props: Record<string, unknown>) => {
      const kids = props.children as VNode[]
      return h('div', null, ...kids)
    }
    const html = await renderToString(h(Wrapper, null, h('a', null, '1'), h('b', null, '2')))
    expect(html).toBe('<div><a>1</a><b>2</b></div>')
  })

  test('does not override explicit children prop', async () => {
    const Wrapper: ComponentFn = (props: Record<string, unknown>) => {
      return h('div', null, props.children as VNode)
    }
    const html = await renderToString(h(Wrapper, { children: h('em', null, 'explicit') }))
    expect(html).toBe('<div><em>explicit</em></div>')
  })
})

// ─── renderToStream — uncovered branches ─────────────────────────────────────

describe('renderToStream — additional coverage', () => {
  async function collect(stream: ReadableStream<Uint8Array<ArrayBuffer>>): Promise<string> {
    const reader = stream.pipeThrough(new TextDecoderStream()).getReader()
    let result = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      result += value
    }
    return result
  }

  test('streams Fragment children', async () => {
    const html = await collect(
      renderToStream(h(Fragment, null, h('a', null, '1'), h('b', null, '2'))),
    )
    expect(html).toBe('<a>1</a><b>2</b>')
  })

  test('streams For component with markers', async () => {
    const items = signal(['x', 'y'])
    const vnode = For({
      each: items,
      by: (item: unknown) => item as string,
      children: (item: unknown) => h('li', null, item as string),
    })
    const html = await collect(renderToStream(vnode))
    expect(html).toContain('<!--pyreon-for-->')
    expect(html).toContain('<li>x</li>')
    expect(html).toContain('<li>y</li>')
    expect(html).toContain('<!--/pyreon-for:x y-->')
  })

  test('streams reactive getter children', async () => {
    const name = signal('streamed')
    const html = await collect(renderToStream(h('p', null, () => name())))
    expect(html).toContain('streamed')
  })

  test('streams number and boolean children', async () => {
    const html = await collect(renderToStream(h('span', null, 99)))
    expect(html).toContain('99')
  })

  test('streams array children', async () => {
    const Comp: ComponentFn = () => [h('a', null, '1'), h('b', null, '2')] as unknown as VNode
    const html = await collect(renderToStream(h(Comp, null)))
    expect(html).toContain('<a>1</a>')
    expect(html).toContain('<b>2</b>')
  })

  test('streams void elements', async () => {
    const html = await collect(renderToStream(h('img', { src: '/pic.png' })))
    expect(html).toContain('<img')
    expect(html).toContain('/>')
  })

  test('streams component returning null', async () => {
    const Empty: ComponentFn = () => null
    const html = await collect(renderToStream(h(Empty, null)))
    expect(html).toBe('')
  })

  test('streams false/null children as empty', async () => {
    const html = await collect(renderToStream(h('div', null, false, null)))
    expect(html).toBe('<div></div>')
  })

  test('streams string children directly', async () => {
    const html = await collect(renderToStream(h('p', null, 'text & <tag>')))
    expect(html).toContain('text &amp; &lt;tag&gt;')
  })

  test('multiple Suspense boundaries get incrementing IDs', async () => {
    async function Slow1(): Promise<VNode> {
      await new Promise<void>((r) => setTimeout(r, 5))
      return h('span', null, 's1')
    }
    async function Slow2(): Promise<VNode> {
      await new Promise<void>((r) => setTimeout(r, 5))
      return h('span', null, 's2')
    }
    const vnode = h(
      'div',
      null,
      h(Suspense, {
        fallback: h('p', null, 'fb1'),
        children: h(Slow1 as unknown as unknown as ComponentFn, null),
      }),
      h(Suspense, {
        fallback: h('p', null, 'fb2'),
        children: h(Slow2 as unknown as unknown as ComponentFn, null),
      }),
    )
    const html = await collect(renderToStream(vnode))
    expect(html).toContain('pyreon-s-0')
    expect(html).toContain('pyreon-s-1')
    expect(html).toContain('pyreon-t-0')
    expect(html).toContain('pyreon-t-1')
    // The swap script should only be emitted once
    const scriptMatches = html.match(/function __NS/g)
    expect(scriptMatches).toHaveLength(1)
  })
})

// ─── Concurrent SSR isolation ─────────────────────────────────────────────────

describe('concurrent SSR isolation', () => {
  test('50 concurrent renders produce correct isolated output', async () => {
    function Page(props: { id: number }) {
      return h('div', { 'data-id': props.id }, `page-${props.id}`)
    }

    const renders = Array.from({ length: 50 }, (_, i) =>
      runWithRequestContext(() =>
        renderToString(h(Page as unknown as unknown as ComponentFn, { id: i })),
      ),
    )
    const results = await Promise.all(renders)

    for (let i = 0; i < 50; i++) {
      const html = results[i]
      expect(html).toContain(`data-id="${i}"`)
      expect(html).toContain(`page-${i}`)
    }
  })

  test('concurrent renders with different props do not leak state', async () => {
    function UserPage(props: { name: string }) {
      return h('div', null, `user:${props.name}`)
    }

    // Launch 40 concurrent renders with alternating data
    const renders = Array.from({ length: 40 }, (_, i) =>
      runWithRequestContext(() => {
        const name = i % 2 === 0 ? `alice-${i}` : `bob-${i}`
        return renderToString(h(UserPage as unknown as unknown as ComponentFn, { name }))
      }),
    )
    const results = await Promise.all(renders)

    for (let i = 0; i < 40; i++) {
      const expected = i % 2 === 0 ? `user:alice-${i}` : `user:bob-${i}`
      expect(results[i]).toContain(expected)
    }
  })

  test('concurrent renders with async components stay isolated', async () => {
    async function SlowPage(props: { label: string }): Promise<VNode> {
      await new Promise<void>((r) => setTimeout(r, Math.random() * 10))
      return h('span', null, props.label)
    }

    const renders = Array.from({ length: 30 }, (_, i) =>
      runWithRequestContext(() =>
        renderToString(h(SlowPage as unknown as unknown as ComponentFn, { label: `item-${i}` })),
      ),
    )
    const results = await Promise.all(renders)

    for (let i = 0; i < 30; i++) {
      expect(results[i]).toContain(`item-${i}`)
    }
  })
})

// ─── Additional coverage — edge cases ─────────────────────────────────────────

describe('renderToString — escapeHtml edge cases', () => {
  test('escapes single quotes in attribute values', async () => {
    const html = await renderToString(h('div', { title: "it's here" }))
    expect(html).toContain('it&#39;s here')
  })

  test('escapes ampersand in text content', async () => {
    const html = await renderToString(h('p', null, 'A & B'))
    expect(html).toBe('<p>A &amp; B</p>')
  })

  test('escapes double quotes in attribute values', async () => {
    const html = await renderToString(h('div', { title: 'say "hello"' }))
    expect(html).toContain('say &quot;hello&quot;')
  })
})

describe('renderToStream — boolean and edge-case children', () => {
  async function collect(stream: ReadableStream<Uint8Array<ArrayBuffer>>): Promise<string> {
    const reader = stream.pipeThrough(new TextDecoderStream()).getReader()
    let result = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      result += value
    }
    return result
  }

  test('streams boolean true child as empty', async () => {
    const html = await collect(renderToStream(h('span', null, true)))
    expect(html).toBe('<span></span>')
  })

  test('streams boolean false child as empty', async () => {
    const html = await collect(renderToStream(h('span', null, false)))
    expect(html).toBe('<span></span>')
  })

  test('streams props with reactive getter', async () => {
    const cls = signal('active')
    const html = await collect(renderToStream(h('div', { class: () => cls() })))
    expect(html).toContain('class="active"')
  })

  test('streams element with multiple props', async () => {
    const html = await collect(
      renderToStream(h('input', { type: 'text', placeholder: 'enter', disabled: true })),
    )
    expect(html).toContain('type="text"')
    expect(html).toContain('placeholder="enter"')
    expect(html).toContain('disabled')
  })
})

describe('renderToStream — Suspense edge cases', () => {
  async function collect(stream: ReadableStream<Uint8Array<ArrayBuffer>>): Promise<string> {
    const reader = stream.pipeThrough(new TextDecoderStream()).getReader()
    let result = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      result += value
    }
    return result
  }

  test('Suspense boundary with no fallback prop', async () => {
    async function Content(): Promise<VNode> {
      await new Promise<void>((r) => setTimeout(r, 5))
      return h('span', null, 'content')
    }

    const vnode = h(Suspense, {
      fallback: h('span', null, ''),
      children: h(Content as unknown as ComponentFn, null),
    })
    const html = await collect(renderToStream(vnode))
    expect(html).toContain('content')
  })

  test('Suspense boundary with no children prop', async () => {
    const vnode = h(Suspense, {
      fallback: h('span', null, 'loading'),
    })
    const html = await collect(renderToStream(vnode))
    expect(html).toContain('loading')
  })
})

describe('renderToString — prop rendering edge cases', () => {
  test('renders true boolean prop as attribute name only (escaped)', async () => {
    const html = await renderToString(h('input', { disabled: true }))
    expect(html).toContain('disabled')
    // Should not contain ="true"
    expect(html).not.toContain('disabled="true"')
  })

  test('omits props with null value', async () => {
    const html = await renderToString(h('div', { 'data-x': null }))
    expect(html).toBe('<div></div>')
  })

  test('omits props with undefined value', async () => {
    const html = await renderToString(h('div', { 'data-x': undefined }))
    expect(html).toBe('<div></div>')
  })

  test('blocks javascript: URI in action attribute', async () => {
    const html = await renderToString(h('form', { action: 'javascript:void(0)' }))
    expect(html).not.toContain('javascript')
  })

  test('blocks data:text/html URI in href attribute', async () => {
    const html = await renderToString(h('a', { href: 'data:text/html,<script>alert(1)</script>' }))
    expect(html).not.toContain('data:')
  })

  // Regression: SSR/SSG used to strip ALL data: URIs on URL attributes, silently
  // dropping the imagePlugin blur/color placeholders from the static HTML. A
  // data:image on an image-context element is safe and must round-trip. Mirrors
  // @pyreon/runtime-dom's allow matrix (props.ts `isSafeImageDataUri`).
  describe('image data: URIs on image-source attributes (allowed)', () => {
    test('img src — base64 webp passes', async () => {
      const uri = 'data:image/webp;base64,UklGRvoAAABXRUJQVlA4'
      const html = await renderToString(h('img', { src: uri }))
      expect(html).toContain(`src="${uri}"`)
    })

    test('img src — base64 png passes', async () => {
      const uri =
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
      const html = await renderToString(h('img', { src: uri }))
      expect(html).toContain(uri)
    })

    test('img src — url-encoded svg (no script) passes', async () => {
      const uri =
        "data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20width='1'%20height='1'%3E%3Crect%20fill='%23808080'%20width='1'%20height='1'/%3E%3C/svg%3E"
      const html = await renderToString(h('img', { src: uri }))
      expect(html).toContain('data:image/svg+xml')
    })

    test('img src — raw svg (no script) passes', async () => {
      const uri = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>'
      const html = await renderToString(h('img', { src: uri }))
      expect(html).toContain('data:image/svg+xml')
    })

    test('video poster — base64 webp passes', async () => {
      const uri = 'data:image/webp;base64,UklGRvoAAABXRUJQVlA4'
      const html = await renderToString(h('video', { poster: uri }))
      expect(html).toContain(`poster="${uri}"`)
    })
  })

  describe('image data: URIs — unsafe shapes stay blocked', () => {
    test('img src — svg with onload= is blocked', async () => {
      const html = await renderToString(
        h('img', { src: 'data:image/svg+xml,<svg onload=alert(1)></svg>' }),
      )
      expect(html).not.toContain('data:')
    })

    test('img src — svg with <script> is blocked', async () => {
      const html = await renderToString(
        h('img', { src: 'data:image/svg+xml,<svg><script>alert(1)</script></svg>' }),
      )
      expect(html).not.toContain('data:')
    })

    test('img src — base64 svg with onload is blocked', async () => {
      const uri = `data:image/svg+xml;base64,${btoa('<svg onload=alert(1)></svg>')}`
      const html = await renderToString(h('img', { src: uri }))
      expect(html).not.toContain('data:')
    })

    test('iframe src — data:text/html stays blocked', async () => {
      const html = await renderToString(
        h('iframe', { src: 'data:text/html,<script>alert(1)</script>' }),
      )
      expect(html).not.toContain('data:')
    })

    test('object data — data:text/html stays blocked', async () => {
      const html = await renderToString(
        h('object', { data: 'data:text/html,<script>alert(1)</script>' }),
      )
      expect(html).not.toContain('data:')
    })

    test('anchor href — data:image is blocked (not an image context)', async () => {
      const html = await renderToString(h('a', { href: 'data:image/png;base64,iVBORw0KGgo=' }))
      expect(html).not.toContain('data:')
    })

    test('embed src — data:image is blocked (image-src key, non-image-context tag)', async () => {
      const html = await renderToString(h('embed', { src: 'data:image/png;base64,iVBORw0KGgo=' }))
      expect(html).not.toContain('data:')
    })

    test('img src — javascript: stays blocked', async () => {
      const html = await renderToString(h('img', { src: 'javascript:alert(1)' }))
      expect(html).not.toContain('javascript:')
    })

    test('img src — svg+xml with no payload comma is blocked (malformed)', async () => {
      const html = await renderToString(h('img', { src: 'data:image/svg+xml;base64' }))
      expect(html).not.toContain('data:')
    })

    test('img src — svg+xml with undecodable base64 is blocked', async () => {
      const html = await renderToString(
        h('img', { src: 'data:image/svg+xml;base64,@@@not-base64@@@' }),
      )
      expect(html).not.toContain('data:')
    })

    test('img src — svg+xml with malformed %-escape falls back to raw scan and blocks <script>', async () => {
      const html = await renderToString(
        h('img', { src: 'data:image/svg+xml,<svg><script>x</script>%ZZ</svg>' }),
      )
      expect(html).not.toContain('data:')
    })
  })

  test('allows safe URLs in href', async () => {
    const html = await renderToString(h('a', { href: 'https://example.com' }))
    expect(html).toContain('href="https://example.com"')
  })

  test('renders style object with camelCase keys as kebab-case', async () => {
    const html = await renderToString(h('div', { style: { backgroundColor: 'red' } }))
    expect(html).toContain('background-color: red')
  })

  test('renders style object with auto-px for numeric values', async () => {
    const html = await renderToString(
      h('div', { style: { height: 100, marginTop: 20, opacity: 0.5, zIndex: 10 } }),
    )
    expect(html).toContain('height: 100px')
    expect(html).toContain('margin-top: 20px')
    expect(html).toContain('opacity: 0.5')
    expect(html).toContain('z-index: 10')
  })

  test('renders the names of a vendor as the browser reads them', async () => {
    const html = await renderToString(h('p', { style: { WebkitLineClamp: 2, msOverflowStyle: 'none' } }))
    expect(html).toBe('<p style="-webkit-line-clamp: 2; -ms-overflow-style: none"></p>')
  })
})

describe('renderToStream — error handling', () => {
  async function collectStream(stream: ReadableStream<Uint8Array<ArrayBuffer>>): Promise<string> {
    const reader = stream.pipeThrough(new TextDecoderStream()).getReader()
    let result = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      result += value
    }
    return result
  }

  test('stream emits error comment when component throws outside Suspense', async () => {
    function Boom(): VNode {
      throw new Error('render error')
    }

    const html = await collectStream(renderToStream(h(Boom as ComponentFn, null)))
    expect(html).toContain('<!--pyreon-error-->')
  })

  test('stream renders element with skipped prop (event handler)', async () => {
    // Event handlers return null from renderProp — exercises `if (attr)` false branch in streamNode
    const html = await collectStream(
      renderToStream(h('button', { onClick: () => {}, id: 'btn' }, 'click')),
    )
    expect(html).toContain('<button id="btn">')
    expect(html).not.toContain('onClick')
  })
})

// ─── Edge-case branches ──────────────────────────────────────────────────────

describe('edge-case branches', () => {
  test('async component returning null via renderToString', async () => {
    async function NullComp(): Promise<null> {
      return null
    }
    const html = await renderToString(h(NullComp as unknown as ComponentFn, null))
    // Markers bracket the (empty) resolved output — the client hydrate
    // walker can still find them and confirm the async subtree is empty.
    expect(html).toBe('<!--$pas--><!--$pae-->')
  })

  test('Suspense in stream without streaming context (renderToString path)', async () => {
    // This tests the !ctx branch in streamSuspenseBoundary
    // renderToString handles Suspense via renderNode, not streamNode, so we test it there
    function Child(): VNode {
      return h('span', null, 'resolved')
    }
    const vnode = h(Suspense, {
      fallback: h('span', null, 'loading'),
      children: h(Child as ComponentFn, null),
    })
    const html = await renderToString(vnode)
    expect(typeof html).toBe('string')
  })
})

// ─── renderToString — Suspense with async components ─────────────────────────

describe('renderToString — Suspense async paths', () => {
  test('renderToString with Suspense waits for async component and renders inline', async () => {
    async function AsyncData(): Promise<ReturnType<typeof h>> {
      await new Promise<void>((r) => setTimeout(r, 5))
      return h('p', { id: 'content' }, 'loaded data')
    }

    const vnode = h(Suspense, {
      fallback: h('span', null, 'loading...'),
      children: h(AsyncData as unknown as ComponentFn, null),
    })

    const html = await renderToString(vnode)
    // The async content should be present (renderToString awaits async components)
    expect(html).toContain('loaded data')
  })

  test('renderToString with Suspense where async component throws propagates error', async () => {
    async function FailingComponent(): Promise<ReturnType<typeof h>> {
      await new Promise<void>((r) => setTimeout(r, 1))
      throw new Error('SSR component failure')
    }

    const vnode = h(Suspense, {
      fallback: h('span', null, 'fallback'),
      children: h(FailingComponent as unknown as ComponentFn, null),
    })

    // renderToString does not catch per-boundary — the error propagates
    await expect(renderToString(vnode)).rejects.toThrow('SSR component failure')
  })
})

describe('renderToStream — Suspense error fallback', () => {
  test('renderToStream keeps fallback visible when async component throws', async () => {
    async function ThrowingChild(): Promise<ReturnType<typeof h>> {
      await new Promise<void>((r) => setTimeout(r, 5))
      throw new Error('stream component error')
    }

    const vnode = h(Suspense, {
      fallback: h('span', { id: 'fb' }, 'fallback content'),
      children: h(ThrowingChild as unknown as ComponentFn, null),
    })

    const html = await collectStream(renderToStream(vnode))
    // Fallback should be present
    expect(html).toContain('fallback content')
    // No swap script invocation should be emitted (error was caught, no template + swap)
    expect(html).not.toContain('pyreon-t-')
    expect(html).not.toContain('__NS("pyreon-s-')
  })
})

// ─── Late content stays in its `<template>` ───────────────────────────────────

describe('renderToStream — raw HTML in late content', () => {
  test('an end tag `</template>` that closes nothing closes nothing there either', async () => {
    async function Raw(): Promise<ReturnType<typeof h>> {
      await new Promise<void>((r) => setTimeout(r, 5))
      return h('div', { dangerouslySetInnerHTML: { __html: '<b>a</b></template><i>b</i>' } })
    }

    const vnode = h(Suspense, {
      fallback: h('span', null, 'loading'),
      children: h(Raw as unknown as ComponentFn, null),
    })

    const html = await collectStream(renderToStream(vnode))
    expect(html).toContain('<template id="pyreon-t-0"><!--$pas--><div><b>a</b></template-><i>b</i></div><!--$pae--></template>')
  })
})

// ─── For SSR — key markers ───────────────────────────────────────────────────

describe('renderToString — For key markers', () => {
  test('emits key markers for each item', async () => {
    const items = [
      { id: 1, name: 'a' },
      { id: 2, name: 'b' },
    ]
    const vnode = h(For, {
      each: () => items,
      by: (r: { id: number }) => r.id,
      children: (item: { id: number; name: string }) => h('li', null, item.name),
    })
    const html = await renderToString(vnode)
    // Single-element rows: keys travel once, on the closing marker.
    expect(html).toBe('<!--pyreon-for--><li>a</li><li>b</li><!--/pyreon-for:1 2-->')
  })

  test('For markers appear in correct order', async () => {
    const items = [
      { id: 10, name: 'first' },
      { id: 20, name: 'second' },
      { id: 30, name: 'third' },
    ]
    const vnode = h(For, {
      each: () => items,
      by: (r: { id: number }) => r.id,
      children: (item: { id: number; name: string }) => h('span', null, item.name),
    })
    const html = await renderToString(vnode)
    // The closing-marker key list is in row order.
    expect(html).toContain('<!--/pyreon-for:10 20 30-->')
  })

  test('For with empty array emits boundary markers only', async () => {
    const vnode = h(For, {
      each: () => [],
      by: (r: unknown) => r,
      children: () => h('li', null, 'nope'),
    })
    const html = await renderToString(vnode)
    expect(html).toBe('<!--pyreon-for--><!--/pyreon-for-->')
  })
})

// ─── For SSR — key markers in stream ─────────────────────────────────────────

// ─── Bug 4: SSR provide() context cleanup across siblings ───────────────────
//
// Regression: pre-fix, `renderComponent` invoked `runWithHooks(...)` to render
// each component but DESTRUCTURED only the vnode — never invoked the
// component's unmount hooks. `provide(context, value)` registers
// `onUnmount(popContext)` to clean up its pushed context frame on unmount.
// Without unmount-hook invocation during SSR, every `provide()` call left
// its context frame on the global stack permanently. Subsequent siblings
// saw the leaked context value instead of the outer provider's value.
//
// Real-world manifestation (bokisch.com): a `<PyreonUI inversed>` inside an
// `<Intro>` section flipped mode to dark and pushed it as context. After
// Intro rendered, every subsequent section (`<Quote>`, `<Companies>`, etc.)
// saw the inverted dark mode → all sections rendered in dark even though
// the page was in light mode → wrong colors everywhere.

describe('SSR — provide() context cleanup across siblings (Bug 4)', () => {
  test('sibling AFTER a provide() call sees the OUTER context value, not the leak', async () => {
    const Ctx = createContext('outer')

    // Component that pushes a NEW context value via `provide()`.
    const Inner: ComponentFn = () => {
      provide(Ctx, 'inner')
      return h('span', { 'data-testid': 'inner' }, () => useContext(Ctx))
    }

    // Sibling rendered AFTER Inner — should see 'outer', not 'inner'.
    const Sibling: ComponentFn = () => {
      return h('span', { 'data-testid': 'sibling' }, () => useContext(Ctx))
    }

    // Outer wrapper: <div><Inner /><Sibling /></div>. Pre-fix, Sibling
    // sees 'inner' because Inner's provide() was never popped.
    const App: ComponentFn = () => {
      return h(Fragment, null, h(Inner, null), h(Sibling, null))
    }

    const html = await renderToString(h(App, null))

    expect(html).toContain('data-testid="inner">inner<')
    expect(html).toContain('data-testid="sibling">outer<') // not "inner"
  })

  test('multiple sequential provide() calls each clean up their own frame', async () => {
    const Ctx = createContext('default')

    const First: ComponentFn = () => {
      provide(Ctx, 'first')
      return h('span', { 'data-testid': 'first' }, () => useContext(Ctx))
    }
    const Second: ComponentFn = () => {
      provide(Ctx, 'second')
      return h('span', { 'data-testid': 'second' }, () => useContext(Ctx))
    }
    const Third: ComponentFn = () => {
      return h('span', { 'data-testid': 'third' }, () => useContext(Ctx))
    }

    const html = await renderToString(
      h(Fragment, null, h(First, null), h(Second, null), h(Third, null)),
    )

    expect(html).toContain('data-testid="first">first<')
    expect(html).toContain('data-testid="second">second<')
    // Third sees 'default' — no leakage from First or Second.
    expect(html).toContain('data-testid="third">default<')
  })

  test('nested provide() — child sees parent provide, sibling outside sees outer', async () => {
    const Ctx = createContext('outer')

    const InnerChild: ComponentFn = () =>
      h('span', { 'data-testid': 'inner-child' }, () => useContext(Ctx))

    const Provider: ComponentFn = () => {
      provide(Ctx, 'provider-value')
      return h('div', null, h(InnerChild, null))
    }

    const Sibling: ComponentFn = () =>
      h('span', { 'data-testid': 'sibling' }, () => useContext(Ctx))

    const html = await renderToString(
      h(Fragment, null, h(Provider, null), h(Sibling, null)),
    )

    // Inner child sees the provider's value (correct).
    expect(html).toContain('data-testid="inner-child">provider-value<')
    // Sibling outside the provider sees outer (must NOT see leaked
    // provider-value).
    expect(html).toContain('data-testid="sibling">outer<')
  })

  // Bug 4 follow-up: the FIRST attempt at the fix (running runUnmountHooks
  // during SSR) overshot — it fired ALL user-registered onUnmount hooks,
  // not just `provide()`'s `popContext`. That broke @pyreon/head, where
  // `useHead({ title })` registers `onUnmount(() => removeFromHeadStore())`
  // to clean up on CSR unmount; running it during SSR cleared the head
  // store BEFORE `renderWithHead` extracted it → 38 head tests failed,
  // every SSR'd page lost its <title>/<meta>/<link> tags.
  //
  // Architectural rule: SSR has no real unmount phase (the response
  // ships, the process moves on). User-registered `onUnmount` hooks are
  // for the CSR lifecycle. The ONE SSR-visible side effect of `provide()`
  // is its context frame, and we clean that up structurally (snapshot +
  // trim the stack) without firing user hooks.
  test('user-registered onUnmount hooks DO NOT fire during SSR (head store contract)', async () => {
    // Simulate `useHead({ title })`-style registration: register an entry
    // in a per-render store, register `onUnmount` to clean it up. Real
    // `@pyreon/head` does this via a context'd HeadStore; we use a
    // module-local for the test.
    const store: { title?: string } = {}

    const TitleRegister: ComponentFn = () => {
      store.title = 'Hello SSR'
      onUnmount(() => {
        delete store.title
      })
      return null
    }

    const App: ComponentFn = () =>
      h('html', null, h('head', null, h(TitleRegister, null)), h('body', null))

    await renderToString(h(App, null))

    // After SSR completes, the head-style store entry MUST still be
    // present — `renderWithHead` and similar post-render extractors
    // need it. If `runUnmountHooks` were called here, `store.title`
    // would be undefined.
    expect(store.title).toBe('Hello SSR')
  })
})

describe('renderToStream — For key markers', () => {
  test('emits key markers for each item in stream', async () => {
    const items = [
      { id: 1, name: 'x' },
      { id: 2, name: 'y' },
    ]
    const vnode = h(For, {
      each: () => items,
      by: (r: { id: number }) => r.id,
      children: (item: { id: number; name: string }) => h('li', null, item.name),
    })
    const html = await collectStream(renderToStream(vnode))
    // Byte-identical to the string renderer.
    expect(html).toBe(await renderToString(vnode))
    expect(html).toContain('<!--/pyreon-for:1 2-->')
  })
})
