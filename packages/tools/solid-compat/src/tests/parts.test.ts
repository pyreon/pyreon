/**
 * What an effect, a memo or a root makes in it. In Solid it belongs to them:
 * it ends before their next run. Here it must also not take the place of the
 * component's own signals, which are found again by their order in the body.
 */
import { settle } from '@pyreon/test-utils/render-counter'
import * as Solid from 'solid-js/dist/solid.js'
import * as Layer from '../index'
import { jsx } from '../jsx-runtime'

const {
  createEffect,
  createMemo,
  createRenderEffect,
  createRoot,
  createSignal,
  mapArray,
  onCleanup,
  onMount,
  render,
  untrack,
} = Layer

type Api = Pick<
  typeof Solid,
  'createEffect' | 'createMemo' | 'createRenderEffect' | 'createRoot' | 'createSignal' | 'onCleanup' | 'untrack'
>

describe.each<[string, Api]>([
  ['solid-js', Solid],
  ['this layer', Layer as unknown as Api],
])('on %s', (_name, api) => {
  // `make` may return a second change, made after the first one of `n`
  it.each<[string, (n: () => number, log: string[]) => (() => void) | void, string]>([
    ['a cleanup in a memo', (n, log) => {
      api.createMemo(() => {
        const run = n()
        api.onCleanup(() => log.push(`end ${run}`))
      })
    }, 'end 0,end 1,end 2'],
    ['a cleanup in an effect', (n, log) => {
      api.createRenderEffect(() => {
        const run = n()
        api.onCleanup(() => log.push(`end ${run}`))
      })
    }, 'end 0,end 1,end 2'],
    ['a cleanup in untrack() in an effect', (n, log) => {
      api.createRenderEffect(() => {
        const run = n()
        api.untrack(() => api.onCleanup(() => log.push(`end ${run}`)))
      })
    }, 'end 0,end 1,end 2'],
    ['a cleanup in an effect in a memo', (n, log) => {
      api.createMemo(() => {
        const run = n()
        api.createRenderEffect(() => api.onCleanup(() => log.push(`end ${run}`)))
      })
    }, 'end 0,end 1,end 2'],
    ['a cleanup in a memo in an effect', (n, log) => {
      api.createRenderEffect(() => {
        const run = n()
        api.createMemo(() => api.onCleanup(() => log.push(`end ${run}`)))
      })
    }, 'end 0,end 1,end 2'],
    ['a cleanup in a root in an effect', (n, log) => {
      api.createRenderEffect(() => {
        const run = n()
        api.createRoot((dispose) => {
          api.onCleanup(() => log.push(`end ${run}`))
          if (run === 1) dispose()
        })
      })
    }, 'end 1'],
    ['an effect in an effect', (n, log) => {
      const [other, setOther] = api.createSignal(0)
      api.createRenderEffect(() => {
        const run = n()
        api.createRenderEffect(() => log.push(`${run}${other()}`))
      })

      return () => setOther(1)
    }, '00,10,11,21'],
    ['an effect in a memo', (n, log) => {
      const [other, setOther] = api.createSignal(0)
      const value = api.createMemo(() => {
        const run = n()
        api.createRenderEffect(() => log.push(`${run}${other()}`))

        return run
      })

      return () => setOther(value())
    }, '00,10,11,21'],
  ])('%s', (_what, make, expected) => {
    const log: string[] = []
    // Solid runs what is written in a root after it, so the writes are outside
    const { setN, second, dispose } = api.createRoot((end) => {
      const [n, set] = api.createSignal(0)

      return { setN: set, second: make(n, log), dispose: end }
    })
    setN(1)
    second?.()
    setN(2)
    dispose()
    expect(log.join()).toBe(expected)
  })
})

describe('in the body of a component', () => {
  let page: HTMLElement

  beforeEach(() => {
    page = document.createElement('div')
    document.body.append(page)
  })

  afterEach(() => page.remove())

  /** Mounts a component that calls `make()` before its own signal. */
  function show(make: () => (() => unknown) | void): [set: (value: string) => void, stop: () => void] {
    let set!: (value: string) => void
    const stop = render(
      () =>
        jsx(() => {
          const label = make()
          const [own, setOwn] = createSignal('own')
          set = setOwn

          return jsx('p', { children: [own(), label ? `, ${String(label())}` : ''] })
        }, {}),
      page,
    )

    return [set, stop]
  }

  it.each<[string, () => void]>([
    ['a signal in a memo', () => void createMemo(() => createSignal('inner'))],
    ['a signal in an effect', () => createEffect(() => void createSignal('inner'))],
    ['a signal in a render effect', () => createRenderEffect(() => void createSignal('inner'))],
    ['a memo in a memo', () => void createMemo(() => createMemo(() => 'inner'))],
    ['an effect in an effect', () => createEffect(() => createEffect(() => {}))],
    ['a signal in a row of a list', () => void mapArray(() => ['a', 'b'], () => createSignal('inner'))],
    ['a signal in a root', () => void createRoot(() => createSignal('inner'))],
    ['a signal in untrack()', () => void untrack(() => createSignal('inner'))],
  ])('%s leaves the signals after it alone', async (_what, make) => {
    const [set] = show(make)
    await settle()
    set('changed')
    await settle()
    expect(page.textContent).toBe('changed')
    set('changed again')
    await settle()
    expect(page.textContent).toBe('changed again')
  })

  it('a signal made in a memo renders the component, also after the memo ran again', async () => {
    let id!: (value: number) => void
    let form!: () => [value: () => string, set: (value: string) => string]
    show(() => {
      const [n, setN] = createSignal(1)
      id = setN
      form = createMemo(() => {
        const start = `form ${n()}`

        return createSignal(start)
      })

      return () => form()[0]()
    })
    form()[1]('typed')
    await settle()
    expect(page.textContent).toBe('own, typed')
    id(2)
    await settle()
    expect(page.textContent).toBe('own, form 2')
    form()[1]('typed in 2')
    await settle()
    expect(page.textContent).toBe('own, typed in 2')
  })

  it('a cleanup in a memo and one in an effect run before the next run and when the component goes', async () => {
    const log: string[] = []
    let next!: (value: number) => void
    const [, stop] = show(() => {
      const [n, setN] = createSignal(0)
      next = setN
      createMemo(() => {
        const run = n()
        onCleanup(() => log.push(`memo ${run}`))
      })
      createEffect(() => {
        const run = n()
        onCleanup(() => log.push(`effect ${run}`))
      })
    })
    next(1)
    await settle()
    expect(log).toEqual(['memo 0', 'effect 0'])
    stop()
    await settle()
    expect(log).toEqual(['memo 0', 'effect 0', 'memo 1', 'effect 1'])
  })

  it('onMount() in an effect or a memo runs once the page shows the component', async () => {
    const log: string[] = []
    show(() => {
      createEffect(() => onMount(() => log.push(`effect ${page.textContent}`)))
      createMemo(() => onMount(() => log.push(`memo ${page.textContent}`)))
    })
    await settle()
    expect(log.sort()).toEqual(['effect own', 'memo own'])
  })

  it('onMount() of a run that is over does not run, and what it registers ends with its run', async () => {
    const log: string[] = []
    let next!: (value: number) => void
    const [, stop] = show(() => {
      const [n, setN] = createSignal(0)
      next = setN
      createEffect(() => {
        const run = n()
        onMount(() => {
          log.push(`mount ${run}`)
          onCleanup(() => log.push(`end ${run}`))

          return () => log.push(`returned ${run}`)
        })
      })
    })
    next(1)
    await settle()
    expect(log).toEqual(['mount 1'])
    next(2)
    await settle()
    stop()
    await settle()
    expect(log).toEqual(['mount 1', 'end 1', 'returned 1', 'mount 2', 'end 2', 'returned 2'])
  })
})
