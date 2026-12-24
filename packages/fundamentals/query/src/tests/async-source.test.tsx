/**
 * Query results as the source of `<Async>`: the states a reader sees with real
 * observers, and `useQueries` as one source over all its queries.
 */
import { Async, For } from '@pyreon/core'
import type { ComponentFn } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { QueryClient } from '@tanstack/query-core'
import { describe, expect, it } from 'vitest'
import { QueryClientProvider, useInfiniteQuery, useMutation, useQueries, useQuery } from '../index'

interface Todo {
  id: number
  title: string
}

const makeClient = () => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
const settle = (ms = 10) => new Promise((r) => setTimeout(r, ms))

function show(client: QueryClient, View: ComponentFn) {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const unmount = mount(
    <QueryClientProvider client={client}>
      <View />
    </QueryClientProvider>,
    el,
  )

  return {
    el,
    done: () => {
      unmount()
      el.remove()
    },
  }
}

describe('<Async of={useQuery(…)}>', () => {
  it('pending, data, a reload with new data, a failed reload, an empty list', async () => {
    const client = makeClient()
    let answer: () => Promise<Todo[]> = async () => [{ id: 1, title: 'one' }]
    const { el, done } = show(client, () => {
      const todos = useQuery(() => ({ queryKey: ['todos'], queryFn: () => answer() }))

      return (
        <Async of={todos} pending="loading" error={() => 'failed'} empty="none">
          {(rows) => (
            <ul>
              <For each={rows} by={(t) => t.id}>
                {(t) => (
                  <li>
                    {t.title}
                    <input />
                  </li>
                )}
              </For>
            </ul>
          )}
        </Async>
      )
    })
    expect(el.textContent).toBe('loading')
    await settle()
    expect(el.textContent).toBe('one')

    const row = el.querySelector('li')
    el.querySelector('input')!.value = 'typed'
    answer = async () => [
      { id: 1, title: 'one' },
      { id: 2, title: 'two' },
    ]
    await client.invalidateQueries({ queryKey: ['todos'] })
    expect(el.textContent).toBe('onetwo')
    expect(el.querySelector('li')).toBe(row)
    expect(el.querySelector('input')!.value).toBe('typed')

    answer = async () => {
      throw new Error('offline')
    }
    await client.invalidateQueries({ queryKey: ['todos'] })
    expect(client.getQueryState(['todos'])?.status).toBe('error')
    expect(el.textContent).toBe('onetwo')
    expect(el.querySelector('li')).toBe(row)

    answer = async () => []
    await client.invalidateQueries({ queryKey: ['todos'] })
    expect(el.textContent).toBe('none')
    done()
  })

  it('a first load that fails, and trying again', async () => {
    const client = makeClient()
    let fail = true
    const { el, done } = show(client, () => {
      const todos = useQuery(() => ({
        queryKey: ['retry'],
        queryFn: async () => {
          if (fail) throw new Error('offline')

          return 'loaded'
        },
      }))

      return (
        <Async
          of={todos}
          pending="loading"
          error={(e) => <button onClick={() => void todos.refetch()}>{(e as Error).message}</button>}
        >
          {(text) => <p>{text()}</p>}
        </Async>
      )
    })
    await settle()
    expect(el.textContent).toBe('offline')

    fail = false
    el.querySelector('button')!.click()
    await settle()
    expect(el.querySelector('p')?.textContent).toBe('loaded')
    done()
  })
})

describe('the accessors of a source', () => {
  it('`pending` is the signal of `isPending`, on every hook', () => {
    const never = () => new Promise<never>(() => {})
    let results: { pending: unknown; isPending: unknown }[] = []
    const { done } = show(makeClient(), () => {
      results = [
        useQuery(() => ({ queryKey: ['q'], queryFn: never })),
        useInfiniteQuery(() => ({ queryKey: ['p'], queryFn: never, initialPageParam: 0, getNextPageParam: () => null })),
        useMutation({ mutationFn: never }),
      ]

      return null
    })
    expect(results).toHaveLength(3)
    for (const { pending, isPending } of results) expect(pending).toBe(isPending)
    expect(results.map(({ pending }) => (pending as () => boolean)())).toEqual([true, true, false])
    done()
  })

  it('a failure without a reason still reads as an error, never as "nothing there"', async () => {
    let query!: ReturnType<typeof useQuery>
    let results!: ReturnType<typeof useQueries>
    const { el, done } = show(makeClient(), () => {
      const options = { queryKey: ['no-reason'], queryFn: () => Promise.reject() }
      query = useQuery(() => options)
      results = useQueries(() => [options])

      return (
        <Async of={query} empty="none" error={() => 'failed'}>
          {() => 'content'}
        </Async>
      )
    })
    await settle()
    expect(query.isError()).toBe(true)
    expect(query.error()).toBeInstanceOf(Error)
    expect(results.error()).toBeInstanceOf(Error)
    expect(el.textContent).toBe('failed')
    done()
  })
})

describe('useQueries — one source over all queries', () => {
  it('has data once every query has it, then follows each reload', async () => {
    const client = makeClient()
    const waiting = Promise.withResolvers<string>()
    let results!: ReturnType<typeof useQueries>
    const { el, done } = show(client, () => {
      results = useQueries(() => [
        { queryKey: ['a'], queryFn: async () => 'A' },
        { queryKey: ['b'], queryFn: () => waiting.promise },
      ])

      return (
        <Async of={results} pending="loading">
          {(all) => <p>{() => all().join('+')}</p>}
        </Async>
      )
    })
    await settle()
    // One of two has answered: no array with a hole.
    expect(results()[0]?.data).toBe('A')
    expect(results.data()).toBeUndefined()
    expect(results.pending()).toBe(true)
    expect(el.textContent).toBe('loading')

    waiting.resolve('B')
    await settle()
    expect(results.data()).toEqual(['A', 'B'])
    expect(results.pending()).toBe(false)
    expect(results.error()).toBeUndefined()

    const content = el.querySelector('p')
    client.setQueryData(['a'], 'A2')
    expect(el.textContent).toBe('A2+B')
    expect(el.querySelector('p')).toBe(content)
    done()
  })

  it('follows the queries: more of them, and none', async () => {
    const client = makeClient()
    const ids = signal([1])
    let results!: ReturnType<typeof useQueries>
    const { done } = show(client, () => {
      results = useQueries(() => ids().map((id) => ({ queryKey: ['item', id], queryFn: async () => `item-${id}` })))

      return null
    })
    await settle()
    expect(results.data()).toEqual(['item-1'])

    ids.set([1, 2])
    expect(results.data()).toBeUndefined()
    await settle()
    expect(results.data()).toEqual(['item-1', 'item-2'])

    ids.set([])
    expect(results.data()).toEqual([])
    done()
  })

  it('the error is about the queries that miss data, then about the last reloads', async () => {
    const client = makeClient()
    const waiting = Promise.withResolvers<string>()
    client.setQueryData(['cached'], 'old')
    let results!: ReturnType<typeof useQueries>
    const { el, done } = show(client, () => {
      results = useQueries(() => [
        {
          queryKey: ['cached'],
          queryFn: async () => {
            throw new Error('reload failed')
          },
        },
        { queryKey: ['first'], queryFn: () => waiting.promise },
      ])

      return (
        <Async of={results} pending="loading" error={(e) => (e as Error).message}>
          {(all) => <p>{() => all().join('+')}</p>}
        </Async>
      )
    })
    await settle()
    // The failed reload keeps its old data, so the reader still waits for the other one.
    expect(results()[0]?.isError).toBe(true)
    expect(results.error()).toBeUndefined()
    expect(el.textContent).toBe('loading')

    waiting.reject(new Error('first load failed'))
    await settle()
    expect(el.textContent).toBe('first load failed')

    client.setQueryData(['first'], 'new')
    expect(el.textContent).toBe('old+new')
    expect((results.error() as Error).message).toBe('reload failed')
    done()
  })

  it('a refetch that brings nothing new returns the same array', async () => {
    const client = makeClient()
    let results!: ReturnType<typeof useQueries>
    const { done } = show(client, () => {
      results = useQueries(() => [{ queryKey: ['same'], queryFn: async () => ({ id: 1 }) }])

      return null
    })
    await settle()
    const before = results.data()
    await client.invalidateQueries({ queryKey: ['same'] })
    expect(results.data()).toBe(before)
    done()
  })
})
