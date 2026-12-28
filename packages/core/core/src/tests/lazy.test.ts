import { h } from '../h'
import { lazy } from '../lazy'
import type { ComponentFn, Props, VNode, VNodeChild } from '../types'

// The wrapper renders REACTIVELY: its output is an accessor re-read when the
// chunk lands (a component body runs once). Read it the way the renderer does.
const render = <P extends object>(C: (p: P) => VNodeChild, props: P): VNodeChild =>
  (C(props) as () => VNodeChild)()

describe('lazy', () => {
  test('returns a LazyComponent with __loading flag', () => {
    const Comp = lazy<Props>(() => new Promise(() => {})) // never resolves
    expect(typeof Comp).toBe('function')
    expect(typeof Comp.__loading).toBe('function')
    expect(Comp.__loading()).toBe(true)
  })

  test('__loading returns true while loading', () => {
    const Comp = lazy<Props>(() => new Promise(() => {}))
    expect(Comp.__loading()).toBe(true)
  })

  test('renders nothing while loading (component not yet available)', () => {
    const Comp = lazy<Props>(() => new Promise(() => {}))
    const out = Comp({})
    // An accessor, not `null`: a lazy mounted while loading must render the
    // component once the chunk lands, and a component body runs only once.
    expect(typeof out).toBe('function')
    expect((out as () => VNodeChild)()).toBeNull()
  })

  test('the accessor renders the component once the chunk lands (a lazy mounted while loading)', async () => {
    const Inner: ComponentFn = () => h('i', null, 'in')
    let resolve!: (m: { default: ComponentFn }) => void
    const Comp = lazy(() => new Promise<{ default: ComponentFn }>((r) => (resolve = r)))
    const out = Comp({}) as () => VNodeChild
    expect(out()).toBeNull()
    resolve({ default: Inner })
    await new Promise((r) => setTimeout(r, 0))
    expect((out() as VNode).type).toBe(Inner)
  })

  test('a failure AFTER mount renders a child whose setup throws (so an ErrorBoundary catches it)', async () => {
    let reject!: (e: unknown) => void
    const Comp = lazy<Props>(() => new Promise((_r, rj) => (reject = rj)))
    const out = Comp({}) as () => VNodeChild
    reject(new Error('late'))
    await new Promise((r) => setTimeout(r, 0))
    const child = out() as VNode
    expect(() => (child.type as ComponentFn)(child.props)).toThrow('late')
  })

  test('resolves to the loaded component', async () => {
    const Inner: ComponentFn<{ name: string }> = (props) => h('span', null, props.name)
    const Comp = lazy(() => Promise.resolve({ default: Inner }))

    await Comp.preload()

    expect(Comp.__loading()).toBe(false)
    const result = render(Comp, { name: 'test' })
    expect(result).not.toBeNull()
    expect((result as VNode).type).toBe(Inner)
    expect((result as VNode).props).toEqual({ name: 'test' })
  })

  test('throws on import error', async () => {
    const Comp = lazy<Props>(() => Promise.reject(new Error('load failed')))

    await Comp.preload()

    expect(Comp.__loading()).toBe(false)
    expect(() => Comp({})).toThrow('load failed')
  })

  test('wraps non-Error rejection in Error', async () => {
    const Comp = lazy<Props>(() => Promise.reject('string-error'))

    await Comp.preload()

    expect(() => Comp({})).toThrow('string-error')
  })

  test('wraps numeric rejection in Error', async () => {
    const Comp = lazy<Props>(() => Promise.reject(404))

    await Comp.preload()

    expect(() => Comp({})).toThrow('404')
  })

  test('__loading is false after successful load', async () => {
    const Inner: ComponentFn = () => null
    const Comp = lazy(() => Promise.resolve({ default: Inner }))

    expect(Comp.__loading()).toBe(true)
    await new Promise((r) => setTimeout(r, 0))
    expect(Comp.__loading()).toBe(false)
  })

  test('__loading is false after failed load', async () => {
    const Comp = lazy<Props>(() => Promise.reject(new Error('fail')))

    expect(Comp.__loading()).toBe(true)
    await new Promise((r) => setTimeout(r, 0))
    expect(Comp.__loading()).toBe(false)
  })

  test('multiple calls after load return consistent results', async () => {
    const Inner: ComponentFn = () => h('div', null, 'content')
    const Comp = lazy(() => Promise.resolve({ default: Inner }))

    await Comp.preload()

    const result1 = render(Comp, {})
    const result2 = render(Comp, {})
    expect((result1 as VNode).type).toBe(Inner)
    expect((result2 as VNode).type).toBe(Inner)
  })

  test('passes props through to loaded component via h()', async () => {
    const Inner: ComponentFn<{ count: number }> = (props) => h('span', null, String(props.count))
    const Comp = lazy(() => Promise.resolve({ default: Inner }))

    await Comp.preload()

    const result = render(Comp, { count: 42 })
    expect((result as VNode).props).toEqual({ count: 42 })
  })

  test('__load exposes the settle promise — used by SSR wait-for and hydration deferral', async () => {
    const Inner: ComponentFn = () => h('i', null, 'in')
    const Comp = lazy(() => Promise.resolve({ default: Inner }))
    expect(typeof Comp.__load).toBe('function')
    // Never rejects — it resolves once the chunk has loaded OR FAILED (the
    // failure itself surfaces later, from the wrapper throwing on render).
    await expect(Comp.__load!()).resolves.toBeUndefined()
  })

  test('__load resolves even when the chunk failed to load', async () => {
    const Comp = lazy<Props>(() => Promise.reject(new Error('network error')))
    await expect(Comp.__load!()).resolves.toBeUndefined()
    // The failure is surfaced by the wrapper throwing on render, not by __load.
    expect(() => Comp({})).toThrow('network error')
  })

  test('__load returns the same settled promise across repeated calls', async () => {
    const Comp = lazy(() => Promise.resolve({ default: (() => null) as ComponentFn }))
    const first = Comp.__load!()
    expect(Comp.__load!()).toBe(first)
    await first
  })
})

const tick = () => new Promise((r) => setTimeout(r, 0))

// #5194 — the chunk is requested on first use, not when `lazy()` is called.
describe('lazy — the load starts on first use (#5194)', () => {
  const counted = () => {
    const calls = { n: 0 }
    const load = () => {
      calls.n++
      return Promise.resolve({ default: (() => h('i', null, 'in')) as ComponentFn })
    }

    return { calls, load }
  }

  test('defining a lazy loads nothing', async () => {
    const { calls, load } = counted()
    lazy(load)
    await tick()
    expect(calls.n).toBe(0)
  })

  test('the first render starts the load, once', async () => {
    const { calls, load } = counted()
    const Comp = lazy(load)
    const out = Comp({}) as () => VNodeChild
    Comp({})
    expect(calls.n).toBe(1)
    await tick()
    expect((out() as VNode).type).not.toBeNull()
    Comp({})
    expect(calls.n).toBe(1)
  })

  test.each(['__loading', '__load', 'preload'] as const)('%s starts the load, once', async (probe) => {
    const { calls, load } = counted()
    const Comp = lazy(load)
    const call = () => (probe === '__load' ? Comp.__load!() : probe === 'preload' ? Comp.preload() : Comp.__loading())
    call()
    call()
    expect(calls.n).toBe(1)
    // The probe answers for the load it started: still loading.
    expect(Comp.__loading()).toBe(true)
    await Comp.__load!()
    expect(Comp.__loading()).toBe(false)
    expect(calls.n).toBe(1)
  })

  test('a signal the loader reads is not tracked by whoever probed it', async () => {
    const { signal, effect } = await import('@pyreon/reactivity')
    const lang = signal('en')
    const Comp = lazy(() => {
      lang()
      return Promise.resolve({ default: (() => null) as ComponentFn })
    })
    let runs = 0
    const e = effect(() => {
      runs++
      Comp.__loading()
    })
    lang.set('cs')
    expect(runs).toBe(1)
    e.dispose()
  })
})

// #5194 — a failed load is retried once a render has reported the failure.
describe('lazy — a failed load is retried (#5194)', () => {
  const flaky = (failures: number) => {
    const calls = { n: 0 }
    const Inner: ComponentFn = () => h('i', null, 'in')
    const load = (): Promise<{ default: ComponentFn }> => {
      calls.n++
      return calls.n <= failures ? Promise.reject(new Error(`try ${calls.n}`)) : Promise.resolve({ default: Inner })
    }

    return { calls, load, Inner }
  }

  test('the render that meets the failure throws it; the next render loads again', async () => {
    const { calls, load, Inner } = flaky(1)
    const Comp = lazy(load)
    await Comp.preload()
    expect(() => Comp({})).toThrow('try 1')
    // A later render (an ErrorBoundary reset, a remount) retries.
    const out = Comp({}) as () => VNodeChild
    expect(calls.n).toBe(2)
    expect(out()).toBeNull()
    expect(Comp.__loading()).toBe(true)
    await Comp.__load!()
    expect((out() as VNode).type).toBe(Inner)
    expect(Comp.__loading()).toBe(false)
  })

  test('a failure nobody has reported yet is not retried by a probe', async () => {
    const { calls, load } = flaky(1)
    const Comp = lazy(load)
    const first = Comp.preload()
    await first
    // `__load` / `__loading` (the SSR and hydration probes) hand the failure to
    // the render that follows them instead of starting over.
    expect(Comp.__load!()).toBe(first)
    expect(Comp.__loading()).toBe(false)
    expect(calls.n).toBe(1)
    expect(() => Comp({})).toThrow('try 1')
  })

  test('a failure AFTER mount is reported by the accessor, and the next render retries', async () => {
    const { calls, load, Inner } = flaky(1)
    const Comp = lazy(load)
    const out = Comp({}) as () => VNodeChild
    await Comp.__load!()
    const child = out() as VNode
    expect(() => (child.type as ComponentFn)(child.props)).toThrow('try 1')
    const again = Comp({}) as () => VNodeChild
    expect(calls.n).toBe(2)
    await Comp.__load!()
    expect((again() as VNode).type).toBe(Inner)
  })

  test('a retry that fails again is reported again, then retried again', async () => {
    const { calls, load, Inner } = flaky(2)
    const Comp = lazy(load)
    await Comp.preload()
    expect(() => Comp({})).toThrow('try 1')
    Comp({})
    await Comp.__load!()
    expect(() => Comp({})).toThrow('try 2')
    const out = Comp({}) as () => VNodeChild
    await Comp.__load!()
    expect((out() as VNode).type).toBe(Inner)
    expect(calls.n).toBe(3)
  })

  test('a loader that throws synchronously fails the attempt and is retried', async () => {
    let calls = 0
    const Inner: ComponentFn = () => null
    const Comp = lazy(() => {
      calls++
      if (calls === 1) throw new Error('sync')
      return Promise.resolve({ default: Inner })
    })
    await Comp.preload()
    expect(() => Comp({})).toThrow('sync')
    const out = Comp({}) as () => VNodeChild
    await Comp.__load!()
    expect((out() as VNode).type).toBe(Inner)
  })

  test('the server shape: a request that failed throws, the next request retries', async () => {
    const { calls, load, Inner } = flaky(1)
    const Comp = lazy(load)
    // Request 1: the renderer waits for the chunk, then renders it.
    if (Comp.__loading()) await Comp.__load!()
    expect(() => Comp({})).toThrow('try 1')
    // Request 2: the probe retries and the renderer waits again.
    expect(Comp.__loading()).toBe(true)
    await Comp.__load!()
    expect((render(Comp, {}) as VNode).type).toBe(Inner)
    expect(calls.n).toBe(2)
  })
})

// #5458: several boundaries hold one lazy. A failure is told to each of them
// once, and being told is no reason to load.
describe('lazy: each boundary has its own view of a failed load (#5458)', () => {
  const setup = (failures = Number.POSITIVE_INFINITY) => {
    const calls = { n: 0 }
    const Comp = lazy((): Promise<{ default: ComponentFn }> => {
      calls.n++
      return calls.n <= failures ? Promise.reject(new Error(`try ${calls.n}`)) : Promise.resolve({ default: () => null })
    })

    return { calls, Comp, settled: () => Comp.__load!() }
  }
  /** The message a view's answer throws when it is rendered; otherwise the answer. */
  const said = (answer: VNode | true | null) => {
    if (answer === true || answer === null) return answer
    try {
      return (answer.type as ComponentFn)(answer.props)
    } catch (e) {
      return (e as Error).message
    }
  }

  test('every view that waited is told the failure, and none loads again', async () => {
    const { calls, Comp, settled } = setup()
    const views = [Comp.__view!(), Comp.__view!(), Comp.__view!()]
    expect(views.map((view) => said(view()))).toEqual([true, true, true])
    await settled()
    expect(views.map((view) => said(view()))).toEqual(['try 1', 'try 1', 'try 1'])
    expect(calls.n).toBe(1)
  })

  test('asked again after it was told, a view loads again, and the others hear how that went', async () => {
    const { calls, Comp, settled } = setup(2)
    const [a, b] = [Comp.__view!(), Comp.__view!()]
    a()
    b()
    await settled()
    a()
    b()
    expect(said(a())).toBe(true)
    // In flight, whoever asks waits for the same load.
    expect(said(b())).toBe(true)
    await settled()
    expect([said(a()), said(b())]).toEqual(['try 2', 'try 2'])
    expect(calls.n).toBe(2)
    a()
    await settled()
    expect([said(a()), said(b())]).toEqual([null, null])
    expect(calls.n).toBe(3)
  })

  test('a new view shows a failure nobody has shown, and loads again after one that was shown', async () => {
    const { calls, Comp, settled } = setup()
    await settled()
    expect(said(Comp.__view!()())).toBe('try 1')
    expect(calls.n).toBe(1)
    expect(said(Comp.__view!()())).toBe(true)
    expect(calls.n).toBe(2)
  })
})
