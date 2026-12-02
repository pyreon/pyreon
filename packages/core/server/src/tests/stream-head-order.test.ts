// @vitest-environment happy-dom
/**
 * #5013 review (round 3) — in stream mode, which `useHead()` wins a shared key
 * (title, `description`, `htmlAttrs.class`) follows RENDER POSITION (tree
 * order), as in string mode and on the client, never the time a boundary
 * happened to resolve.
 *
 * The first design resolved in ARRIVAL order: sibling boundaries A (first in
 * the tree) and B, with B resolving first, streamed title A while string mode
 * served B and the client flipped to B after hydration; on an islands-only page
 * the wrong title stayed, and two requests for one page could differ by
 * timing. No sleeps: each ordering is forced by making one boundary wait until
 * the other has registered its head.
 */
import type { ComponentFn } from '@pyreon/core'
import { h, Suspense } from '@pyreon/core'
import { createHeadContext, HeadProvider, useHead } from '@pyreon/head'
import { type RouteRecord, RouterView } from '@pyreon/router'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it } from 'vitest'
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

async function render(mode: 'string' | 'stream', routes: RouteRecord[]): Promise<string> {
  const handler = createHandler({ App, routes, mode, template: TEMPLATE, clientEntry: false })

  return (await handler(new Request('http://x/'))).text()
}

/** The document a browser ends up with: the parsed head, then every head update applied in order. */
function finalState(html: string): { title: string; description: string | null; htmlClass: string | null } {
  const parsed = new DOMParser().parseFromString(html, 'text/html')
  document.head.innerHTML = parsed.head.innerHTML
  document.title = parsed.title
  for (const a of [...document.documentElement.attributes]) document.documentElement.removeAttribute(a.name)
  for (const a of [...parsed.documentElement.attributes]) document.documentElement.setAttribute(a.name, a.value)
  for (const s of parsed.querySelectorAll('script[data-pyreon-head-stream]')) new Function(s.textContent as string)()

  return {
    title: document.title,
    description: document.head.querySelector('meta[name="description"]')?.getAttribute('content') ?? null,
    htmlClass: document.documentElement.getAttribute('class'),
  }
}

/** A component registering `name` as title, description and html class, then calling `done`. */
function setter(name: string, done?: () => void): ComponentFn {
  return () => {
    useHead({ title: name, meta: [{ name: 'description', content: name }], htmlAttrs: { class: name } })
    done?.()
    return h('p', null, name)
  }
}

/** An async boundary child that renders `inner` once `gate` settles. */
function after(gate: Promise<void> | null, inner: ComponentFn): ComponentFn {
  return (async () => {
    await gate
    return h(inner, null)
  }) as unknown as ComponentFn
}

const boundary = (child: ComponentFn) => h(Suspense, { fallback: h('i', null, '…') }, h(child, null))

let dispose: (() => void) | undefined

afterEach(() => {
  dispose?.()
  dispose = undefined
  document.head.innerHTML = ''
  document.title = ''
  for (const a of [...document.documentElement.attributes]) document.documentElement.removeAttribute(a.name)
  document.body.innerHTML = ''
  delete (window as { __PHS?: unknown }).__PHS
})

describe('stream mode: shared head keys resolve in tree order', () => {
  // A is first in the tree, B second: tree order makes B win.
  for (const first of ['A', 'B'] as const) {
    it(`sibling boundaries A, B with ${first} resolving first: the string-mode result, also after hydration`, async () => {
      const string = finalState(
        await render('string', [{ path: '/', component: () => h('div', null, boundary(after(null, setter('A'))), boundary(after(null, setter('B')))) }]),
      )
      expect(string).toEqual({ title: 'B', description: 'B', htmlClass: 'B' })

      const registered = { A: deferred(), B: deferred() }
      const other = first === 'A' ? 'B' : 'A'
      const gates = { [first]: null, [other]: registered[first].promise } as Record<'A' | 'B', Promise<void> | null>
      const Page = () =>
        h(
          'div',
          null,
          boundary(after(gates.A, setter('A', registered.A.resolve))),
          boundary(after(gates.B, setter('B', registered.B.resolve))),
        )
      const streamed = finalState(await render('stream', [{ path: '/', component: Page }]))
      expect(streamed).toEqual(string)

      // Hydration: the client registers in tree order too, so nothing flips.
      const container = document.createElement('div')
      document.body.appendChild(container)
      dispose = mount(
        h(HeadProvider, { context: createHeadContext(), children: h('div', null, h(setter('A'), null), h(setter('B'), null)) }),
        container,
      )
      expect(document.title).toBe(string.title)
      expect(document.head.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(string.description)
    })
  }

  it('nested boundaries: an outer boundary and its inner one precede a later sibling that resolved first', async () => {
    const page = (gates: { outer: Promise<void> | null }, cDone?: () => void) => () =>
      h(
        'div',
        null,
        h(setter('S'), null),
        boundary(
          after(gates.outer, () => h('section', null, h(setter('O'), null), boundary(after(null, setter('I'))))),
        ),
        boundary(after(null, setter('C', cDone))),
      )
    const string = finalState(await render('string', [{ path: '/', component: page({ outer: null }) }]))
    expect(string.title).toBe('C')
    const c = deferred()
    const streamed = finalState(await render('stream', [{ path: '/', component: page({ outer: c.promise }, c.resolve) }]))
    expect(streamed).toEqual(string)
  })

  it('a shell component that registers after a boundary resolved still comes after it in tree order', async () => {
    const bDone = deferred()
    const Late = (async () => {
      await bDone.promise
      return h(setter('L'), null)
    }) as unknown as ComponentFn
    const page = (gate: Promise<void> | null, done?: () => void) => () =>
      h('div', null, boundary(after(null, setter('B', done))), h(gate === null ? setter('L') : Late, null))
    const string = finalState(await render('string', [{ path: '/', component: page(null) }]))
    expect(string.title).toBe('L')
    const streamed = finalState(await render('stream', [{ path: '/', component: page(bDone.promise, bDone.resolve) }]))
    expect(streamed).toEqual(string)
  })

  it('two requests for one page give the same head whatever the resolve order', async () => {
    const results: string[] = []
    for (const first of ['A', 'B'] as const) {
      const registered = { A: deferred(), B: deferred() }
      const other = first === 'A' ? 'B' : 'A'
      const gates = { [first]: null, [other]: registered[first].promise } as Record<'A' | 'B', Promise<void> | null>
      const Page = () =>
        h('div', null, boundary(after(gates.A, setter('A', registered.A.resolve))), boundary(after(gates.B, setter('B', registered.B.resolve))))
      results.push(JSON.stringify(finalState(await render('stream', [{ path: '/', component: Page }]))))
      delete (window as { __PHS?: unknown }).__PHS
    }
    expect(results[0]).toBe(results[1])
  })
})
