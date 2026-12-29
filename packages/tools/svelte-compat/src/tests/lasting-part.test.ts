/**
 * A hook of Pyreon can have a part that lasts over the runs of a body: a timer, a connection, what it found. It is made in the
 * first run that calls the hook, and ends with the component or with the first run that does not call it.
 */
import { createContext, Fragment, h, nativeCompat, onMount, onUnmount, onUpdate, provide, useContext, type VNodeChild } from '@pyreon/core'
import { effect, onScopeDispose, signal } from '@pyreon/reactivity'
import { _lasting } from '@pyreon/reactivity/internal'
import { mount } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { lastingOptionsCases } from '@pyreon/test-utils/compat'
import { spyOnErrors } from '@pyreon/test-utils/reported-errors'
import { writable } from '../index'
import { jsx as typedJsx } from '../jsx-runtime'

const jsx = typedJsx as (type: unknown, props: Record<string, unknown>) => VNodeChild
const wait = (ms = 10): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const Word = createContext('none')
const outside = signal(0)

let made = 0
/** The parts that have not ended. */
let open: number[] = []
let log: string[] = []
/** What the effect of the last part saw. */
let seen: unknown[] = []
let root: HTMLElement
let change = (): void => {}

/** A hook with a part that has an effect, hooks of its own and a context. */
function useLast(value: unknown): string {
  return _lasting(useLast, value, (now) => {
    const id = ++made
    const at = seen = []
    open.push(id)
    onScopeDispose(() => void open.splice(open.indexOf(id), 1))
    effect(() => void at.push(now() as never))
    onMount(() => {
      log.push(`start with ${root.textContent}`)
      // pyreon-lint-disable-next-line pyreon/no-effect-in-mount -- the test is about an effect that a mount hook makes
      effect(() => void log.push(`outside ${outside()}`))

      return () => log.push('mount ends')
    })
    onUnmount(() => log.push('ends'))
    onUpdate(() => void log.push('update'))

    return `${id} ${useContext(Word)}`
  })
}

const count = writable(0)

function useCount(): number {
  let now = 0
  count.subscribe((value) => {
    now = value
  })
  change = () => count.update((value) => value + 1)

  return now
}

const changes = async (many: number): Promise<void> => {
  for (let i = 0; i < many; i++) {
    change()
    await wait()
  }
}

beforeEach(() => {
  made = 0
  open = []
  log = []
  seen = []
  outside.set(0)
  count.set(0)
  root = document.createElement('div')
})

describe('the part of a hook that lasts', () => {
  it('is one for all runs, sees what each of them gives, and keeps its effects and hooks', async () => {
    const Page = (): VNodeChild => {
      const n = useCount()

      return jsx('p', { children: `${n} ${useLast(n)}` })
    }
    const Words = nativeCompat((): VNodeChild => {
      provide(Word, 'given')

      return h(Fragment, null, jsx(Page, {}))
    })
    const stop = mount(h(Words, null), root)
    await wait()
    await changes(3)
    expect(root.textContent).toBe('3 1 given')
    expect([seen, open]).toEqual([[0, 1, 2, 3], [1]])
    expect(log.filter((line) => line !== 'update')).toEqual(['start with 0 1 given', 'outside 0'])
    log.length = 0
    outside.set(1)
    await wait()
    expect(log).toContain('outside 1')
    log.length = 0
    stop()
    expect([open, [...log].sort()]).toEqual([[], ['ends', 'mount ends']])
    outside.set(2)
    expect(log).toHaveLength(2)
  })

  it('belongs to its call, and ends with the first run that does not call the hook', async () => {
    const Page = (): VNodeChild => {
      const n = useCount()

      return n === 2 ? 'none' : [useLast('a'), n === 0 ? useLast('b') : ''].join(' ')
    }
    const stop = mount(jsx(Page, {}), root)
    await wait()
    expect(open).toEqual([1, 2])
    await changes(1)
    expect(open).toEqual([1])
    await changes(1)
    expect([root.textContent, open]).toEqual(['none', []])
    await changes(1)
    expect([root.textContent, open]).toEqual(['3 none ', [3]])
    stop()
    expect(open).toEqual([])
  })

  it('stays as it is when a run throws, and what that run has made ends', async () => {
    const errors = spyOnErrors()
    const Throws = (): VNodeChild => {
      const n = useCount()
      const last = useLast(n)
      if (n === 1) {
        useLast('only here')
        throw new Error('boom')
      }

      return `${n} ${last}`
    }
    const stop = mount(jsx(Throws, {}), root)
    await wait()
    const first = seen
    await changes(1)
    expect([first, made, open]).toEqual([[0], 2, [1]])
    await changes(1)
    expect([root.textContent, first, open]).toEqual(['2 1 none', [0, 2], [1]])
    stop()
    expect(open).toEqual([])
    errors.mockRestore()
  })

  it('ends when the content of its first run cannot be shown', async () => {
    const errors = spyOnErrors()
    const Throws = (): VNodeChild => {
      const n = useCount()
      useLast(n)
      if (n !== 1) return String(n)
      useLast('only here')

      return jsx('p', {
        ref: () => {
          throw new Error('boom')
        },
      })
    }
    const stop = mount(jsx(Throws, {}), root)
    await wait()
    await changes(2)
    expect([root.textContent, open]).toEqual(['2', [1]])
    await changes(1)
    stop()
    expect(open).toEqual([])
    errors.mockRestore()
  })

  it('is none when making it throws', async () => {
    const errors = spyOnErrors()
    const Throws = (): VNodeChild =>
      _lasting('throws', null, () => {
        open.push(1)
        onUnmount(() => void open.pop())
        throw new Error('boom')
      })
    const stop = mount(jsx(Throws, {}), root)
    await wait()
    expect(open).toEqual([])
    stop()
    errors.mockRestore()
  })

  it('is made for the one run of a server', async () => {
    const Page = (): VNodeChild => String(_lasting('server', 'given', (now) => now()))
    expect(await renderToString(jsx(Page, {}) as never)).toContain('given')
  })
})

lastingOptionsCases({ jsx, useCount, changes })
