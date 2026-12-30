/**
 * A hook of Pyreon can have a part that lasts over the runs of a body: a timer, a connection, a place in an order. It is made in
 * the first run that calls the hook, and ends with the component or with the first run that does not call it.
 */
import { Dynamic, h, onMount, onUnmount, type VNodeChild } from '@pyreon/core'
import { effect, onScopeDispose, signal } from '@pyreon/reactivity'
import { _lasting } from '@pyreon/reactivity/internal'
import { mount } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { lastingOptionsCases } from '@pyreon/test-utils/compat'
import { spyOnErrors } from '@pyreon/test-utils/reported-errors'
import { flushSync, use } from '../compat'
import { useLayoutEffect, useRef, useState } from '../hooks'
import { Suspense } from '../index'
import { jsx as typedJsx } from '../jsx-runtime'

const jsx = typedJsx as (type: unknown, props: Record<string, unknown>) => VNodeChild
const wait = (ms = 10): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

interface Part {
  /** Its number: the first one that is made is 1. */
  id: number
  /** What its effect saw. */
  seen: unknown[]
}

let made = 0
/** The parts that have not ended. */
let open: number[] = []
let root: HTMLElement
let change = (): void => {}

function useLast(value: unknown): Part {
  return _lasting(useLast, value, (now) => {
    const part: Part = { id: ++made, seen: [] }
    open.push(part.id)
    onScopeDispose(() => void open.splice(open.indexOf(part.id), 1))
    effect(() => {
      part.seen.push(now())
    })

    return part
  })
}

function useCount(): number {
  const [n, setN] = useState(0)
  change = () => setN((last) => last + 1)

  return n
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
  root = document.createElement('div')
})

describe('the part of a hook that lasts', () => {
  it('is one for all runs, and sees what each of them gives to the hook', async () => {
    let part!: Part
    const Page = (): VNodeChild => {
      const n = useCount()
      part = useLast(n)

      return jsx('p', { children: `${n} ${part.id}` })
    }
    const stop = mount(jsx(Page, {}), root)
    await changes(3)
    expect(root.textContent).toBe('3 1')
    expect([part.seen, open]).toEqual([[0, 1, 2, 3], [1]])
    stop()
    expect(open).toEqual([])
  })

  it('leaves nothing behind in a component that runs a thousand times', async () => {
    const Page = (): VNodeChild => {
      const n = useCount()
      useLast('the same')

      return String(n)
    }
    const stop = mount(jsx(Page, {}), root)
    for (let i = 0; i < 1000; i++) {
      change()
      await Promise.resolve()
    }
    await wait()
    expect([root.textContent, made, open]).toEqual(['1000', 1, [1]])
    stop()
    expect(open).toEqual([])
  })

  it('belongs to its call: the first of the last run is the first of this one', async () => {
    let parts: Part[] = []
    const Page = (): VNodeChild => {
      const n = useCount()
      parts = [useLast(`a${n}`), useLast(`b${n}`)]
      if (n === 1) parts.push(useLast('c'))

      return null
    }
    const stop = mount(jsx(Page, {}), root)
    await changes(1)
    expect(parts.map((part) => [part.id, part.seen])).toEqual([
      [1, ['a0', 'a1']],
      [2, ['b0', 'b1']],
      [3, ['c']],
    ])
    // The last run does not call it a third time.
    await changes(1)
    expect(open).toEqual([1, 2])
    stop()
    expect(open).toEqual([])
  })

  it('ends with the first run that does not call the hook, and another one starts when it is called again', async () => {
    const Page = (): VNodeChild => {
      const n = useCount()

      return n === 1 ? 'none' : String(useLast(n).id)
    }
    const stop = mount(jsx(Page, {}), root)
    await changes(1)
    expect([root.textContent, open]).toEqual(['none', []])
    await changes(1)
    expect([root.textContent, open]).toEqual(['2', [2]])
    stop()
  })

  it('stays as it is when a run throws, and what that run has made ends', async () => {
    const errors = spyOnErrors()
    let part!: Part
    const Throws = (): VNodeChild => {
      const n = useCount()
      const last = useLast(n)
      if (n !== 1) part = last
      else {
        useLast('only here')
        throw new Error('boom')
      }

      return String(n)
    }
    const stop = mount(jsx(Throws, {}), root)
    await changes(1)
    expect([part.seen, made, open]).toEqual([[0], 2, [1]])
    await changes(1)
    expect([root.textContent, part.seen, open]).toEqual(['2', [0, 2], [1]])
    stop()
    expect(open).toEqual([])
    errors.mockRestore()
  })

  it('stays as it is while a run waits', async () => {
    let answer = (_: string): void => {}
    const late = new Promise<string>((resolve) => {
      answer = resolve
    })
    const answers = [Promise.resolve('data 0'), late]
    let part!: Part
    const Waits = (): VNodeChild => {
      const n = useCount()
      part = useLast(n)

      return jsx('p', { children: use(answers[n]!) })
    }
    const stop = mount(jsx(Suspense, { fallback: 'wait', children: jsx(Waits, {}) }), root)
    await wait()
    expect([root.textContent, part.seen, open.length]).toEqual(['data 0', [0], 1])
    change()
    await wait()
    expect([part.seen, open.length]).toEqual([[0], 1])
    answer('data 1')
    await wait()
    expect([root.textContent, part.seen, open.length]).toEqual(['data 1', [0, 1], 1])
    stop()
    expect(open).toEqual([])
  })

  it('is none when making it throws', () => {
    const errors = spyOnErrors()
    const Throws = (): VNodeChild => {
      _lasting('throws', null, () => {
        open.push(1)
        onScopeDispose(() => void open.pop())
        throw new Error('boom')
      })

      return null
    }
    mount(jsx(Throws, {}), root)()
    expect(open).toEqual([])
    errors.mockRestore()
  })

  it('lives as long as a component that the framework mounts and that has no hook of the layer', async () => {
    let part!: Part
    const Given = ({ value }: { value: string }): VNodeChild => {
      part = useLast(value)

      return null
    }
    const stop = mount(jsx(Dynamic, { component: Given, value: 'given' }), root)
    await wait()
    expect([part.seen, open]).toEqual([['given'], [1]])
    stop()
    expect(open).toEqual([])
  })

  it('does not keep such a component from following its props', async () => {
    const name = signal('one')
    const Given = ({ value }: { value: string }): VNodeChild => {
      useLast(value)

      return value
    }
    const props = Object.defineProperty({ component: Given }, 'value', { get: () => name(), enumerable: true, configurable: true })
    const stop = mount(h(Dynamic, props), root)
    name.set('two')
    await wait()
    expect([root.textContent, open]).toEqual(['two', [1]])
    stop()
    expect(open).toEqual([])
  })

  it('is made for the one run of a server', async () => {
    const Page = (): VNodeChild => String(_lasting('server', 'given', (now) => now()))
    expect(await renderToString(jsx(Page, {}) as never)).toContain('given')
  })
})

describe('the hooks of Pyreon in a body', () => {
  it('start after the refs and before the effects of the layer, children first', async () => {
    const log: string[] = []
    const Part = ({ name, children }: { name: string; children?: VNodeChild }): VNodeChild => {
      const ref = useRef<HTMLElement | null>(null)
      const n = name === 'parent' ? useCount() : 0
      useLayoutEffect(() => void log.push(`${name} effect`), [n])
      onMount(() => void log.push(`${name} ${ref.current?.title}`))

      return jsx(n ? 'b' : 'p', { ref, title: `${name} ${n}`, children })
    }
    const stop = mount(jsx(Part, { name: 'parent', children: jsx(Part, { name: 'child' }) }), root)
    expect(log).toEqual(['child child 0', 'child effect', 'parent parent 0', 'parent effect'])
    log.length = 0
    await changes(1)
    // Another element, so the child is made anew.
    expect(log).toEqual(['child child 0', 'child effect', 'parent parent 1', 'parent effect'])
    stop()
  })

  it('only end when an effect of a child replaces the run before they start', () => {
    const log: string[] = []
    const Child = (): VNodeChild => {
      useLayoutEffect(() => flushSync(() => change()), [])

      return null
    }
    const Page = (): VNodeChild => {
      const n = useCount()
      useLast(n)
      onMount(() => void log.push(`start ${n}`))
      onUnmount(() => log.push(`end ${n}`))

      return [String(n), jsx(Child, {})]
    }
    const stop = mount(jsx(Page, {}), root)
    expect([root.textContent, log, made, open]).toEqual(['1', ['end 0', 'start 1'], 2, [2]])
    stop()
    expect([log.at(-1), open]).toEqual(['end 1', []])
  })

  it('only end when a ref of the same content takes the component off the page', async () => {
    const log: string[] = []
    let stop = (): void => {}
    const Leaves = (): VNodeChild => {
      const n = useCount()
      useLast(n)
      if (n === 1) useLast('only here')
      onMount(() => void log.push(`start ${n}`))
      onUnmount(() => log.push(`end ${n}`))

      return n === 0 ? null : jsx('p', { ref: (el: Element | null) => void (el && stop()) })
    }
    stop = mount(jsx('div', { children: jsx(Leaves, {}) }), root)
    await changes(1)
    expect(log).toEqual(['start 0', 'end 0', 'end 1'])
    expect([made, open]).toEqual([2, []])
  })
})

lastingOptionsCases({ jsx, useCount, changes })
