/** @jsxImportSource @pyreon/solid-compat */
/** `observable` and `from`: the same steps on solid-js 1.9.21 and on this layer. */
import { settle } from '@pyreon/test-utils/render-counter'
import * as Solid from 'solid-js/dist/solid.js'
import * as Layer from '../index'
import { jsx } from '../jsx-runtime'

type Api = Pick<
  typeof Solid,
  'createEffect' | 'createRoot' | 'createSignal' | 'from' | 'observable' | 'onCleanup'
>

type Next = (value: number) => void

describe.each<[string, Api]>([
  ['solid-js', Solid],
  ['this layer', Layer as unknown as Api],
])('on %s', (_name, api) => {
  let end = () => {}
  afterEach(() => end())
  const root = <T,>(make: () => T): T =>
    api.createRoot((dispose) => {
      end = dispose

      return make()
    })

  it.each<[string, (next: Next) => Next | { next: Next }]>([
    ['a function', (next) => next],
    ['an object', (next) => ({ next })],
  ])('observable: subscribes %s until it is told to stop', (_kind, observer) => {
    const got: number[] = []
    const [n, setN] = api.createSignal(1)
    const values = api.observable(n)
    const subscription = values.subscribe(observer((value) => got.push(value)))
    const all: number[] = []
    values.subscribe({ next: (value) => all.push(value) })
    setN(2)
    subscription.unsubscribe()
    setN(3)
    expect([got, all]).toEqual([[1, 2], [1, 2, 3]])
  })

  it('observable: calls `next` on its object, and follows nothing that it reads', () => {
    const [n, setN] = api.createSignal(1)
    const [other, setOther] = api.createSignal(10)
    const observer = {
      got: [] as number[],
      next(value: number) {
        this.got.push(value + other())
      },
    }
    api.observable(n).subscribe(observer)
    setOther(20)
    setN(2)
    expect(observer.got).toEqual([11, 22])
  })

  it('observable: takes an object without `next`, and nothing that is no observer', () => {
    const values = api.observable(() => 1)
    expect(() => values.subscribe({}).unsubscribe()).not.toThrow()
    for (const none of [null, undefined, 1, 'next']) {
      expect(() => values.subscribe(none as never)).toThrow(TypeError)
    }
  })

  it('observable: ends with the root or the effect that subscribed', () => {
    const got: string[] = []
    const [n, setN] = api.createSignal(1)
    const [again, setAgain] = api.createSignal(0)
    root(() => {
      api.observable(n).subscribe((value) => got.push(`root ${value}`))
      api.createEffect(() => {
        const run = again()
        api.observable(n).subscribe((value) => got.push(`effect ${run} ${value}`))
      })
    })
    setAgain(1)
    got.length = 0
    setN(2)
    expect(got.sort()).toEqual(['effect 1 2', 'root 2'])
    end()
    got.length = 0
    setN(3)
    expect(got).toEqual([])
  })

  it('observable: other libraries find it', () => {
    const values = api.observable(() => 1)
    const name = (Symbol.observable ?? '@@observable') as never
    expect((values[name] as () => unknown)()).toBe(values)
  })

  it('from: takes a function that returns its end, and a first value', () => {
    const ended = vi.fn()
    let set!: (value: (previous: number) => number) => number
    const value = root(() =>
      api.from<number>((setter) => {
        set = setter

        return ended
      }, 7),
    )
    expect(value()).toBe(7)
    set((previous) => previous + 1)
    expect(value()).toBe(8)
    end()
    expect(ended).toHaveBeenCalledTimes(1)
  })

  it.each<[string, (stop: () => void) => (() => void) | { unsubscribe: () => void }]>([
    ['rxjs', (stop) => ({ unsubscribe: stop })],
    ['svelte/store', (stop) => stop],
  ])('from: subscribes a function as %s takes it, and ends it', (_library, subscription) => {
    const ended = vi.fn()
    let next!: (value: unknown) => void
    const value = root(() =>
      api.from<unknown>({
        subscribe(observer) {
          next = observer

          return subscription(ended)
        },
      }),
    )
    expect(value()).toBeUndefined()
    const show = () => 'a function is a value too'
    next(show)
    expect(value()).toBe(show)
    end()
    expect(ended).toHaveBeenCalledTimes(1)
  })

  it('from: the same object again is news', () => {
    const list: number[] = []
    let next!: (value: number[]) => void
    const lengths: (number | undefined)[] = []
    root(() => {
      const value = api.from<number[]>({ subscribe: (observer) => ((next = observer), () => {}) })
      api.createEffect(() => lengths.push(value()?.length))
    })
    next(list)
    list.push(1)
    next(list)
    expect(lengths).toEqual([undefined, 0, 1])
  })
})

it('a component subscribes once, however often it renders, until it is removed', async () => {
  const { createSignal, observable, render } = Layer
  const [outside, setOutside] = createSignal(1)
  const got: number[] = []
  let again!: (n: number) => void
  const Page = () => {
    const [n, setN] = createSignal(0)
    again = setN
    observable(outside).subscribe((value) => got.push(value))

    return <p>{String(n())}</p>
  }
  const page = document.createElement('div')
  const remove = render(() => <Page />, page)
  for (const n of [1, 2]) {
    again(n)
    await settle()
  }
  expect(page.textContent).toBe('2')
  setOutside(2)
  expect(got).toEqual([1, 2])
  remove()
  setOutside(3)
  expect(got).toEqual([1, 2])
})
