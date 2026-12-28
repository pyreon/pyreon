/** Small parts of the API: the same steps on solid-js 1.9.21 and on this layer. */
import * as Solid from 'solid-js/dist/solid.js'
import * as Layer from '../index'

type Api = Pick<
  typeof Solid,
  | 'createMemo'
  | 'createRenderEffect'
  | 'createResource'
  | 'createRoot'
  | 'createSignal'
  | 'equalFn'
  | 'getListener'
  | 'startTransition'
  | 'untrack'
  | 'useTransition'
>

describe.each<[string, Api]>([
  ['solid-js', Solid],
  ['this layer', Layer as unknown as Api],
])('on %s', (_name, api) => {
  let end = () => {}
  afterEach(() => end())
  const root = <T>(make: () => T): T =>
    api.createRoot((dispose) => {
      end = dispose

      return make()
    })

  it.each<[string, { equals?: false | ((a: number, b: number) => boolean) } | undefined, number[]]>([
    ['by itself', undefined, [10, 20, 21]],
    ['`equals`', { equals: (a, b) => Math.abs(a - b) < 5 }, [10, 20]],
    ['`equals: false`', { equals: false }, [10, 20, 20, 21]],
  ])('a memo tells its readers of a new value: %s', (_case, options, expected) => {
    const seen: number[] = []
    const previous: (number | undefined)[] = []
    const set = root(() => {
      const [value, set] = api.createSignal(10, { equals: false })
      const memo = api.createMemo<number | undefined>(
        (last) => {
          previous.push(last)

          return value()
        },
        undefined,
        options as { equals: false },
      )
      api.createRenderEffect(() => seen.push(memo() as number))

      return set
    })
    for (const next of [20, 20, 21]) set(next)
    expect(seen).toEqual(expected)
    // What `equals` calls the same leaves the old value, which the next run gets
    expect(previous.at(-1)).toBe(20)
    set(24)
    expect(previous.at(-1)).toBe(options && options.equals !== false ? 20 : 21)
  })

  it('equalFn() compares as signals do', () => {
    expect([api.equalFn(1, 1), api.equalFn<unknown>(1, '1'), api.equalFn(Number.NaN, Number.NaN)]).toEqual([true, false, false])
  })

  it('getListener() is there where something follows', () => {
    const seen: boolean[] = []
    const ask = () => void seen.push(api.getListener() !== null)
    ask()
    root(() => {
      ask()
      api.createRenderEffect(() => {
        ask()
        api.untrack(ask)
      })
    })
    expect(seen).toEqual([false, false, true, false])
  })

  it.each<[string, () => (fn: () => void) => Promise<void>]>([
    ['startTransition()', () => api.startTransition],
    ['the function of useTransition()', () => api.useTransition()[1]],
  ])('%s returns a promise for its end', async (_case, starter) => {
    const start = starter()
    let ran = false
    await start(() => {
      ran = true
    })
    expect(ran).toBe(true)
    await expect(
      start(() => {
        throw new Error('no')
      }),
    ).rejects.toThrow('no')
  })
})

it('startTransition() waits for the requests that it caused', async () => {
  const { createResource, createRoot, createSignal, startTransition } = Layer
  const answers: ((value: string) => void)[] = []
  const { data, setId, end } = createRoot((end) => {
    const [id, setId] = createSignal(1)
    const [data] = createResource(id, () => new Promise<string>((resolve) => void answers.push(resolve)))

    return { data, setId, end }
  })
  answers[0]?.('first')
  await Promise.resolve()
  let isOver = false
  const over = startTransition(() => void setId(2)).then(() => {
    isOver = true
  })
  await new Promise((resolve) => setTimeout(resolve, 2))
  expect([isOver, data.state, data()]).toEqual([false, 'refreshing', 'first'])
  answers[1]?.('second')
  await over
  expect(data()).toBe('second')
  end()
})
