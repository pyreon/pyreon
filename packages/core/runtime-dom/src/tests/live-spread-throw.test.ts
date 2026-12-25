/**
 * A build that throws AFTER a component with a live spread was finished: what the
 * finished part had started ends with it. The spread records its ends in the owner
 * frame, and the component around it hands over one end for everything in it.
 */
import { ErrorBoundary, h, type VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { _liveSpread, hydrateRoot, mount } from '../index'

let container: HTMLElement

beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  container.remove()
  vi.restoreAllMocks()
})

/** A paragraph whose spread changes with `call`, and whose `title` has a source of its own. */
function setUp() {
  const [call, own] = [signal('a'), signal('x')]
  const runs = { call: 0, own: 0 }
  const spread = () => {
    runs.call++

    return {
      id: call(),
      title: () => {
        runs.own++

        return own()
      },
    }
  }
  const Live = () => _liveSpread(h('p', { _spread0: spread }))
  const boom = (): never => {
    throw new Error('boom')
  }

  return { call, own, runs, Live, boom }
}

/** How often a write to each source runs the spread again. */
function runsAfterWrites({ call, own, runs }: ReturnType<typeof setUp>) {
  const before = { ...runs }
  own.set('y')
  call.set('b')

  return { call: runs.call - before.call, own: runs.own - before.own }
}

describe('a live spread in a build that throws later', () => {
  it('follows its sources when nothing throws', () => {
    const t = setUp()
    const end = mount(h('div', null, h(t.Live, null)), container)
    const runs = runsAfterWrites(t)
    expect(runs.call).toBeGreaterThan(0)
    expect(runs.own).toBeGreaterThan(0)
    expect(container.innerHTML).toBe('<div><p id="b" title="y"></p></div>')
    end()
    expect(runsAfterWrites(t)).toEqual({ call: 0, own: 0 })
  })

  it('ends when a later sibling throws, and only the fallback stays', () => {
    const t = setUp()
    const App = () => h('div', null, h(t.Live, null), () => t.boom())
    const page = h(ErrorBoundary, { fallback: () => 'failed' }, h(App, null))
    const end = mount(page, container)
    expect(container.textContent).toBe('failed')
    expect(t.runs.own, 'the live part was built').toBeGreaterThan(0)
    expect(runsAfterWrites(t)).toEqual({ call: 0, own: 0 })
    end()
  })
})

/** An element whose spread reads a signal, and whose children in the spread read another one. */
function withChildren() {
  const [lang, kid] = [signal('a'), signal('k')]
  const runs = { lang: 0, kid: 0 }
  const spread = () => {
    runs.lang++

    return {
      lang: lang(),
      get children() {
        runs.kid++

        return kid()
      },
    }
  }

  return { lang, kid, runs, live: (own: object = {}) => _liveSpread(h('b', { _spread0: spread, ...own })) }
}

const fail = (): never => {
  throw new Error('boom')
}

const THROWS: [what: string, html: string, page: (t: ReturnType<typeof withChildren>) => VNodeChild][] = [
  ['the ref of the element', '<b lang="a">k</b>', (t) => t.live({ ref: fail })],
  ['the ref of the next element', '<div><b lang="a">k</b><i></i></div>', (t) => h('div', null, t.live(), h('i', { ref: fail }))],
  ['the text after it', '<div><b lang="a">k</b></div>', (t) => h('div', null, t.live(), () => fail())],
]

describe.each(['mount', 'hydrate'])('the children of a live spread end with it: %s', (how) => {
  it.each(THROWS)('%s throws', (_what, html, page) => {
    const t = withChildren()
    const tree = h(ErrorBoundary, { fallback: () => 'failed' }, h(() => page(t), null))
    if (how === 'hydrate') container.innerHTML = html
    const end = how === 'mount' ? mount(tree, container) : hydrateRoot(container, tree)
    expect(t.runs.kid, 'the children were read').toBeGreaterThan(0)
    const before = { ...t.runs }
    t.lang.set('b')
    t.kid.set('kk')
    expect(t.runs).toEqual(before)
    end()
  })
})
