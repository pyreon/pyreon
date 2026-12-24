/**
 * What a Solid body starts, it starts once. Here the body runs again on every
 * update, and `createResource` without a source function sent a request in each
 * run, whose answer asked for the next one, without end (#5448). `from()` had
 * the same fault.
 */
import type { VNodeChild } from '@pyreon/core'
import { renderToString } from '@pyreon/runtime-server'
import { renderCounter, settle } from '@pyreon/test-utils/render-counter'
import {
  type Component,
  createResource,
  createSignal,
  from,
  hydrate,
  render,
  type Resource,
  type ResourceReturn,
  type Setter,
} from '../index'
import { jsx } from '../jsx-runtime'

type Fetcher = () => Promise<string>

const renders = renderCounter()
const requests = renderCounter()
let el: HTMLElement

const load: Fetcher = async () => {
  requests.hit()

  return `Ann ${requests.count()}`
}

const mounted = async (App: Component) => {
  const stop = render(() => jsx(App, {}), el)
  await settle()

  return stop
}

const hydrated = async (App: Component) => {
  el.innerHTML = await renderToString(jsx(App, {}))
  await settle()
  renders.reset()
  requests.reset()
  const stop = hydrate(() => jsx(App, {}), el)
  await settle()

  return stop
}

const starts: [string, typeof mounted][] = [
  ['mounted', mounted],
  ['hydrated', hydrated],
]

/** The usual page: a loading text, then the value. */
const show = (user: Resource<string>): VNodeChild =>
  jsx('p', { children: user.loading ? 'Loading' : user() })

beforeEach(() => {
  renders.reset()
  requests.reset()
  el = document.createElement('div')
  document.body.append(el)
})

afterEach(() => el.remove())

const forms: [string, () => ResourceReturn<string>][] = [
  ['(fetcher)', () => createResource(load)],
  ['(true, fetcher)', () => createResource(true, load)],
  ['(a value, fetcher)', () => createResource('u1' as never, load)],
  ['(a function, fetcher)', () => createResource(() => true, load)],
]

describe.each(starts)('createResource in a component, %s', (_name, start) => {
  it.each(forms)('%s sends one request', async (_form, create) => {
    await start(() => {
      renders.hit()
      const [user] = create()

      return show(user)
    })
    expect(requests.count()).toBe(1)
    expect(renders.count()).toBe(2)
    expect(el.textContent).toBe('Ann 1')
  })

  it('takes a fetcher that returns its value at once', async () => {
    await start(() => {
      renders.hit()
      const [user] = createResource(() => {
        requests.hit()

        return 'Ann'
      })

      return show(user)
    })
    expect(requests.count()).toBe(1)
    expect(renders.count()).toBe(1)
    expect(el.textContent).toBe('Ann')
  })

  it('stops after a request that failed', async () => {
    await start(() => {
      renders.hit()
      const [user] = createResource(async (): Promise<string> => {
        requests.hit()
        throw new Error('offline')
      })

      return jsx('p', { children: user.error ? user.error.message : 'Loading' })
    })
    expect(requests.count()).toBe(1)
    expect(el.textContent).toBe('offline')
  })
})

describe('createResource in a component, during a server render', () => {
  it.each(forms)('%s sends one request', async (_form, create) => {
    await renderToString(jsx(() => show(create()[0]), {}))
    expect(requests.count()).toBe(1)
  })

  it('has the value of a fetcher that returns it at once', async () => {
    const Page = () =>
      show(
        createResource(
          () => 'Ann',
          (name: string) => name,
        )[0],
      )

    expect(await renderToString(jsx(Page, {}))).toContain('<p>Ann</p>')
  })
})

describe('createResource in a component, on updates', () => {
  it('keeps its value and sends nothing when the component renders again', async () => {
    let setN!: Setter<number>
    await mounted(() => {
      renders.hit()
      const [n, set] = createSignal(0)
      setN = set
      const [user] = createResource(load)

      return jsx('p', { children: [`${n()} `, user.loading ? 'Loading' : user.latest] })
    })
    expect(el.textContent).toBe('0 Ann 1')
    setN(1)
    await settle()
    expect(requests.count()).toBe(1)
    expect(el.textContent).toBe('1 Ann 1')
  })

  it('is kept when a parent builds the component again', async () => {
    let setN!: Setter<number>
    const Child = () => {
      renders.hit()
      const [user] = createResource(load)

      return show(user)
    }
    await mounted(() => {
      const [n, set] = createSignal(0)
      setN = set

      return jsx('div', { children: [`${n()} `, jsx(Child, {})] })
    })
    setN(1)
    await settle()
    expect(requests.count()).toBe(1)
    expect(el.textContent).toBe('1 Ann 1')
  })

  it('sends another request for refetch() and none for mutate()', async () => {
    let actions!: ResourceReturn<string>[1]
    await mounted(() => {
      renders.hit()
      const [user, own] = createResource(load)
      actions = own

      return show(user)
    })
    actions.refetch()
    await settle()
    expect(requests.count()).toBe(2)
    expect(el.textContent).toBe('Ann 2')

    actions.mutate('Bob')
    await settle()
    expect(requests.count()).toBe(2)
    expect(el.textContent).toBe('Bob')
  })

  it('follows a source function until the component is removed', async () => {
    const [id, setId] = createSignal(1)
    const asked: number[] = []
    const stop = await mounted(() => {
      renders.hit()
      const [user] = createResource(id, async (which) => {
        asked.push(which)

        return `user ${which}`
      })

      return show(user)
    })
    setId(2)
    await settle()
    expect(el.textContent).toBe('user 2')

    stop()
    setId(3)
    await settle()
    expect(asked).toEqual([1, 2])
  })

  it('sends one request per source change, also when the fetcher writes a signal it reads', async () => {
    const [id, setId] = createSignal(1)
    const [n, setN] = createSignal(0)
    await mounted(() => {
      renders.hit()
      const [user] = createResource(id, async (which) => {
        requests.hit()
        setN(n() + 1)

        return `user ${which}`
      })

      return show(user)
    })
    expect(requests.count()).toBe(1)

    setId(2)
    await settle()
    expect(requests.count()).toBe(2)
    expect(el.textContent).toBe('user 2')
  })

  it.each<[string, (fetcher: Fetcher) => ResourceReturn<string>]>([
    ['without a source', (fetcher) => createResource(fetcher)],
    ['with a source function', (fetcher) => createResource(() => true, fetcher)],
  ])('sends nothing when a signal changes that only the fetcher reads, %s', async (_form, create) => {
    const [query, setQuery] = createSignal('a')
    let actions!: ResourceReturn<string>[1]
    await mounted(() => {
      renders.hit()
      const [user, own] = create(async () => {
        requests.hit()

        return `found ${query()}`
      })
      actions = own

      return show(user)
    })
    setQuery('b')
    await settle()
    expect(requests.count()).toBe(1)
    expect(el.textContent).toBe('found a')

    actions.refetch()
    await settle()
    expect(requests.count()).toBe(2)
    expect(el.textContent).toBe('found b')
  })

  it('sends one request outside a component, read in a function child', async () => {
    const [user] = createResource(load)
    await mounted(() => jsx('p', { children: () => (user.loading ? 'Loading' : user()) }))
    expect(requests.count()).toBe(1)
    expect(el.textContent).toBe('Ann 1')
  })

  it('renders nothing for an answer that comes after the removal', async () => {
    let answer!: (value: string) => void
    const stop = await mounted(() => {
      renders.hit()
      const [user] = createResource(() => new Promise<string>((resolve) => (answer = resolve)))

      return show(user)
    })
    stop()
    answer('late')
    await settle()
    expect(renders.count()).toBe(1)
    expect(el.textContent).toBe('')
  })
})

describe.each(starts)('from() in a component, %s', (_name, start) => {
  it('starts its producer once and ends it on removal', async () => {
    let send!: (value: number) => void
    let starting = 0
    let ending = 0
    const stop = await start(() => {
      renders.hit()
      const n = from<number>((set) => {
        starting++
        send = set
        set(1)

        return () => {
          ending++
        }
      })

      return jsx('p', { children: `n ${n()}` })
    })
    expect(renders.count()).toBe(1)
    expect(el.textContent).toBe('n 1')

    const before = { starting, ending }
    send(2)
    await settle()
    expect(el.textContent).toBe('n 2')
    expect({ starting, ending }).toEqual(before)

    stop()
    await settle()
    expect(ending).toBe(before.ending + 1)
  })

  it('subscribes to an observable once', async () => {
    const observers = new Set<(value: number) => void>()
    const stop = await start(() => {
      renders.hit()
      const n = from<number>({
        subscribe(observer) {
          observers.add(observer)
          observer(1)

          return { unsubscribe: () => observers.delete(observer) }
        },
      })

      return jsx('p', { children: `n ${n()}` })
    })
    const before = observers.size
    for (const observer of observers) observer(2)
    await settle()
    expect(el.textContent).toBe('n 2')
    expect(observers.size).toBe(before)

    stop()
    await settle()
    expect(observers.size).toBe(before - 1)
  })
})
