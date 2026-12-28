/**
 * Streaming SSR style-flush integration test.
 *
 * Verifies that `renderToStream` calls `globalThis.__PYREON_STYLER_FLUSH__`
 * BOTH after the shell render AND inside every resolved Suspense
 * boundary — so styler-collected CSS rules arrive in the stream BEFORE
 * the content that uses them, eliminating FOUC on streaming SSR with
 * Suspense. What the page does with them is in
 * `ui/components/src/tests/streamed-page.browser.test.ts`.
 *
 * Bisect-verify: let `takeStreamStyles` in `stream-styles.ts` return `''` and
 * watch every spec here fail with "expected '<style>...' to be present".
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { ErrorBoundary, For, h, lazy, Suspense } from '@pyreon/core'
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { _ssr, _ssrDeferred, _ssrNode, renderToStream } from '../index'
import { _streamHeadStyles } from '../internal'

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

interface FlushHookGlobal {
  __PYREON_STYLER_FLUSH__?: () => readonly [variables: string, rules: string]
}

describe('renderToStream — styler flush hook integration', () => {
  let calls: number
  let pending: string[]

  beforeEach(() => {
    calls = 0
    pending = []
    // Simulate styler queueing rules via successive insert() calls. Each
    // entry in `pending` represents the styles collected since the
    // previous flush. The hook returns one entry per call and clears it.
    ;(globalThis as FlushHookGlobal).__PYREON_STYLER_FLUSH__ = () => {
      calls++
      return ['', pending.shift() ?? '']
    }
  })

  afterEach(() => {
    delete (globalThis as FlushHookGlobal).__PYREON_STYLER_FLUSH__
  })

  test('flushes ONCE after shell render (no Suspense boundaries)', async () => {
    pending.push('.pyr-1{color:red}')
    const html = await collectStream(renderToStream(h('div', null, 'shell')))

    // The flush hook was invoked exactly once (post-shell).
    expect(calls).toBe(1)
    // The rules ended up in the stream as a <style> tag.
    expect(html).toContain('<style data-pyreon-stream="shell">.pyr-1{color:red}</style>')
    // The actual shell content is also present.
    expect(html).toContain('<div>shell</div>')
  })

  test('shell-only flush is a no-op when nothing collected', async () => {
    // pending is empty → hook returns "" → no <style> tag emitted.
    const html = await collectStream(renderToStream(h('div', null, 'plain')))
    expect(calls).toBe(1)
    expect(html).not.toContain('<style')
  })

  test('Suspense boundary flushes inline before its <template>', async () => {
    // Shell render collects rule 1.
    pending.push('.pyr-shell{color:black}')

    async function Slow(): Promise<ReturnType<typeof h>> {
      await new Promise<void>((r) => setTimeout(r, 5))
      // Boundary resolution collects rule 2.
      pending.push('.pyr-boundary{color:red}')
      return h('p', { id: 'resolved' }, 'done')
    }

    const vnode = h(Suspense, {
      fallback: h('p', { id: 'fallback' }, 'loading'),
      children: h(Slow as unknown as ComponentFn, null),
    })

    const html = await collectStream(renderToStream(vnode))

    // The shell <style> tag.
    expect(html).toContain(
      '<style data-pyreon-stream="shell">.pyr-shell{color:black}</style>',
    )
    // The boundary <style> tag.
    expect(html).toContain(
      '<style data-pyreon-stream="0">.pyr-boundary{color:red}</style>',
    )

    // CRITICAL ORDERING — the boundary's <style> tag must appear BEFORE
    // its <template> in the stream, so the browser applies the styles
    // before `__NS` swaps the resolved content in.
    const styleIdx = html.indexOf('<style data-pyreon-stream="0">')
    const templateIdx = html.indexOf('<template id="pyreon-t-0">')
    expect(styleIdx).toBeGreaterThan(-1)
    expect(templateIdx).toBeGreaterThan(-1)
    expect(styleIdx).toBeLessThan(templateIdx)

    // Resolved content + swap are also present.
    expect(html).toContain('id="resolved"')
    expect(html).toContain('__NS("pyreon-s-0","pyreon-t-0")')
  })

  test('empty boundary flush emits no <style> tag (no-op contract)', async () => {
    // Shell render needs styles, boundary does not.
    pending.push('.pyr-shell-only{color:green}')

    async function Slow(): Promise<ReturnType<typeof h>> {
      await new Promise<void>((r) => setTimeout(r, 5))
      return h('p', null, 'done')
    }

    const vnode = h(Suspense, {
      fallback: h('p', null, 'loading'),
      children: h(Slow as unknown as ComponentFn, null),
    })

    const html = await collectStream(renderToStream(vnode))

    // Shell <style> appears.
    expect(html).toContain('data-pyreon-stream="shell"')
    // Boundary <style> does NOT (returned empty).
    expect(html).not.toContain('data-pyreon-stream="0"')
  })

  test('escapes </style sequences inside CSS to prevent early-close XSS', async () => {
    pending.push('.x{content:"</style><script>alert(1)</script>"}')

    const html = await collectStream(renderToStream(h('div', null, 'shell')))

    expect(html).toContain('.x{content:"\\3c /style>\\3c script>alert(1)\\3c /script>"}</style>')
    const styleOpens = (html.match(/<style data-pyreon-stream/g) ?? []).length
    const styleCloses = (html.match(/<\/style>/g) ?? []).length
    expect(styleOpens).toBe(1)
    expect(styleCloses).toBe(1)
  })

  test('no flush hook on globalThis — streaming still works (graceful no-op)', async () => {
    delete (globalThis as FlushHookGlobal).__PYREON_STYLER_FLUSH__

    async function Slow(): Promise<ReturnType<typeof h>> {
      await new Promise<void>((r) => setTimeout(r, 5))
      return h('p', { id: 'resolved' }, 'done')
    }

    const vnode = h(Suspense, {
      fallback: h('p', null, 'loading'),
      children: h(Slow as unknown as ComponentFn, null),
    })

    const html = await collectStream(renderToStream(vnode))

    // The hook was never registered — no <style> tags emitted.
    expect(html).not.toContain('<style data-pyreon-stream')
    // But the content still resolves and swaps.
    expect(html).toContain('id="resolved"')
    expect(html).toContain('__NS("pyreon-s-0","pyreon-t-0")')
  })

  test('multiple Suspense boundaries each get their own flush', async () => {
    pending.push('.pyr-shell{a:1}')

    async function SlowA(): Promise<ReturnType<typeof h>> {
      await new Promise<void>((r) => setTimeout(r, 3))
      pending.push('.pyr-b0{b:1}')
      return h('p', { id: 'a' }, 'a')
    }
    async function SlowB(): Promise<ReturnType<typeof h>> {
      await new Promise<void>((r) => setTimeout(r, 5))
      pending.push('.pyr-b1{c:1}')
      return h('p', { id: 'b' }, 'b')
    }

    const vnode = h(
      'div',
      null,
      h(Suspense, {
        fallback: h('p', null, 'fa'),
        children: h(SlowA as unknown as ComponentFn, null),
      }),
      h(Suspense, {
        fallback: h('p', null, 'fb'),
        children: h(SlowB as unknown as ComponentFn, null),
      }),
    )

    const html = await collectStream(renderToStream(vnode))

    expect(html).toContain('<style data-pyreon-stream="shell">.pyr-shell{a:1}</style>')
    // Each boundary tagged by its bid (assigned in order 0, 1).
    expect(html).toContain('<style data-pyreon-stream="0">.pyr-b0{b:1}</style>')
    expect(html).toContain('<style data-pyreon-stream="1">.pyr-b1{c:1}</style>')
  })

  // What a string page has in its `<head>`, a stream has there too: the caller
  // writes the head at the first flush, and takes what the render used so far.
  test('the head takes the styles of a shell that did not wait, and the body has none', async () => {
    pending.push('.pyr-1{color:red}')
    const html = await collectStream(
      renderToStream(h('div', null, 'shell'), { shellPrefix: () => `<head>${_streamHeadStyles(' nonce="n"')}</head>` }),
    )
    expect(html).toBe(
      '<head><style data-pyreon-stream="shell" nonce="n">.pyr-1{color:red}</style>'
        + '<style data-pyreon-styler nonce="n"></style></head><div>shell</div>',
    )
  })

  test('the head has nothing without a styler', () => {
    delete (globalThis as FlushHookGlobal).__PYREON_STYLER_FLUSH__
    expect(_streamHeadStyles('')).toBe('')
  })

  test('root variables have a tag of their own, in front of the rules', async () => {
    ;(globalThis as FlushHookGlobal).__PYREON_STYLER_FLUSH__ = () => [':root{--px-a:1}', '.pyr-1{color:red}']
    expect(_streamHeadStyles('')).toBe(
      '<style data-pyreon-vars data-pyreon-stream="shell">:root{--px-a:1}</style>'
        + '<style data-pyreon-stream="shell">.pyr-1{color:red}</style><style data-pyreon-styler></style>',
    )
  })

  test('styles that come without a boundary are followed by the call that moves them', async () => {
    pending.push('.pyr-shell{color:red}', '.pyr-b0{color:blue}')
    const html = await collectStream(renderToStream(h('div', null, 'shell')))
    // The script that defines the helper calls it.
    expect(html).toMatch(/^<div>shell<\/div><style data-pyreon-stream="shell">[^<]*<\/style><script>function __NS[^]*__NS\(\)<\/script>$/)

    pending = ['.pyr-shell{color:red}']
    const Slow = (async () => {
      await new Promise((r) => setTimeout(r, 1))
      return h('p', null, 'done')
    }) as unknown as ComponentFn
    const late = await collectStream(renderToStream(h(Suspense, { fallback: 'wait', children: h(Slow, null) })))
    // The helper is there already, for the boundary.
    expect(late).toContain('.pyr-shell{color:red}</style><script>__NS()</script>')
    expect(late.match(/function __NS/g)).toHaveLength(1)
  })

  test('the fallback of a late failure has its styles in front of it', async () => {
    const Fails = (async () => {
      await new Promise((r) => setTimeout(r, 1))
      pending.push('.pyr-fallback{color:red}')
      throw new Error('late')
    }) as unknown as ComponentFn
    const html = await collectStream(
      renderToStream(h('main', null, h(ErrorBoundary, { fallback: () => h('b', null, 'failed'), children: h(Fails, null) }))),
    )
    const styles = html.indexOf('.pyr-fallback{color:red}')
    expect(styles).toBeGreaterThan(-1)
    expect(styles).toBeLessThan(html.indexOf('<b>failed</b>'))
  })
})

/**
 * The styles are taken once per request, so they can only go to the main
 * output, which is in the document before anything that is still held back; and
 * the shell writes them whenever it waits, so nothing stands there without them.
 */
describe('renderToStream: what is on the page has its styles', () => {
  let used: Set<string>
  let sent: Set<string>

  const newRequest = () => {
    used = new Set()
    sent = new Set()
  }

  beforeEach(() => {
    newRequest()
    // As the styler does it: every rule once, with the first flush after its use.
    ;(globalThis as FlushHookGlobal).__PYREON_STYLER_FLUSH__ = () => {
      const now = [...used].filter((name) => !sent.has(name))
      for (const name of now) sent.add(name)

      return ['', now.map((name) => `.${name}{}`).join('')]
    }
  })

  afterEach(() => {
    delete (globalThis as FlushHookGlobal).__PYREON_STYLER_FLUSH__
  })

  /** A component with a rule of its own, called like its class. */
  const Styled = (props: { is: string; tag?: string; children?: VNodeChild }) => {
    used.add(props.is)

    return h(props.tag ?? 'p', { class: props.is }, props.children ?? null)
  }
  const box = (is: string, tag = 'p') => h(Styled, { is, tag })

  const gate = () => {
    let open!: () => void
    const opened = new Promise<void>((resolve) => (open = resolve))

    return { open, opened }
  }
  const macrotask = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
  /** The server waits for `ready`, then renders `content`. */
  const After = (async (props: { ready: () => Promise<unknown>; content: () => VNodeChild }) => {
    await props.ready()

    return props.content()
  }) as unknown as ComponentFn<{ ready: () => Promise<unknown>; content: () => VNodeChild }>
  const after = (ready: () => Promise<unknown>, content: () => VNodeChild) => h(After, { ready, content })

  const render = (root: VNodeChild) => renderToStream(h('main', null, root))

  /** The parts as they are sent. After every one, each class on the page has its rule. */
  async function parts(root: VNodeChild): Promise<string[]> {
    const out: string[] = []
    const reader = render(root).pipeThrough(new TextDecoderStream()).getReader()
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      out.push(part.value)
      const page = out.join('')
      const without = [...page.matchAll(/class="([^"]+)"/g)].map((m) => m[1]!).filter((name) => !page.includes(`.${name}{}`))
      expect(without, `without a rule after part ${out.length}`).toEqual([])
    }

    return out
  }

  test('in a shell that waits more than once', async () => {
    const out = await parts([box('one'), after(macrotask, () => box('two')), after(macrotask, () => box('three'))])
    expect(out).toHaveLength(3)
    expect(out[1]).toMatch(/<p class="two"><\/p><!--\$pae--><!--\$pas--><style data-pyreon-stream="shell">\.two\{\}<\/style><script>__NS\(\)<\/script>$/)
    // The next part has only what is new.
    expect(out[2]).not.toContain('.two{}')
  })

  test('in a boundary that lands while a row with a late failure is held back', async () => {
    const [row, late, failed, landed] = [gate(), gate(), gate(), gate()]
    const Fails = (async () => {
      row.open()
      await late.opened
      throw new Error('late')
    }) as unknown as ComponentFn
    const Fallback = () => {
      failed.open()

      return box('fallback', 'b')
    }
    const Row = () =>
      h('li', null, h(ErrorBoundary, { fallback: () => h(Fallback, null), children: h(Fails, null) }), after(() => landed.opened.then(macrotask), () => box('row')))
    // Its rule is used before the failure, and it lands behind it.
    const Content = () => {
      used.add('boundary')
      late.open()

      return h('i', { class: 'boundary' }, after(() => failed.opened.then(macrotask), () => (landed.open(), 'landed')))
    }
    const out = await parts([
      h(Suspense, { fallback: 'loading', children: after(() => row.opened, () => h(Content, null)) }),
      h(For<number>, { each: [1], by: (id: number) => id, children: () => h(Row, null) }),
    ])
    const page = out.join('')
    // The shape: the boundary was there before the row, and the row brought the swap.
    expect(page.indexOf('<i class="boundary">')).toBeLessThan(page.indexOf('<li>'))
    expect(page.indexOf('<b class="fallback">')).toBeGreaterThan(page.indexOf('<li>'))
    expect(page.slice(page.indexOf('<li>'), page.indexOf('</li>'))).not.toContain('.boundary{}')
  })

  test('in a full batch that went out right before the wait', async () => {
    const Part = lazy(async () => {
      await macrotask()

      return { default: () => 'end' }
    })
    const page = await collectStream(render([after(macrotask, () => null), box('batch'), 'x'.repeat(5000), h(Part, null)]))
    expect(page.indexOf('.batch{}')).toBeGreaterThan(-1)
    expect(page.indexOf('.batch{}')).toBeLessThan(page.indexOf('end'))
  })

  test('in what goes out when a boundary waits, and a boundary that waits again writes none of its own ahead', async () => {
    const Late = after(macrotask, () => [box('one'), after(macrotask, () => box('two'))])
    const out = await parts([after(macrotask, () => null), box('shell'), h(Suspense, { fallback: 'loading', children: Late }), box('behind')])
    // The shell went on while the boundary waited.
    expect(out).toHaveLength(4)
    expect(out[3]).toMatch(/^<style data-pyreon-stream="0">\.one\{\}\.two\{\}<\/style><template/)
  })

  test('the helper is there before the first call, also when a row that is held back has one', async () => {
    const row = gate()
    const Row = () =>
      h('li', null, h(Suspense, { fallback: 'loading', children: after(() => row.opened, () => box('boundary')) }), after(async () => row.open(), () => box('row')))
    const page = await collectStream(
      render([after(macrotask, () => null), box('shell'), h(For<number>, { each: [1], by: (id: number) => id, children: () => h(Row, null) })]),
    )
    const helper = page.indexOf('<script>function __NS')
    expect(helper).toBeGreaterThan(-1)
    expect(helper).toBeLessThan(page.indexOf('<script>__NS('))
    expect(helper).toBeLessThan(page.indexOf('<li>'))
    expect(page).toContain('.shell{}')
    expect(page.split('function __NS')).toHaveLength(2)
  })

  /** Cached data comes after a few microtasks, so a boundary goes on between any two parts of the shell. */
  const HOPS = Array.from({ length: 14 }, (_, i) => i + 1)
  const cached = async (hops: number) => {
    for (let i = 0; i < hops; i++) await Promise.resolve()
  }

  test.each(['script', 'style'])('a <%s> of the app stays as it is while a boundary goes on with cached data', async (tag) => {
    // The text names tags, which end nothing in there.
    const text = tag === 'script' ? '{"@type":"Product","html":"</select></svg>"}' : '.app{content:"\\3c /select>"}'
    const app = () => h(tag, { id: 'app' }, text)
    for (const hops of HOPS) {
      newRequest()
      const Data = after(() => cached(hops), () => [box('late'), after(() => cached(2), () => box('inner')), after(macrotask, () => 'end')])
      const page = await collectStream(render([after(macrotask, () => box('nav')), h(Suspense, { fallback: 'loading', children: Data }), app(), h('p', null, 'text'), app()]))
      expect(page.split(`<${tag} id="app">${text}</${tag}>`), `after ${hops} microtasks`).toHaveLength(3)
      expect(['nav', 'late', 'inner'].filter((name) => !page.includes(`.${name}{}`)), `after ${hops} microtasks`).toEqual([])
    }
  })

  test('a tag that a script of the app names does not hold the styles back', async () => {
    const page = await collectStream(
      render([after(macrotask, () => null), h('script', null, 'const html = "<title></svg><svg>"'), box('one'), after(macrotask, () => 'end')]),
    )
    expect(page.indexOf('.one{}')).toBeGreaterThan(-1)
    expect(page.indexOf('.one{}')).toBeLessThan(page.indexOf('end'))
  })

  test('in what goes out when a boundary fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const Fails = (hops: number) =>
      h((async () => {
        await cached(hops)
        throw new Error('failed')
      }) as unknown as ComponentFn, null)
    for (const hops of HOPS) {
      newRequest()
      await parts([after(macrotask, () => null), h(Suspense, { fallback: 'loading', children: Fails(hops) }), box('one'), box('two'), box('three'), after(macrotask, () => 'end')])
    }

    expect(error).toHaveBeenCalledTimes(HOPS.length)
    error.mockRestore()
  })

  describe('and none of them is written inside', () => {
    /** A page that waits twice inside `element`: what is on it before that, inside, and up to its end. */
    const around = async (tag: string, element: (...children: VNodeChild[]) => VNodeChild) => {
      const inside = element(after(macrotask, () => null), after(macrotask, () => 'text'))
      const page = await collectStream(render([after(macrotask, () => null), box('before', `${tag}-page`), inside, box('behind'), after(macrotask, () => 'end')]))
      const [start, end] = [page.indexOf(`<${tag}>`), page.indexOf(`</${tag}>`)]
      expect(page.slice(start, end)).toContain('text')
      expect(page.slice(start, end)).not.toMatch(/<style|<script/)

      return [page.slice(0, start), page.slice(end, page.indexOf('end'))]
    }
    const shellStyle = (rules: string) => `<style data-pyreon-stream="shell">${rules}</style>`

    const ways: [string, (tag: string) => (...children: VNodeChild[]) => VNodeChild][] = [
      ['', (tag) => (...children) => h(tag, null, ...children)],
      [
        ' of a compiled template',
        (tag) => (...children) => _ssrDeferred(() => _ssr([`<${tag}>`, `</${tag}>`], _ssrNode(children)) as never) as unknown as VNodeChild,
      ],
    ]
    const tags = ['select', 'svg', 'colgroup', 'template', 'math', 'SELECT', 'TextArea', 'noscript', 'title', 'textarea', 'iframe', 'xmp', 'noembed', 'noframes']

    // Such an element goes out as one string when it is complete, so the wait is one in front of it.
    test.each(ways.flatMap(([name, way]) => tags.map((tag) => [tag, name, way(tag)] as const)))('a <%s>%s: they stand in front of it', async (tag, _name, element) => {
      const [before, behind] = await around(tag, element)
      expect(before).toContain(shellStyle('.before{}'))
      expect(behind).toContain(shellStyle('.behind{}'))
    })
  })

  test('what the template has in its head does not count as a place', async () => {
    const root = h('main', null, after(macrotask, () => box('one')), after(macrotask, () => 'end'))
    const page = await collectStream(renderToStream(root, { shellPrefix: () => '<head><!-- a <select> of the app --></head>' }))
    expect(page.indexOf('.one{}')).toBeGreaterThan(-1)
    expect(page.indexOf('.one{}')).toBeLessThan(page.indexOf('end'))
  })

  test('a full batch leaves them to the next wait', async () => {
    const List = () => h(For<number>, { each: Array.from({ length: 3000 }, (_, i) => i), by: (key: number) => key, children: () => h('hr', null) })
    const page = await collectStream(
      render([after(macrotask, () => null), h(ErrorBoundary, { fallback: () => null, children: [box('list'), h(List, null)] }), after(macrotask, () => 'end')]),
    )
    expect(page.length).toBeGreaterThan(10_000)
    expect(page.indexOf('.list{}')).toBeGreaterThan(page.lastIndexOf('<hr'))
  })
})
