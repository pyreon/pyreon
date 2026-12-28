/** `mapArray` and `indexArray`: the same steps on solid-js 1.9.21 and on this layer. */
import * as Solid from 'solid-js/dist/solid.js'
import * as Layer from '../index'

type Api = Pick<
  typeof Solid,
  'createMemo' | 'createRenderEffect' | 'createRoot' | 'createSignal' | 'indexArray' | 'mapArray' | 'onCleanup'
>

type List = readonly string[] | undefined | null | false

describe.each<[string, Api]>([
  ['solid-js', Solid],
  ['this layer', Layer as unknown as Api],
])('on %s', (_name, api) => {
  let end = () => {}
  afterEach(() => end())

  /** `make` in a root, and what sets its list. */
  function start<R>(first: List, make: (list: () => List) => () => R) {
    return api.createRoot((dispose) => {
      end = dispose
      const [list, set] = api.createSignal<List>(first)

      return { read: api.createMemo(make(list)), set: (next: List) => void set(() => next) }
    })
  }

  it.each([undefined, null, false] as const)('%o is an empty list', (none) => {
    const mapped = start(none, (list) => api.mapArray(list, (item) => item))
    expect(mapped.read()).toEqual([])
    mapped.set(['a'])
    expect(mapped.read()).toEqual(['a'])
    mapped.set(none)
    expect(mapped.read()).toEqual([])

    const byPlace = start(none, (list) => api.indexArray(list, (item) => item))
    expect(byPlace.read()).toEqual([])
    byPlace.set(['a'])
    expect(byPlace.read().map((item) => item())).toEqual(['a'])
    byPlace.set(none)
    expect(byPlace.read()).toEqual([])
  })

  it.each(['mapArray', 'indexArray'] as const)('%s makes the fallback for each empty list, and ends it', (name) => {
    const log: string[] = []
    let made = 0
    const fallback = () => {
      const id = `none ${++made}`
      api.onCleanup(() => log.push(`end ${id}`))

      return id
    }
    const { read, set } = start([], (list) =>
      name === 'mapArray'
        ? api.mapArray(list, (item) => item, { fallback })
        : api.indexArray(list, (_item, at) => `row ${at}`, { fallback }),
    )
    expect(read()).toEqual(['none 1'])
    set([])
    expect([read(), log]).toEqual([['none 2'], ['end none 1']])
    set(['a', 'b'])
    expect(read()).toEqual(name === 'mapArray' ? ['a', 'b'] : ['row 0', 'row 1'])
    expect(log).toEqual(['end none 1', 'end none 2'])
    set(null)
    expect(read()).toEqual(['none 3'])
    end()
    expect(log.at(-1)).toBe('end none 3')
  })

  it('indexArray keeps an entry for each place and changes its item', () => {
    const log: string[] = []
    const { read, set } = start(['a', 'b'], (list) =>
      api.indexArray(list, (item, at) => {
        log.push(`make ${at}`)
        api.onCleanup(() => log.push(`end ${at}`))
        api.createRenderEffect(() => log.push(`${at} is ${item()}`))
        const loud = api.createMemo(() => item()?.toUpperCase())

        return () => `${at}${loud()}`
      }),
    )
    const show = () => read().map((entry) => entry())
    const [first, second] = read()
    expect(show()).toEqual(['0A', '1B'])
    expect(log.sort()).toEqual(['0 is a', '1 is b', 'make 0', 'make 1'])

    log.length = 0
    set(['c', 'b', 'd'])
    expect(show()).toEqual(['0C', '1B', '2D'])
    expect([read()[0] === first, read()[1] === second]).toEqual([true, true])
    expect(log.sort()).toEqual(['0 is c', '2 is d', 'make 2'])

    log.length = 0
    set(['c'])
    expect(show()).toEqual(['0C'])
    expect(log.sort()).toEqual(['end 1', 'end 2'])

    log.length = 0
    set(['c', 'e'])
    expect(show()).toEqual(['0C', '1E'])
    expect(log).toEqual(['make 1', '1 is e'])
    end()
    expect(log.slice(2).sort()).toEqual(['end 0', 'end 1'])
  })
})

describe('an entry of indexArray that reads its item itself', () => {
  it('is made again when that item changes, and only it', () => {
    const { createRoot, createSignal, indexArray, onCleanup } = Layer
    const log: string[] = []
    const [list, set] = createSignal(['a', 'b'])
    const [mark, setMark] = createSignal('')
    const { read, dispose } = createRoot((dispose) => ({
      dispose,
      read: indexArray(list, (item, at) => {
        const text = `${at}${item()}${mark()}`
        log.push(text)
        onCleanup(() => log.push(`end ${text}`))

        return text
      }),
    }))
    expect(read()).toEqual(['0a', '1b'])
    log.length = 0
    set(['a', 'c'])
    expect(read()).toEqual(['0a', '1c'])
    expect(log).toEqual(['end 1b', '1c'])
    setMark('!')
    expect(read()).toEqual(['0a!', '1c!'])
    log.length = 0
    dispose()
    expect(log.sort()).toEqual(['end 0a!', 'end 1c!'])
  })
})
