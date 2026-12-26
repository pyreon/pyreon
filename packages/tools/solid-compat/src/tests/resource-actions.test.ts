/** `createResource`: what the fetcher gets and what its actions return, on solid-js 1.9.21 and on this layer. */
import * as Solid from 'solid-js/dist/solid.js'
import * as Layer from '../index'
import { jsx } from '../jsx-runtime'

type Api = Pick<typeof Solid, 'createResource' | 'createRoot' | 'createSignal' | 'onCleanup'>

const later = () => new Promise<void>((resolve) => setTimeout(resolve, 2))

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

  it('refetch() tells the fetcher what it was called with, and resolves with the answer', async () => {
    const got: unknown[] = []
    const [, { refetch }] = root(() =>
      api.createResource<number, string | boolean>(async (source, info) => {
        got.push([source, info.value, info.refetching])

        return got.length
      }),
    )
    await later()
    expect(await refetch('why')).toBe(2)
    expect(await refetch()).toBe(3)
    expect(await refetch(false)).toBe(4)
    expect(got).toEqual([
      [true, undefined, false],
      [true, 1, 'why'],
      [true, 2, true],
      [true, 3, false],
    ])
  })

  it('sends one request for calls right after each other', async () => {
    let count = 0
    const [data, { refetch }] = root(() => api.createResource(async () => ++count))
    expect(refetch()).toBeUndefined()
    await later()
    const [first, second] = [refetch(), refetch()]
    expect([await first, second, count, data()]).toEqual([2, undefined, 2, 2])
  })

  it('resolves also with an answer that came too late to count', async () => {
    const answers: ((value: string) => void)[] = []
    const [data, { refetch }] = root(() =>
      api.createResource(() => new Promise<string>((resolve) => void answers.push(resolve))),
    )
    answers[0]?.('first')
    await later()
    const slow = refetch()
    await later()
    const quick = refetch()
    answers[2]?.('quick')
    answers[1]?.('slow')
    expect([await quick, await slow, data()]).toEqual(['quick', 'slow', 'quick'])
  })

  it('returns an answer that is there at once, and nothing for a failure', async () => {
    let mode: 'value' | 'throw' | 'reject' = 'value'
    const [data, { refetch, mutate }] = root(() =>
      api.createResource<string>(() => {
        if (mode === 'throw') throw new Error('thrown')

        return mode === 'value' ? 'now' : Promise.reject(new Error('rejected'))
      }),
    )
    expect([refetch(), data()]).toEqual(['now', 'now'])
    expect([mutate('mine'), data(), mutate((value) => `${value}!`), data()]).toEqual(['mine', 'mine', 'mine!', 'mine!'])
    mode = 'throw'
    expect([refetch(), data.state, data.error?.message]).toEqual([undefined, 'errored', 'thrown'])
    mode = 'reject'
    expect([await refetch(), data.state, data.error?.message]).toEqual([undefined, 'errored', 'rejected'])
  })

  it('the source asks with `false`, and nothing to ask for sends nothing', async () => {
    const got: unknown[] = []
    const { resource, setId } = root(() => {
      const [id, setId] = api.createSignal<number | null>(1)

      return {
        setId,
        resource: api.createResource(id, async (id: number, { refetching }) => {
          got.push([id, refetching])

          return id * 10
        }),
      }
    })
    const [data, { refetch }] = resource
    await later()
    setId(2)
    expect(refetch()).toBeUndefined()
    await later()
    expect([got, data()]).toEqual([[[1, false], [2, false]], 20])
    setId(null)
    expect([refetch('again'), data.state, data()]).toEqual([undefined, 'ready', 20])
    expect(got).toHaveLength(2)
  })

  it('a cleanup in the fetcher runs when the source changes, and at the end', async () => {
    const ended: string[] = []
    const { resource, setId } = root(() => {
      const [id, setId] = api.createSignal(1)

      return {
        setId,
        resource: api.createResource(id, async (id, { refetching }) => {
          api.onCleanup(() => ended.push(`${id} ${refetching}`))
        }),
      }
    })
    await later()
    await resource[1].refetch()
    expect(ended).toEqual([])
    setId(2)
    expect(ended.sort()).toEqual(['1 false', '1 true'])
    await later()
    await resource[1].refetch()
    ended.length = 0
    end()
    expect(ended.sort()).toEqual(['2 false', '2 true'])
  })
})

it('the fetcher reads the context of its component for each request', async () => {
  const { createContext, createResource, render, useContext } = Layer
  const Lang = createContext('none')
  const got: string[] = []
  let refetch!: () => unknown
  const Page = () => {
    const [data, actions] = createResource(async () => got.push(useContext(Lang)))
    refetch = actions.refetch

    return jsx('p', { children: String(data.latest) })
  }
  const page = document.createElement('div')
  const remove = render(() => jsx(Lang.Provider, { value: 'cs', children: jsx(Page, {}) }), page)
  await later()
  await refetch()
  expect(got).toEqual(['cs', 'cs'])
  remove()
})

it('the types follow `initialValue`, and what the source can be', () => {
  const { createResource, createRoot } = Layer
  createRoot((dispose) => {
    const [list] = createResource(async () => ['a'], { initialValue: [] })
    expect(list().length + list.latest.length).toBe(0)
    const [user, { refetch }] = createResource(
      () => 7 as number | null,
      (id) => ({ id: id.toFixed() }),
    )
    // @ts-expect-error — there may be no user yet
    expect(user().id).toBe('7')
    expect(refetch()).toEqual({ id: '7' })
    const [upper] = createResource('key', (key) => key.toUpperCase())
    expect(upper()?.length).toBe(3)
    dispose()
  })
})
