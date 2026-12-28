/** @jsxImportSource @pyreon/solid-compat */
/** `createSelector` and `createReaction`: the same steps on solid-js 1.9.21 and on this layer. */
import { signal } from '@pyreon/reactivity'
import { _hasSubscribers } from '@pyreon/reactivity/internal'
import { settle } from '@pyreon/test-utils/render-counter'
import * as Solid from 'solid-js/dist/solid.js'
import * as Layer from '../index'
import { jsx } from '../jsx-runtime'

type Api = Pick<typeof Solid, 'createReaction' | 'createRenderEffect' | 'createRoot' | 'createSelector' | 'createSignal'>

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

  it.each<[string, ((key: number, value: number) => boolean) | undefined, string[], string[]]>([
    ['the same value', undefined, ['1 false', '2 false', '3 true'], ['1 true', '3 false']],
    ['a comparison of its own', (key, value) => key < value, ['1 true', '2 true', '3 false'], ['1 false', '2 false']],
  ])('a selector runs only the readers whose answer changes: %s', (_case, matches, first, then) => {
    const log: string[] = []
    const setValue = root(() => {
      const [value, setValue] = api.createSignal(3)
      const is = matches ? api.createSelector(value, matches) : api.createSelector(value)
      for (const key of [1, 2, 3]) api.createRenderEffect(() => log.push(`${key} ${is(key)}`))

      return setValue
    })
    expect(log).toEqual(first)
    log.length = 0
    setValue(1)
    expect(log.sort()).toEqual(then)
  })

  it('a selector answers without a reader too, and compares a key with another kind of value', () => {
    const { is, setChosen } = root(() => {
      const [chosen, setChosen] = api.createSignal(new Set(['a']))

      return { setChosen, is: api.createSelector(chosen, (key: string, all) => all.has(key)) }
    })
    expect(['a', 'b'].map((key) => is(key))).toEqual([true, false])
    setChosen(new Set(['b']))
    expect(['a', 'b'].map((key) => is(key))).toEqual([false, true])
  })

  it('a reaction hears of one change, and of the next one when it tracks again', () => {
    const log: string[] = []
    let again = false
    const { setValue, track, read } = root(() => {
      const [value, setValue] = api.createSignal(0)
      const read = (name: string) => () => void log.push(`${name} ${value()}`)
      const track: (tracking: () => void) => void = api.createReaction(() => {
        log.push('changed')
        if (again) track(read('from inside'))
      })

      return { setValue, track, read }
    })
    track(read('first'))
    track(read('instead'))
    setValue(1)
    setValue(2)
    expect(log).toEqual(['first 0', 'instead 0', 'changed'])
    log.length = 0
    again = true
    track(read('later'))
    setValue(3)
    setValue(4)
    expect(log).toEqual(['later 2', 'changed', 'from inside 3', 'changed', 'from inside 4'])
    end()
    setValue(5)
    expect(log).toHaveLength(5)
  })
})

it('in a component both are made once and end with it', async () => {
  const { createReaction, createSelector, createSignal, render } = Layer
  const source = signal(1)
  const log: string[] = []
  let again!: (n: number) => void
  const Page = () => {
    const [n, setN] = createSignal(0)
    again = setN
    const is = createSelector(() => source())
    const isBelow = createSelector(() => source(), (key: number, value) => key < value)
    createReaction(() => log.push('changed'))(() => void source())

    return <p>{`${n()} ${is(2)} ${isBelow(1)}`}</p>
  }
  const page = document.createElement('div')
  const remove = render(() => <Page />, page)
  again(1)
  await settle()
  source.set(2)
  again(2)
  await settle()
  source.set(3)
  again(3)
  await settle()
  expect(page.textContent).toBe('3 false true')
  expect(log).toEqual(['changed'])
  remove()
  expect(_hasSubscribers(source)).toBe(false)
})

it('a selector forgets the keys that nobody reads any more', () => {
  const { createRoot, createSelector } = Layer
  createRoot((end) => {
    const keys = new Set<number>()
    const is = createSelector(
      () => 0,
      (key: number) => {
        keys.add(key)

        return false
      },
    )
    const read = (from: number) =>
      createRoot((dispose) => {
        for (let key = from; key < from + 600; key++) Layer.createRenderEffect(() => void is(key))
        dispose()
      })
    for (const from of [0, 600, 1200]) read(from)
    keys.clear()
    // Asked again for a key that it has forgotten, and it answers a key it knows without asking
    Layer.createRenderEffect(() => void is(5))
    expect([...keys]).toEqual([5])
    end()
  })
})
