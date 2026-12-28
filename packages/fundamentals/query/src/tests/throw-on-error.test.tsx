/** `throwOnError`: a request that failed is shown by the nearest error boundary, as if the component had thrown it. */
import { ErrorBoundary, h, type VNodeChild } from '@pyreon/core'
import { setErrorHandler, signal } from '@pyreon/reactivity'
import { NotFoundBoundary, notFound } from '@pyreon/router'
import { mount } from '@pyreon/runtime-dom'
import { QueryClient } from '@tanstack/query-core'
import { QueryClientProvider, useInfiniteQuery, useMutation, type UseMutationResult, useQueries, useQuery, type UseQueryResult } from '../index'

type ThrowOnError = { throwOnError?: boolean | ((error: Error, query?: { state: { data: unknown } }) => boolean) }

const tick = (ms = 0): Promise<void> => new Promise((done) => setTimeout(done, ms))

let client: QueryClient
let el: HTMLElement
let told: string[]
let rejected: unknown[]
let answer: () => Promise<string>
const onRejection = (reason: unknown): void => void rejected.push(reason)

const fails = (message = 'offline') => async (): Promise<string> => {
  throw new Error(message)
}

/** `Page` in an `<ErrorBoundary>` that shows the message, and its `reset`. */
function show(Page: () => VNodeChild, hasBoundary = true): { end: () => void; reset: () => void } {
  let reset = (): void => {}
  const fallback = (error: unknown, again: () => void): VNodeChild => {
    reset = again

    return `boundary: ${(error as Error).message}`
  }
  const page = h(Page, null)
  const end = mount(h(QueryClientProvider, { client }, h('main', null, hasBoundary ? h(ErrorBoundary, { fallback }, page) : page)), el)

  return { end, reset: () => reset() }
}

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  el = document.createElement('div')
  told = []
  rejected = []
  answer = fails()
  setErrorHandler((err) => told.push((err as Error).message))
  process.on('unhandledRejection', onRejection)
  process.on('uncaughtException', onRejection)
})

afterEach(() => {
  setErrorHandler((err) => console.error('[pyreon] Unhandled effect error:', err))
  process.off('unhandledRejection', onRejection)
  process.off('uncaughtException', onRejection)
  if (rejected.length > 0) throw new Error('A promise was rejected and nobody listened', { cause: rejected[0] })
})

/** One component for each hook that loads. */
const pages: Record<string, (option: ThrowOnError) => () => VNodeChild> = {
  'useQuery()': (option) => () => {
    const query = useQuery(() => ({ queryKey: ['a'], queryFn: () => answer(), ...option }))

    return h('p', null, () => (query.isError() ? 'own message' : (query.data() ?? 'loading')))
  },
  'useInfiniteQuery()': (option) => () => {
    const query = useInfiniteQuery(() => ({ queryKey: ['a'], queryFn: () => answer(), initialPageParam: 0, getNextPageParam: () => undefined, ...option }))

    return h('p', null, () => (query.isError() ? 'own message' : (query.data()?.pages[0] ?? 'loading')))
  },
  'useQueries()': (option) => () => {
    const queries = useQueries(() => [{ queryKey: ['b'], queryFn: async () => 'b' }, { queryKey: ['a'], queryFn: () => answer(), ...option }])

    return h('p', null, () => (queries.error() ? 'own message' : String(queries()[1]!.data ?? 'loading')))
  },
}

describe.each(Object.keys(pages))('%s', (name) => {
  it('true: the boundary shows the error, and its reset loads again', async () => {
    const { end, reset } = show(pages[name]!({ throwOnError: true }))
    expect(el.textContent).toBe('loading')
    await tick(5)
    expect(el.textContent).toBe('boundary: offline')
    expect(told).toEqual([])
    answer = async () => 'loaded'
    reset()
    expect(el.textContent).toBe('loading')
    await tick(5)
    expect(el.textContent).toBe('loaded')
    end()
  })

  it('a request that fails again after the reset is shown again', async () => {
    const { end, reset } = show(pages[name]!({ throwOnError: true }))
    await tick(5)
    answer = fails('still offline')
    reset()
    await tick(5)
    expect(el.textContent).toBe('boundary: still offline')
    end()
  })

  it.each([{}, { throwOnError: false }, { throwOnError: () => false }])('%o: the component keeps its page', async (option) => {
    const { end } = show(pages[name]!(option))
    await tick(5)
    expect(el.textContent).toBe('own message')
    expect(told).toEqual([])
    end()
  })

  it('a function decides with the error and the query', async () => {
    const asked = vi.fn((_error: Error, query?: { state: { data: unknown } }) => query?.state.data === undefined)
    const { end } = show(pages[name]!({ throwOnError: asked }))
    await tick(5)
    expect(el.textContent).toBe('boundary: offline')
    expect(asked).toHaveBeenCalledTimes(1)
    const [error, query] = asked.mock.calls[0]!
    expect([error.message, query!.state.data]).toEqual(['offline', undefined])
    end()
  })

  it('without a boundary the error handler hears of it, once, and the component keeps its page', async () => {
    const { end } = show(pages[name]!({ throwOnError: true }), false)
    await tick(5)
    expect(el.textContent).toBe('own message')
    expect(told).toEqual(['offline'])
    end()
  })

  it('a component that is gone tells nobody', async () => {
    const { end } = show(pages[name]!({ throwOnError: true }), false)
    end()
    await tick(5)
    expect(told).toEqual([])
  })

  it('a default of the client counts too', async () => {
    client.setDefaultOptions({ queries: { retry: false, throwOnError: true } })
    const { end } = show(pages[name]!({}))
    await tick(5)
    expect(el.textContent).toBe('boundary: offline')
    end()
  })
})

describe('useQuery()', () => {
  let query!: UseQueryResult<string>
  const Page = (options: Record<string, unknown>) => () => {
    query = useQuery(() => ({ queryKey: ['a'], queryFn: () => answer(), ...options }))

    return h('p', null, () => query.data() ?? 'loading')
  }

  it('a reload that fails counts, and a function can keep the old data on the page', async () => {
    answer = async () => 'old'
    const { end } = show(Page({ throwOnError: (_: Error, { state }: { state: { data: unknown } }) => state.data === undefined }))
    await tick(5)
    answer = fails()
    await query.refetch()
    expect([el.textContent, query.isError()]).toEqual(['old', true])
    end()
    client.clear()
    answer = async () => 'old'
    const second = show(Page({ throwOnError: true }))
    await tick(5)
    answer = fails()
    await query.refetch()
    expect(el.textContent).toBe('boundary: offline')
    // The data is old, so the component loads it again when it is back.
    answer = async () => 'new'
    second.reset()
    expect(el.textContent).toBe('old')
    await tick(5)
    expect(el.textContent).toBe('new')
    second.end()
  })

  it('a query that failed before, and is not loaded again: the boundary shows it at once', async () => {
    await client.prefetchQuery({ queryKey: ['a'], queryFn: () => answer() })
    const { end } = show(Page({ throwOnError: true, retryOnMount: false }))
    expect(el.textContent).toBe('boundary: offline')
    end()
    expect(client.getQueryCache().find({ queryKey: ['a'] })!.getObserversCount()).toBe(0)
  })

  it('without a boundary: each request that fails is told once, whatever else changes', async () => {
    const pause = signal(1000)
    const error = new Error('offline')
    answer = () => Promise.reject(error)
    const { end } = show(() => {
      query = useQuery(() => ({ queryKey: ['a'], queryFn: () => answer(), throwOnError: true, staleTime: pause() }))

      return h('p', null, () => query.status())
    }, false)
    await tick(5)
    pause.set(2000)
    client.setQueryDefaults(['a'], {})
    client.getQueryCache().find({ queryKey: ['a'] })!.setState({})
    await tick(5)
    expect(told).toEqual(['offline'])
    await query.refetch()
    expect(told).toEqual(['offline', 'offline'])
    end()
  })

  it('that failed before and is not loaded again, without a boundary: told, and the component is built', async () => {
    await client.prefetchQuery({ queryKey: ['a'], queryFn: () => answer() })
    const { end } = show(Page({ throwOnError: true, retryOnMount: false }), false)
    expect([el.textContent, ...told]).toEqual(['loading', 'offline'])
    end()
  })

  it('two components with one query: one report', async () => {
    const reports: string[] = []
    const Two = Page({ throwOnError: true })
    const fallback = (error: unknown): VNodeChild => (reports.push((error as Error).message), 'failed')
    const end = mount(h(QueryClientProvider, { client }, h(ErrorBoundary, { fallback }, h(Two, null), h(Two, null))), el)
    await tick(5)
    expect([el.textContent, ...reports]).toEqual(['failed', 'offline'])
    end()
  })

  it('a failure without a reason is an error as well', async () => {
    answer = () => Promise.reject()
    const { end } = show(Page({ throwOnError: true }))
    await tick(5)
    expect(el.textContent).toContain('boundary: [Pyreon] The request failed')
    end()
  })
})

describe('a key that changes to a query that failed before', () => {
  it.each(['useQuery()', 'useQueries()'])('%s: it is loaded again, and only then it counts', async (name) => {
    const all = signal(['good'])
    const options = (key: string) => ({ queryKey: [key], queryFn: () => (key === 'good' ? Promise.resolve('good') : answer()), throwOnError: true })
    await Promise.all(['bad', 'worse'].map((key) => client.prefetchQuery(options(key))))
    const { end } = show(() => {
      const data = name === 'useQuery()' ? useQuery(() => options(all()[0]!)).data : useQueries(() => all().map(options)).data

      return h('p', null, () => String(data() ?? 'loading'))
    })
    await tick(5)
    expect(el.textContent).toBe('good')
    answer = async () => 'loaded'
    all.set(['bad', 'worse'])
    expect(el.textContent).toBe('loading')
    await tick(5)
    expect(el.textContent).toContain('loaded')
    end()
  })
})

it('one of several queries fails and another is loaded later: the failure is told once', async () => {
  const slow = Promise.withResolvers<string>()
  const asked = vi.fn(() => true)
  const { end } = show(() => {
    const all = useQueries(() => [
      { queryKey: ['a'], queryFn: () => answer(), throwOnError: asked },
      { queryKey: ['b'], queryFn: () => slow.promise },
    ])

    return h('p', null, () => String(all()[1]!.data ?? 'loading'))
  }, false)
  await tick(5)
  slow.resolve('loaded')
  await tick(5)
  expect([el.textContent, ...told]).toEqual(['loaded', 'offline'])
  expect(asked).toHaveBeenCalledTimes(1)
  end()
})

it('the queries of a component change their places: a failure that was told is not told again', async () => {
  const keys = signal(['fails', 'loads'])
  show(() => {
    const all = useQueries(() =>
      keys().map((key) => ({
        queryKey: [key],
        queryFn: key === 'fails' ? fails() : async () => key,
        staleTime: Number.POSITIVE_INFINITY,
        retryOnMount: false,
        throwOnError: true,
      })),
    )

    return h('p', null, () => all().map((one) => one.status).join())
  }, false)
  await tick(20)
  expect(el.textContent).toBe('error,success')
  expect(told).toEqual(['offline'])

  keys.set(['loads', 'fails'])
  await tick(20)
  expect(el.textContent).toBe('success,error')
  expect(told).toEqual(['offline'])
})

it('two queries of one component that fail together: the boundary outside is not asked', async () => {
  const Two = () => {
    useQueries(() => ['a', 'b'].map((key) => ({ queryKey: [key], queryFn: () => answer(), throwOnError: true })))

    return 'loading'
  }
  const inner = (error: unknown): VNodeChild => `inner: ${(error as Error).message}`
  const { end } = show(() => h(ErrorBoundary, { fallback: inner }, h(Two, null)))
  await tick(5)
  expect(el.textContent).toBe('inner: offline')
  end()
})

describe('useMutation()', () => {
  let mutation!: UseMutationResult<string>
  const Page = (option: { throwOnError?: boolean | ((error: Error) => boolean) }) => () => {
    mutation = useMutation({ mutationFn: () => answer(), ...option })

    return h('p', null, () => mutation.status())
  }

  it('true: the boundary shows the error, and after its reset the component starts new', async () => {
    const { end, reset } = show(Page({ throwOnError: true }))
    mutation.mutate()
    await tick(5)
    expect(el.textContent).toBe('boundary: offline')
    reset()
    expect(el.textContent).toBe('idle')
    end()
  })

  it('mutateAsync() still rejects', async () => {
    const { end } = show(Page({ throwOnError: true }))
    await expect(mutation.mutateAsync()).rejects.toThrow('offline')
    expect(el.textContent).toBe('boundary: offline')
    end()
  })

  it.each([{}, { throwOnError: false }, { throwOnError: () => false }])('%o: the component keeps its page', async (option) => {
    const { end } = show(Page(option))
    mutation.mutate()
    await tick(5)
    expect(el.textContent).toBe('error')
    expect(told).toEqual([])
    end()
  })
})

describe('notFound() where the data is loaded', () => {
  const missing = { queryKey: ['a'], queryFn: async (): Promise<string> => notFound(), throwOnError: true, retryOnMount: false }
  const Loads = () => {
    const query = useQuery(() => missing)

    return h('p', null, () => query.status())
  }
  const Sends = () => {
    const mutation = useMutation({ mutationFn: missing.queryFn, throwOnError: true })
    mutation.mutate()

    return h('p', null, () => mutation.status())
  }

  it.each([
    ['a query', Loads, false],
    ['a query that has failed before the component is built', Loads, true],
    ['a mutation', Sends, false],
  ])('%s: the NotFoundBoundary shows its page, and an ErrorBoundary inside lets it through', async (_, Page, isFailed) => {
    if (isFailed) await client.prefetchQuery(missing)
    // `show()` puts the ErrorBoundary outside: it does not get it either.
    const { end } = show(() => {
      const inside = h(ErrorBoundary, { fallback: () => 'inside' }, h(Page, null))

      return h(NotFoundBoundary, { fallback: 'There is no such order.' }, inside)
    })
    await tick(5)
    expect(el.textContent).toBe('There is no such order.')
    expect(told).toEqual([])
    end()
  })
})
