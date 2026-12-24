/**
 * What the body of a component adds to the current scope, as `useEventListener`, `useStorage` or an upload do. A run has a
 * scope of its own, so it ends with the run. What makes a value that the layer keeps (the first state, a memo, the object of a
 * class) sets up for as long as that value lives.
 */
import { Dynamic, onMount, onUnmount, onUpdate, type VNodeChild } from '@pyreon/core'
import { computed, effect, effectScope, getCurrentScope, onScopeDispose, runUntracked, signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { spyOnErrors } from '@pyreon/test-utils/reported-errors'
import { use } from '../compat'
import { useEffect, useMemo, useReducer, useRef, useState } from '../hooks'
import { Component, Suspense } from '../index'
import { jsx as typedJsx } from '../jsx-runtime'

const jsx = typedJsx as (type: unknown, props: Record<string, unknown>) => VNodeChild
const wait = (ms = 10): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** What is set up and not ended yet. */
let open: string[] = []
let root: HTMLElement
let change = (): void => {}

/** Set something up as a hook of Pyreon does. */
function useOpen(name: string): string {
  open.push(name)
  onScopeDispose(() => {
    open.splice(open.indexOf(name), 1)
  })

  return name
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
  open = []
  root = document.createElement('div')
})

describe('what a body adds to the current scope', () => {
  const Page = (): VNodeChild => {
    const n = useCount()
    useOpen(`run ${n}`)

    return jsx('p', { children: String(n) })
  }
  const HookLast = (): VNodeChild => {
    const scope = getCurrentScope()
    open.push('open')
    scope?.add(() => open.pop())

    return jsx('p', { children: String(useCount()) })
  }
  const ways = {
    'as JSX': (type: unknown) => jsx(type, {}),
    'mounted by the framework': (type: unknown) => jsx(Dynamic, { component: type }),
  }

  it.each(Object.entries(ways))('ends with each run, %s', async (_, tree) => {
    const stop = mount(tree(Page), root)
    expect(open).toEqual(['run 0'])
    await changes(3)
    expect(root.textContent).toBe('3')
    expect(open).toEqual(['run 3'])
    stop()
    expect(open).toEqual([])
  })

  it.each(Object.entries(ways))('ends with each run when the state comes after it, %s', async (_, tree) => {
    const stop = mount(tree(HookLast), root)
    await changes(3)
    expect(root.textContent).toBe('3')
    expect(open).toEqual(['open'])
    stop()
    expect(open).toEqual([])
  })

  it('lives as long as a component the framework mounts that has no hook of the layer', async () => {
    const Given = ({ value }: { value: number }): VNodeChild => jsx('p', { children: useOpen(`given ${value}`) })
    const stop = mount(jsx(Dynamic, { component: Given, value: 1 }), root)
    await wait()
    expect(open).toEqual(['given 1'])
    stop()
    expect(open).toEqual([])
  })

  it('has no owner to leave behind: an effect without one ends with its run too', async () => {
    const outside = signal(0)
    const seen: number[] = []
    const Page = (): VNodeChild => {
      const n = useCount()
      runUntracked(() =>
        effect(() => {
          outside()
          seen.push(n)
        }),
      )

      return jsx('p', { children: String(n) })
    }
    const stop = mount(jsx(Page, {}), root)
    await changes(3)
    seen.length = 0
    outside.set(1)
    expect(seen).toEqual([3])
    stop()
    outside.set(2)
    expect(seen).toEqual([3])
  })

  it('ends with a run that throws, and that of the run on the page goes on', async () => {
    const errors = spyOnErrors()
    const Throws = (): VNodeChild => {
      const n = useCount()
      useOpen(`run ${n}`)
      if (n === 1) throw new Error('boom')

      return jsx('p', { children: String(n) })
    }
    const stop = mount(jsx(Throws, {}), root)
    await changes(1)
    expect(open).toEqual(['run 0'])
    await changes(1)
    expect(open).toEqual(['run 2'])
    stop()
    expect(open).toEqual([])
    errors.mockRestore()
  })

  it('ends with a run that waits for use(promise)', async () => {
    let load = wait(5).then(() => 'data 0')
    let next = (): void => {}
    const Waits = (): VNodeChild => {
      const [n, setN] = useState(0)
      next = () => {
        load = wait(5).then(() => `data ${n + 1}`)
        setN(n + 1)
      }
      useOpen(`run ${n}`)

      return jsx('p', { children: use(load) })
    }
    const stop = mount(jsx(Suspense, { fallback: 'wait', children: jsx(Waits, {}) }), root)
    expect(open).toEqual([])
    await wait(20)
    expect([root.textContent, ...open]).toEqual(['data 0', 'run 0'])
    next()
    await wait(30)
    expect([root.textContent, ...open]).toEqual(['data 1', 'run 1'])
    stop()
    expect(open).toEqual([])
  })

  it('runs onUpdate() for the effects of the last run', async () => {
    const outside = signal(0)
    const seen: number[] = []
    const Updates = (): VNodeChild => {
      const n = useCount()
      onUpdate(() => {
        seen.push(n)
      })
      effect(() => void outside())

      return jsx('p', { children: String(n) })
    }
    const stop = mount(jsx(Updates, {}), root)
    await changes(2)
    outside.set(1)
    await wait()
    expect(seen).toEqual([2])
    stop()
  })

  it('does not stop the page from rendering on a server, which has no such scope', async () => {
    expect(await renderToString(jsx(HookLast, {}) as never)).toContain('0')
  })
})

describe('what is set up for a value the layer keeps', () => {
  it('ends with the component', async () => {
    const outside = signal(0)
    const seen: string[] = []
    const make = (name: string): string => {
      effect(() => {
        seen.push(`${name} ${outside()}`)
      })

      return useOpen(name)
    }
    const Keeps = (): VNodeChild => {
      const n = useCount()
      const [state] = useState(() => make('state'))
      const [reduced] = useReducer((last: string) => last, 'reducer', make)
      const memo = useMemo(() => make('memo'), [])

      return jsx('p', { children: [n, state, reduced, memo].join(' ') })
    }
    const stop = mount(jsx(Keeps, {}), root)
    await changes(3)
    expect(root.textContent).toBe('3 state reducer memo')
    expect(open).toEqual(['state', 'reducer', 'memo'])
    seen.length = 0
    outside.set(1)
    expect(seen).toEqual(['state 1', 'reducer 1', 'memo 1'])
    stop()
    expect(open).toEqual([])
    outside.set(2)
    expect(seen).toHaveLength(3)
  })

  it('ends when a memo has another value, after the new content is there', async () => {
    const ended: string[] = []
    const Memo = (): VNodeChild => {
      const n = useCount()
      const id = Math.min(n, 2)
      const text = useMemo(() => {
        onScopeDispose(() => {
          ended.push(`${id} at ${root.textContent}`)
        })

        return useOpen(`memo ${id}`)
      }, [id])

      return jsx('p', { children: text })
    }
    const stop = mount(jsx(Memo, {}), root)
    await changes(4)
    expect(open).toEqual(['memo 2'])
    expect(ended).toEqual(['0 at memo 1', '1 at memo 2'])
    stop()
    expect(open).toEqual([])
    expect(ended).toHaveLength(3)
  })

  it('is there while the cleanup of an effect runs', async () => {
    const seen: string[][] = []
    const Keeps = (): VNodeChild => {
      useCount()
      useMemo(() => useOpen('memo'), [])
      useEffect(() => () => void seen.push([...open]), [])
      onUnmount(() => {
        seen.push([...open])
      })

      return null
    }
    const stop = mount(jsx(Keeps, {}), root)
    await wait()
    stop()
    expect(seen).toEqual([['memo'], ['memo']])
    expect(open).toEqual([])
  })

  it('leaves nothing behind when making the value throws', () => {
    const errors = spyOnErrors()
    const outside = signal(0)
    let runs = 0
    const Throws = (): VNodeChild => {
      useMemo(() => {
        useOpen('memo')
        effect(() => {
          outside()
          runs++
        })
        throw new Error('boom')
      }, [])

      return null
    }
    mount(jsx(Throws, {}), root)
    expect(open).toEqual([])
    outside.set(1)
    expect(runs).toBe(1)
    errors.mockRestore()
  })

  it('ends with a class component', async () => {
    let next = (): void => {}
    class Page extends Component<object, { n: number }> {
      override state = { n: 0 }
      made = useOpen('constructor')

      componentWillMount(): void {
        useOpen('componentWillMount')
      }

      override componentWillUnmount(): void {
        open.push(`unmount with ${open.length}`)
      }

      override render(): VNodeChild {
        next = () => this.setState(({ n }: { n: number }) => ({ n: n + 1 }))
        useOpen(`render ${this.state.n}`)

        return jsx('p', { children: String(this.state.n) })
      }
    }
    const stop = mount(jsx(Page, {}), root)
    for (let i = 0; i < 2; i++) {
      next()
      await wait()
    }
    expect(root.textContent).toBe('2')
    expect(open).toEqual(['constructor', 'componentWillMount', 'render 2'])
    stop()
    expect(open).toEqual(['unmount with 2'])
  })
})

describe.each(['a state', 'a signal'])('when %s asks for the next run', (asks) => {
  const n = signal(0)
  const outside = signal(0)
  let ask = (_: number): void => {}
  let seen: string[] = []

  /** The number of the run, from a state or from a signal. */
  const useNumber = (): number => {
    const [state, setState] = useState(0)
    ask = asks === 'a state' ? setState : (next) => n.set(next)

    return asks === 'a state' ? state : n()
  }
  const useAll = (name: string): void => {
    useOpen(name)
    effect(() => {
      outside()
      seen.push(name)
    })
  }
  /** Which effects are alive. */
  const alive = (): string[] => {
    seen = []
    outside.set(outside.peek() + 1)

    return seen
  }

  beforeEach(() => {
    n.set(0)
  })

  it('it sets up before the last one ends: what both use has a user all the time', async () => {
    let least = 1
    const Page = (): VNodeChild => {
      const number = useNumber()
      open.push('user')
      onScopeDispose(() => {
        open.pop()
        least = Math.min(least, open.length)
      })

      return jsx('p', { children: String(number) })
    }
    const stop = mount(jsx(Page, {}), root)
    for (let i = 1; i <= 3; i++) {
      ask(i)
      await wait()
      expect([root.textContent, open.length]).toEqual([String(i), 1])
    }
    expect(least).toBe(1)
    stop()
    expect(open).toEqual([])
  })

  it('the run on the page goes on when the next one throws', async () => {
    const errors = spyOnErrors()
    const Throws = (): VNodeChild => {
      const number = useNumber()
      useAll(`run ${number}`)
      if (number === 1) throw new Error('boom')

      return jsx('p', { children: String(number) })
    }
    const stop = mount(jsx(Throws, {}), root)
    ask(1)
    await wait()
    expect([root.textContent, open, alive()]).toEqual(['0', ['run 0'], ['run 0']])
    ask(2)
    await wait()
    expect([root.textContent, open, alive()]).toEqual(['2', ['run 2'], ['run 2']])
    stop()
    expect([open, alive()]).toEqual([[], []])
    errors.mockRestore()
  })

  it('the run on the page goes on while the next one waits', async () => {
    let answer = (_: string): void => {}
    const late = new Promise<string>((resolve) => {
      answer = resolve
    })
    const answers = [Promise.resolve('data 0'), late]
    const Waits = (): VNodeChild => {
      const number = useNumber()
      useAll(`run ${number}`)

      return jsx('p', { children: use(answers[number]!) })
    }
    const stop = mount(jsx(Suspense, { fallback: 'wait', children: jsx(Waits, {}) }), root)
    await wait()
    expect([open, alive()]).toEqual([['run 0'], ['run 0']])
    ask(1)
    await wait()
    expect([open, alive()]).toEqual([['run 0'], ['run 0']])
    answer('data 1')
    await wait()
    expect([root.textContent, open, alive()]).toEqual(['data 1', ['run 1'], ['run 1']])
    stop()
    expect([open, alive()]).toEqual([[], []])
  })

  it('a value the layer keeps keeps its hooks of Pyreon', async () => {
    const log: string[] = []
    const make = (name: string): string => {
      onMount(() => {
        log.push(`${name} starts with ${root.textContent}`)
        // pyreon-lint-disable-next-line pyreon/no-effect-in-mount -- the test is about an effect that a mount hook makes
        effect(() => {
          outside()
          seen.push(name)
        })

        return () => log.push(`${name} mount ends`)
      })
      onUnmount(() => log.push(`${name} ends`))

      return name
    }
    const Keeps = (): VNodeChild => {
      const number = useNumber()
      const [state] = useState(() => make('state'))
      const memo = useMemo(() => make(`memo ${number > 1}`), [number > 1])

      return jsx('p', { children: `${number} ${state} ${memo}` })
    }
    const stop = mount(jsx(Keeps, {}), root)
    await wait()
    expect(log).toEqual(['state starts with 0 state memo false', 'memo false starts with 0 state memo false'])
    ask(1)
    await wait()
    expect(log).toHaveLength(2)
    expect(alive()).toEqual(['state', 'memo false'])
    ask(2)
    await wait()
    expect(log.slice(2)).toEqual(['memo false ends', 'memo false mount ends', 'memo true starts with 2 state memo true'])
    expect(alive()).toEqual(['state', 'memo true'])
    log.length = 0
    stop()
    expect(log).toEqual(['state ends', 'state mount ends', 'memo true ends', 'memo true mount ends'])
    expect(alive()).toEqual([])
  })
})

describe('the hooks of Pyreon of a value the layer keeps', () => {
  it('do not start when the component goes before its content is there', async () => {
    const log: string[] = []
    const never = new Promise<string>(() => {})
    const Waits = (): VNodeChild => {
      useMemo(() => {
        onMount(() => void log.push('start'))
        onUnmount(() => log.push('end'))
      }, [])

      return jsx('p', { children: use(never) })
    }
    const stop = mount(jsx(Suspense, { fallback: 'wait', children: jsx(Waits, {}) }), root)
    await wait()
    expect(log).toEqual([])
    stop()
    expect(log).toEqual(['end'])
  })

  it('end once when one of them takes the component off the page', async () => {
    const log: string[] = []
    let stop = (): void => {}
    const Leaves = (): VNodeChild => {
      const n = useCount()
      useMemo(() => {
        if (n === 0) return
        onMount(() => {
          stop()

          return () => log.push('mount ends')
        })
        onUnmount(() => log.push('ends'))
      }, [n])

      return null
    }
    stop = mount(jsx('div', { children: jsx(Leaves, {}) }), root)
    await changes(1)
    expect(log).toEqual(['ends', 'mount ends'])
  })

  it('end when making the value throws', () => {
    const errors = spyOnErrors()
    const log: string[] = []
    const Throws = (): VNodeChild => {
      useMemo(() => {
        onUnmount(() => log.push('ends'))
        throw new Error('boom')
      }, [])

      return null
    }
    mount(jsx(Throws, {}), root)()
    expect(log).toEqual(['ends'])
    errors.mockRestore()
  })
})

it('a store that a body makes first keeps its effects', async () => {
  const count = signal(1)
  const store = effectScope()
  let doubled: (() => number) | undefined
  const useStore = (): (() => number) =>
    (doubled ??= store.runInScope(() => {
      const result = signal(0)
      // pyreon-lint-disable-next-line pyreon/prefer-computed -- the test is about an effect of a store
      effect(() => {
        result.set(count() * 2)
      })

      return result
    }))
  const Reads = (): VNodeChild => jsx('p', { children: `${useCount()} ${useStore()()}` })
  const stop = mount(jsx(Reads, {}), root)
  await changes(2)
  count.set(5)
  await wait()
  expect(root.textContent).toBe('2 10')
  stop()
  count.set(6)
  expect(doubled?.()).toBe(12)
  store.dispose()
})

it('a computed that a component holds on to follows its signal in every run', async () => {
  const count = signal(1)
  const Holds = (): VNodeChild => {
    const n = useCount()
    const byRef = useRef(computed(() => count() * 2)).current
    const lazy = useRef<(() => number) | null>(null)
    lazy.current ??= computed(() => count() * 3)
    const memo = useMemo(() => computed(() => count() * 4), [])
    const live = lazy.current

    return jsx('p', { children: [`${n}: `, () => byRef(), ' ', () => live(), ' ', () => memo()] })
  }
  const stop = mount(jsx(Holds, {}), root)
  expect(root.textContent).toBe('0: 2 3 4')
  await changes(2)
  count.set(10)
  await wait()
  expect(root.textContent).toBe('2: 20 30 40')
  await changes(1)
  count.set(100)
  await wait()
  expect(root.textContent).toBe('3: 200 300 400')
  stop()
})
