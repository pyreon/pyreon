/**
 * Content that leaves rests, in every component that animates a leave: nothing in it runs until the leave is cancelled
 * or over. Content that stays on the page hidden never misses a change.
 */
import { type ComponentFn, ErrorBoundary, h, onUnmount, type VNode, type VNodeChild } from '@pyreon/core'
import { batch, computed, effect, setErrorHandler, signal } from '@pyreon/reactivity'
import { _b } from '@pyreon/reactivity/internal'
import { useEffect, useState } from '@pyreon/react-compat'
import { jsx as reactJsx } from '@pyreon/react-compat/jsx-runtime'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Collapse from '../Collapse'
import kinetic from '../kinetic'
import { fade } from '../presets'
import Transition from '../Transition'
import TransitionGroup from '../TransitionGroup'

interface User {
  name: string
}

type Animated = ComponentFn<{ show: () => boolean; unmount?: boolean }>

const user = signal<User | null>(null)
const other = signal(1)
const told = vi.fn()
const originalMatchMedia = window.matchMedia
let log: string[]
let host: HTMLElement
let stop = (): void => {}

beforeEach(() => {
  vi.useFakeTimers()
  log = []
  told.mockReset()
  setErrorHandler(told)
  user.set({ name: 'Ann' })
  other.set(1)
  host = document.body.appendChild(document.createElement('div'))
})

afterEach(() => {
  stop()
  stop = () => {}
  setErrorHandler(undefined as never)
  window.matchMedia = originalMatchMedia
  vi.useRealTimers()
  host.remove()
  const left = _b.l
  _b.l = null
  if (left !== null) throw new Error('something still rests')
})

const lessMotion = (): void => {
  window.matchMedia = ((media: string) => ({ matches: true, media, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
}

const Name = (): VNodeChild => {
  const name = computed(() => user()!.name)
  const same = computed(() => user()!.name, { equals: (a, b) => a === b })
  effect(() => {
    log.push(`effect ${user()!.name}`)

    return () => log.push('cleanup')
  })
  onUnmount(() => void log.push('unmount'))

  return h('p', { title: () => same(), class: () => user()!.name }, () => user()!.name, ' ', () => name())
}

const start = (page: VNodeChild): void => {
  stop = mount(h(ErrorBoundary, { fallback: () => h('b', null, 'failed') }, page), host)
}

const shown = (): string | undefined => host.querySelector('p')?.outerHTML
const says = (name: string): string => `<p title="${name}" class="${name}">${name} ${name}</p>`
/** Longer than the limit of every animation. */
const endLeave = (): void => void vi.advanceTimersByTime(6000)

const kinds = [
  ['<Transition>', Transition],
  ['<Collapse>', Collapse],
  ['kinetic("div")', kinetic('div').preset(fade)],
  ['kinetic("div").collapse()', kinetic('div').collapse()],
  ['kinetic("div").stagger()', kinetic('div').preset(fade).stagger()],
] as unknown as [string, Animated][]

describe.each(kinds)('%s', (_, Kind) => {
  const page = (show = (): boolean => user() !== null, props = {}): VNodeChild => h(Kind, { show, ...props }, h('div', null, h(Name, null)))

  it('stays as it was, goes on after a cancel, and is gone at the end', () => {
    start(page())
    endLeave()
    expect(shown()).toBe(says('Ann'))
    user.set(null)
    expect(shown()).toBe(says('Ann'))
    user.set({ name: 'Bob' })
    expect(shown()).toBe(says('Bob'))
    expect(log).toEqual(['effect Ann', 'cleanup', 'effect Bob'])

    endLeave()
    log = []
    user.set(null)
    expect(log).toEqual([])
    endLeave()
    expect(shown()).toBeUndefined()
    expect(log.toSorted()).toEqual(['cleanup', 'unmount'])
    user.set({ name: 'Eve' })
    expect(shown()).toBe(says('Eve'))
    expect(told).not.toHaveBeenCalled()
  })

  it('rests too when its condition hears of the change after it', () => {
    start(page(() => other() === 1 || user() !== null))
    other.set(2)
    user.set(null)
    expect(shown()).toBe(says('Ann'))
    expect(told).not.toHaveBeenCalled()
  })

  it('is the whole page', () => {
    stop = mount(page() as VNode, host)
    user.set(null)
    expect(shown()).toBe(says('Ann'))
    user.set({ name: 'Bob' })
    expect(shown()).toBe(says('Bob'))
    user.set(null)
    endLeave()
    expect(shown()).toBeUndefined()
    expect(told).not.toHaveBeenCalled()
  })

  it('a React component in it goes on with its own state', async () => {
    let set!: (n: number) => void
    const Counter = (): VNodeChild => {
      const [n, setN] = useState(0)
      set = setN
      useEffect(() => {
        log.push(`effect ${n}`)

        return () => void log.push(`cleanup ${n}`)
      }, [n])

      return reactJsx('p', { children: `n ${n}` }) as VNodeChild
    }
    start(h(Kind, { show: () => user() !== null }, h('div', null, reactJsx(Counter, {}) as VNode)))
    const says = async (): Promise<string | undefined> => {
      await vi.advanceTimersByTimeAsync(10)

      return host.querySelector('p')?.textContent
    }
    expect(await says()).toBe('n 0')
    user.set(null)
    set(1)
    expect(await says()).toBe('n 1')
    user.set({ name: 'Bob' })
    set(2)
    expect(await says()).toBe('n 2')
    stop()
    expect(log).toEqual(['effect 0', 'cleanup 0', 'effect 1', 'cleanup 1', 'effect 2', 'cleanup 2'])
    expect(told).not.toHaveBeenCalled()
  })

  it('with less motion it is gone at once, and nothing in it runs before', () => {
    lessMotion()
    start(page())
    user.set(null)
    endLeave()
    expect(shown()).toBeUndefined()
    expect(log.toSorted()).toEqual(['cleanup', 'effect Ann', 'unmount'])
    expect(told).not.toHaveBeenCalled()
  })

  it('an unmount while it leaves ends the rest too', () => {
    start(page())
    user.set(null)
    expect(_b.l).not.toBeNull()
    stop()
    expect(_b.l).toBeNull()
    expect(log.toSorted()).toEqual(['cleanup', 'effect Ann', 'unmount'])
  })

  it('what fails while it is shown, also again, goes to the boundary', () => {
    start(page(() => other() === 1))
    other.set(2)
    other.set(1)
    user.set(null)
    expect(host.querySelector('b')?.textContent).toBe('failed')
  })

  it.each([true, false])('content that stays on the page hidden misses nothing, shown at the start: %s', (isShown) => {
    other.set(isShown ? 1 : 2)
    start(page(() => other() === 1, { unmount: false }))
    other.set(1)
    endLeave()
    expect(shown()).toBe(says('Ann'))
    other.set(2)
    user.set({ name: 'Bob' })
    endLeave()
    if (shown() !== undefined) expect(shown()).toBe(says('Bob'))
    user.set({ name: 'Eve' })
    if (shown() !== undefined) expect(shown()).toBe(says('Eve'))
    other.set(1)
    expect(shown()).toBe(says('Eve'))
  })
})

describe.each([
  ['<TransitionGroup>', (rows: () => VNodeChild[]) => h(TransitionGroup, null, rows as never)],
  ['kinetic("ul").group()', (rows: () => VNodeChild[]) => h(kinetic('ul').preset(fade).group() as unknown as ComponentFn, null, rows as never)],
])('%s', (_, group) => {
  const names = signal<Record<string, string>>({ a: 'Ann', b: 'Bob' })
  const keys = signal(['a', 'b'])
  const texts = (): string[] => [...host.querySelectorAll('li')].map((el) => el.textContent)

  beforeEach(() => {
    names.set({ a: 'Ann', b: 'Bob' })
    keys.set(['a', 'b'])
    start(group(() => keys().map((key) => h('li', { key }, () => names()[key]!.toUpperCase()))))
  })

  it('a row whose data goes with it stays as it was until it is gone', () => {
    expect(texts()).toEqual(['ANN', 'BOB'])
    batch(() => {
      names.set({ a: 'Anna' })
      keys.set(['a'])
    })
    expect(texts()).toEqual(['ANNA', 'BOB'])
    endLeave()
    expect(texts()).toEqual(['ANNA'])
    expect(told).not.toHaveBeenCalled()
  })

  it('a row that comes back goes on', () => {
    keys.set(['a'])
    names.set({ a: 'Anna' })
    batch(() => {
      names.set({ a: 'Anna', b: 'Bert' })
      keys.set(['a', 'b'])
    })
    expect(texts()).toEqual(['ANNA', 'BERT'])
    expect(told).not.toHaveBeenCalled()
  })

  describe.each(kinds)('in %s that still leaves', (__, Kind) => {
    it.each(['first', 'last', 'in one batch'])('a row that has left comes back: %s', (when) => {
      const isThere = signal(true)
      stop()
      start(h(Kind, { show: () => isThere(), timeoutMs: 60_000 }, h('div', null, group(() => keys().map((key) => h('li', { key }, key))))))
      const back = [() => keys.set(['a', 'b']), () => isThere.set(true)]
      keys.set(['a'])
      isThere.set(false)
      endLeave()
      if (when === 'in one batch') batch(() => back.forEach((set) => set()))
      else for (const set of when === 'first' ? back : back.reverse()) set()
      vi.advanceTimersByTime(120_000)
      expect(texts()).toEqual(['a', 'b'])
    })
  })
})
