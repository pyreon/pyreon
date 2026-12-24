/**
 * A setup writes a signal, another part of the page updates, and then the setup throws. The update is no part of the
 * build that failed: what it put on the page stays alive.
 */
import { ErrorBoundary, For, h, type VNode } from '@pyreon/core'
import { _bind, batch, type Signal, signal } from '@pyreon/reactivity'
import { _hasSubscribers } from '@pyreon/reactivity/internal'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { _bindText, _mountSlot, _tpl, mount } from '../index'

const ends: (() => void)[] = []

function host(): HTMLElement {
  const el = document.createElement('div')
  document.body.append(el)
  ends.push(() => el.remove())

  return el
}

/** Mounts a component elsewhere whose setup runs `write` and throws. */
function failAfter(write: () => void): void {
  const Broken = () => {
    write()
    throw new Error('broken')
  }
  ends.push(mount(h(ErrorBoundary, { fallback: () => 'failed' }, h(Broken, null)), host()))
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  for (const end of ends.splice(0).reverse()) end()
  vi.restoreAllMocks()
})

const contents: Record<string, (text: Signal<string>) => VNode> = {
  'text in an element': (text) => h('u', null, () => text()),
  'an attribute': (text) => h('u', { title: () => text() }, () => text()),
  'a condition inside': (text) => h('div', null, () => h('u', null, text())),
  'a component': (text) => h(() => h('u', null, () => text()), null),
  'a compiled signal text': (text) =>
    _tpl('<u> </u>', (root) => _bindText(text, root.firstChild as Text)) as unknown as VNode,
  'a compiled expression': (text) =>
    _tpl('<u> </u>', (root) => {
      const node = root.firstChild as Text

      return _bind(() => {
        node.data = text()
      })
    }) as unknown as VNode,
}

describe('an update caused by a setup that throws afterwards', () => {
  for (const [name, content] of Object.entries(contents)) {
    for (const [before, value] of [['nothing', null], ['another element', h('b', null, 'x')]] as const) {
      it(`${name}, where ${before} was before, still follows its signal`, () => {
        const open = signal(false)
        const text = signal('one')
        const el = host()
        ends.push(mount(h('aside', null, () => (open() ? content(text) : value)), el))
        failAfter(() => open.set(true))
        expect(el.textContent).toBe('one')
        text.set('two')
        expect(el.textContent).toBe('two')
      })
    }
  }

  it('a list row that was added still follows its signal', () => {
    const rows = signal(['a'])
    const text = signal('one')
    const el = host()
    ends.push(mount(h('ul', null, h(For<string>, { each: rows, by: (r) => r, children: () => h('li', null, () => text()) })), el))
    failAfter(() => rows.set(['a', 'b']))
    text.set('two')
    expect(el.textContent).toBe('twotwo')
  })

  it('the same when the setup writes inside a batch', () => {
    const open = signal(false)
    const text = signal('one')
    const el = host()
    ends.push(mount(h('aside', null, () => (open() ? h('u', null, () => text()) : null)), el))
    failAfter(() => batch(() => open.set(true)))
    text.set('two')
    expect(el.textContent).toBe('two')
  })

  it('and when a child of the component throws, after its setup', () => {
    const open = signal(false)
    const text = signal('one')
    const el = host()
    ends.push(mount(h('aside', null, () => (open() ? h('u', null, () => text()) : null)), el))
    const Child = () => {
      throw new Error('child')
    }
    const Parent = () => {
      open.set(true)

      return h('b', null, h(Child, null))
    }
    ends.push(mount(h(ErrorBoundary, { fallback: () => 'failed' }, h(Parent, null)), host()))
    text.set('two')
    expect(el.textContent).toBe('two')
  })
})

describe('what the setup that throws built itself ends', () => {
  it('a binding made before the write, and one made after it', () => {
    const open = signal(false)
    const a = signal('a')
    const b = signal('b')
    ends.push(mount(h('aside', null, () => (open() ? 'open' : null)), host()))
    failAfter(() => {
      _tpl('<u> </u>', (root) => _bind(() => ((root.firstChild as Text).data = a())))
      open.set(true)
      _tpl('<u> </u>', (root) => _bind(() => ((root.firstChild as Text).data = b())))
    })
    expect([_hasSubscribers(a), _hasSubscribers(b)]).toEqual([false, false])
  })

  it('a binding made before a write that puts a compiled element on the page', () => {
    const open = signal(false)
    const a = signal('a')
    ends.push(mount(h('aside', null, () => (open() ? (_tpl('<u>open</u>', () => null) as unknown as VNode) : null)), host()))
    failAfter(() => {
      _tpl('<u> </u>', (root) => _bind(() => ((root.firstChild as Text).data = a())))
      open.set(true)
    })
    expect(_hasSubscribers(a)).toBe(false)
  })

  it('content of its own that the write updated', () => {
    const open = signal(false)
    const text = signal('one')
    failAfter(() => {
      _tpl('<div><!></div>', (root) =>
        _mountSlot(() => (open() ? h('u', { title: () => text() }) : h('b', null, 'x')), root, root.firstChild as Comment),
      )
      open.set(true)
    })
    expect(_hasSubscribers(open)).toBe(false)
    expect(_hasSubscribers(text)).toBe(false)
  })
})
