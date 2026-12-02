// @vitest-environment happy-dom
/**
 * #5013 review (round 4) — the streamed head equals the head of the document
 * AFTER all swaps: entries from a subtree that does not survive are retracted.
 *
 * - A Suspense FALLBACK's `useHead()` belongs to the fallback: when the
 *   boundary swaps its content in, the update emitted with that swap retracts
 *   the fallback's entries (string mode never renders the fallback, so it has
 *   none of them).
 * - In the FIRST chunk a fallback never overrides a key the shell provides;
 *   a key only the fallback provides is written (it is true of the document
 *   as sent) and retracted at the swap.
 * - A boundary that TIMES OUT or THROWS keeps its fallback: the entries its
 *   discarded content registered are retracted, the fallback's stay.
 * - A boundary nested in a fallback dies with that fallback.
 */
import type { ComponentFn } from '@pyreon/core'
import { h, Suspense } from '@pyreon/core'
import { createHeadContext, HeadProvider, useHead, type UseHeadInput } from '@pyreon/head'
import { type RouteRecord, RouterView } from '@pyreon/router'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createHandler } from '../handler'

const TEMPLATE
  = '<!DOCTYPE html><html><head><!--pyreon-head--></head>'
    + '<body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--></body></html>'

const App = () => h(RouterView, null)

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void
  const promise = new Promise<void>((r) => {
    resolve = r
  })

  return { promise, resolve }
}

async function chunks(mode: 'string' | 'stream', routes: RouteRecord[], suspenseTimeoutMs?: number): Promise<string[]> {
  const handler = createHandler({ App, routes, mode, template: TEMPLATE, clientEntry: false, ...(suspenseTimeoutMs ? { suspenseTimeoutMs } : {}) })
  const res = await handler(new Request('http://x/'))
  const reader = (res.body as ReadableStream<Uint8Array>).getReader()
  const decoder = new TextDecoder()
  const out: string[] = []
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return out
    out.push(decoder.decode(value))
  }
}

interface HeadState {
  title: string
  meta: Record<string, string>
}

/** The head a browser ends up with: the parsed head, then every head update applied in order. */
function finalHead(html: string): HeadState {
  const parsed = new DOMParser().parseFromString(html, 'text/html')
  document.head.innerHTML = parsed.head.innerHTML
  document.title = parsed.title
  for (const s of parsed.querySelectorAll('script[data-pyreon-head-stream]')) new Function(s.textContent as string)()

  return observe()
}

function observe(): HeadState {
  const meta: Record<string, string> = {}
  for (const m of document.head.querySelectorAll('meta[name]')) meta[m.getAttribute('name') as string] = m.getAttribute('content') as string

  return { title: document.title, meta }
}

const setter = (input: UseHeadInput, text: string): ComponentFn => () => {
  useHead(input)
  return h('p', null, text)
}

/** An async child that renders `inner` once `gate` settles. */
const after = (gate: Promise<void> | null, inner: ComponentFn): ComponentFn =>
  (async () => {
    await gate
    return h(inner, null)
  }) as unknown as ComponentFn

const Shell = setter({ title: 'Page', meta: [{ name: 'description', content: 'shell' }] }, 'shell')
const Fallback = setter({ title: 'Loading', meta: [{ name: 'fb', content: 'stale' }] }, 'loading')
const Content = setter({ meta: [{ name: 'content', content: 'yes' }] }, 'content')

let dispose: (() => void) | undefined

afterEach(() => {
  dispose?.()
  dispose = undefined
  document.head.innerHTML = ''
  document.title = ''
  document.body.innerHTML = ''
  delete (window as { __PHS?: unknown }).__PHS
})

describe('a Suspense fallback\'s head is retracted at the swap', () => {
  const page = (gate: Promise<void> | null) => () =>
    h('div', null, h(Shell, null), h(Suspense, { fallback: h(Fallback, null) }, h(after(gate, Content), null)))

  it('the final head equals string mode; the first chunk keeps the shell title and carries the fallback-only key', async () => {
    const string = finalHead((await chunks('string', [{ path: '/', component: page(null) }])).join(''))
    expect(string).toEqual({ title: 'Page', meta: { description: 'shell', content: 'yes' } })

    const gate = deferred()
    setTimeout(gate.resolve, 0)
    const parts = await chunks('stream', [{ path: '/', component: page(gate.promise) }])
    const head = (parts[0] as string).slice(0, (parts[0] as string).indexOf('</head>'))
    expect(head).toContain('<title>Page</title>')
    expect(head).not.toContain('Loading')
    expect(head).toContain('name="fb"')
    expect(finalHead(parts.join(''))).toEqual(string)

    // Hydration adopts the streamed head: no duplicates, same head as string mode.
    const container = document.createElement('div')
    document.body.appendChild(container)
    dispose = mount(h(HeadProvider, { context: createHeadContext(), children: h('div', null, h(Shell, null), h(Content, null)) }), container)
    expect(observe()).toEqual(string)
    expect(document.head.querySelectorAll('meta[name="description"]').length).toBe(1)
    expect(document.head.querySelectorAll('meta[name="content"]').length).toBe(1)
  })

  it('a fallback that is the only title provider: written in the first chunk, replaced at the swap', async () => {
    const Plain = () => h('p', null, 'shell')
    const TitledContent = setter({ title: 'Article' }, 'article')
    const pg = (gate: Promise<void> | null) => () =>
      h('div', null, h(Plain, null), h(Suspense, { fallback: h(Fallback, null) }, h(after(gate, TitledContent), null)))
    const string = finalHead((await chunks('string', [{ path: '/', component: pg(null) }])).join(''))
    expect(string).toEqual({ title: 'Article', meta: {} })
    const gate = deferred()
    setTimeout(gate.resolve, 0)
    const parts = await chunks('stream', [{ path: '/', component: pg(gate.promise) }])
    expect(parts[0]).toContain('<title>Loading</title>')
    expect(finalHead(parts.join(''))).toEqual(string)
  })

  it('a boundary nested inside a fallback dies with it', async () => {
    const NestedHead = setter({ title: 'Nested', meta: [{ name: 'nested', content: '1' }] }, 'nested')
    const pg = (outer: Promise<void> | null) => () =>
      h(
        'div',
        null,
        h(Shell, null),
        h(
          Suspense,
          { fallback: h(Suspense, { fallback: h('i', null, '…') }, h(after(null, NestedHead), null)) },
          h(after(outer, Content), null),
        ),
      )
    const string = finalHead((await chunks('string', [{ path: '/', component: pg(null) }])).join(''))
    const outer = deferred()
    setTimeout(outer.resolve, 5)
    const streamed = finalHead((await chunks('stream', [{ path: '/', component: pg(outer.promise) }])).join(''))
    expect(streamed).toEqual(string)
  })
})

describe('a boundary whose content is discarded keeps only its fallback\'s head', () => {
  it('timed out: the content\'s entries are retracted, the fallback stays', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const never = new Promise<void>(() => {})
    const Discarded = () => h('div', null, h(setter({ title: 'Late', meta: [{ name: 'late', content: '1' }] }, 'late'), null), h(after(never, () => null), null))
    const pg = () => h('div', null, h(Shell, null), h(Suspense, { fallback: h(Fallback, null) }, h(after(null, Discarded), null)))
    const parts = await chunks('stream', [{ path: '/', component: pg }], 20)
    warn.mockRestore()
    expect(parts.join('')).not.toContain('pyreon-t-')
    // The fallback is what the document shows: its fallback-only key stays, the shell keeps its title.
    expect(finalHead(parts.join(''))).toEqual({ title: 'Page', meta: { description: 'shell', fb: 'stale' } })
  })

  it('threw: the content\'s entries are retracted, the fallback stays', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const Boom = (() => {
      throw new Error('boom')
    }) as ComponentFn
    const Throws = () => h('div', null, h(setter({ title: 'Broken', meta: [{ name: 'broken', content: '1' }] }, 'b'), null), h(Boom, null))
    const pg = () => h('div', null, h(Shell, null), h(Suspense, { fallback: h(Fallback, null) }, h(after(null, Throws), null)))
    const parts = await chunks('stream', [{ path: '/', component: pg }])
    err.mockRestore()
    expect(parts.join('')).not.toContain('pyreon-t-')
    expect(finalHead(parts.join(''))).toEqual({ title: 'Page', meta: { description: 'shell', fb: 'stale' } })
  })
})
