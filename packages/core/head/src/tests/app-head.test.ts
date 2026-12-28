/** The head of an app with a router: a call needs no `<HeadProvider>` above it (#5469). With a real router: `start-client-head.test.ts` in @pyreon/server. */
import type { ComponentFn } from '@pyreon/core'
import { createContext, h, provide } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { _address } from '@pyreon/reactivity/internal'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { HeadProvider, type UseHeadInput, useHead } from '../index'

const Sets: ComponentFn<{ head: () => UseHeadInput }> = (props) => {
  useHead(props.head)

  return null
}

const Below = createContext(0)

/** A provider of something else, so the call is not at the top of the app. */
const Page: ComponentFn<{ head: () => UseHeadInput }> = (props) => {
  provide(Below, 1)

  return h(Sets, { head: props.head })
}

const metas = () => [...document.head.querySelectorAll<HTMLMetaElement>('meta[data-pyreon-head]')].map((m) => m.name)
const attrs = () => ['lang', 'dir', 'class'].map((name) => document.documentElement.getAttribute(name))

const stops: (() => void)[] = []

const show = (node: Parameters<typeof mount>[0]) => {
  const stop = mount(node, document.createElement('div'))
  stops.push(stop)

  return stop
}

describe('useHead without a HeadProvider', () => {
  const before = _address.peek()

  beforeEach(() => {
    document.title = 'before'
    // As `@pyreon/router` answers when an app has a router.
    _address.set(() => ({}) as never)
  })

  afterEach(() => {
    for (const stop of stops.splice(0)) stop()
    _address.set(before)
  })

  it('works in an app with a router, follows its signals and goes with the app', async () => {
    const title = signal('one')
    const site = signal('A')
    const stop = show(
      h(Page, { head: () => ({ title: title(), titleTemplate: (t: string) => `${t} | ${site()}`, meta: [{ name: 'author', content: 'x' }] }) }),
    )
    await Promise.resolve()
    expect([document.title, metas()]).toEqual(['one | A', ['author']])
    title.set('two')
    expect(document.title).toBe('two | A')
    site.set('B')
    expect(document.title).toBe('two | B')
    stop()
    expect(metas()).toEqual([])
  })

  it('writes nothing when the app is stopped at once', async () => {
    show(h(Page, { head: () => ({ title: 'one' }) }))()
    await Promise.resolve()
    expect(document.title).toBe('before')
  })

  it.each([
    ['no router package is loaded', null],
    ['no router is active', () => null],
  ])('does nothing when %s', async (_name, lookup) => {
    _address.set(lookup)
    show(h(Page, { head: () => ({ title: 'one' }) }))
    await Promise.resolve()
    expect(document.title).toBe('before')
  })

  it('a `class` without a token writes no attribute, and one with a token follows', async () => {
    const theme = signal('')
    show(h(Page, { head: () => ({ htmlAttrs: { class: theme() } }) }))
    await Promise.resolve()
    expect(attrs()).toEqual([null, null, null])
    theme.set('dark')
    expect(attrs()).toEqual([null, null, 'dark'])
  })

  it('beside a HeadProvider each head keeps its own tags and attributes', async () => {
    const inside = signal(true)
    const outside = signal(true)
    const stop = show([
      h(HeadProvider, null, h(Sets, { head: () => (inside() ? { meta: [{ name: 'in', content: 'x' }], htmlAttrs: { lang: 'cs', dir: 'ltr' } } : {}) })),
      h(Sets, { head: () => (outside() ? { meta: [{ name: 'out', content: 'x' }], htmlAttrs: { class: 'dark' } } : {}) }),
    ])
    await Promise.resolve()
    expect([metas(), attrs()]).toEqual([['in', 'out'], ['cs', 'ltr', 'dark']])
    inside.set(false)
    expect([metas(), attrs()]).toEqual([['out'], [null, null, 'dark']])
    inside.set(true)
    outside.set(false)
    expect([metas(), attrs()]).toEqual([['in'], ['cs', 'ltr', null]])
    stop()
    expect([metas(), attrs()]).toEqual([[], [null, null, null]])
  })
})
