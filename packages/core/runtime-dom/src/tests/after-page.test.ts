/** `_afterPage`: what runs once the page is right, at the start and after an update. */
import { h, onMount, type VNodeChild } from '@pyreon/core'
import { effect, setErrorHandler, signal } from '@pyreon/reactivity'
import { _errorHandler } from '@pyreon/reactivity/internal'
import { _afterPage } from '../internal'
import { mount } from '../index'
import { runMount } from '../on-mount'

let page: HTMLElement
let log: string[]

beforeEach(() => {
  page = document.body.appendChild(document.createElement('main'))
  log = []
})

afterEach(() => page.remove())

const Kid = (props: { name: string; children?: VNodeChild }): VNodeChild => {
  _afterPage(() => log.push(`${props.name}: ${page.textContent}`))

  return h('p', null, props.name, props.children)
}

describe('_afterPage', () => {
  it('runs in the order it was asked, when the tree is in the page, before mount() returns', () => {
    const Page = () => {
      onMount(() => void log.push(`mounted: ${page.textContent}`))

      return h('div', null, h(Kid, { name: 'a' }, h(Kid, { name: 'b' })), h(Kid, { name: 'c' }))
    }
    mount(h(Page, null), page)
    expect(log).toEqual(['a: abc', 'b: abc', 'c: abc', 'mounted: abc'])
  })

  it('runs after everything that an update writes, before the write returns', () => {
    const n = signal(1)
    effect(() => {
      const value = n()
      _afterPage(() => log.push(`${value}: ${page.textContent}`))
    })
    mount(h('div', null, () => n(), h('b', null, () => n() * 10)), page)
    log = []
    n.set(2)
    expect(log).toEqual(['2: 220'])
  })

  it('runs at once when nothing is going on', () => {
    _afterPage(() => log.push('now'))
    expect(log).toEqual(['now'])
  })

  it('makes one update of what the runs of a round write', () => {
    const a = signal(0)
    const b = signal(0)
    effect(() => void log.push(`${a()} ${b()}`))
    const Page = () => {
      _afterPage(() => a.set(1))
      _afterPage(() => b.set(1))

      return null
    }
    mount(h(Page, null), page)
    expect(log).toEqual(['0 0', '1 1'])
  })

  it('waits for content that a run shows', () => {
    const shown = signal(false)
    mount(h('div', null, () => (shown() ? h(Kid, { name: 'a' }) : null), h(Kid, { name: 'b' })), page)
    log = []
    _afterPage(() => {
      shown.set(true)
      log.push('after the write')
    })
    expect(log).toEqual(['after the write', 'a: ab'])
  })

  it('forgets what a mount asked for that failed', () => {
    const build = () => {
      _afterPage(() => log.push('a'))
      throw new Error('no page')
    }
    expect(() => runMount(null, build)).toThrow('no page')
    mount(h(Kid, { name: 'b' }), page)
    expect(log).toEqual(['b: b'])
  })

  it('goes on after a run that threw', () => {
    expect(() =>
      _afterPage(() => {
        throw new Error('a mistake')
      }),
    ).toThrow('a mistake')
    _afterPage(() => log.push('next'))
    expect(log).toEqual(['next'])
  })

  it('stops runs that start each other for ever, with an error', () => {
    const errors: string[] = []
    const before = _errorHandler
    setErrorHandler((error) => void errors.push(String(error)))
    const again = (): void => _afterPage(again)
    again()
    setErrorHandler(before)
    expect(errors.join()).toContain('[Pyreon] Effects keep starting each other')
  })
})
