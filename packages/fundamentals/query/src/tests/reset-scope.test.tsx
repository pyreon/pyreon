/** `resetScope('user')` and queries: the cache is empty, nothing in flight comes back, and a mutation settles. */
import { h, onUnmount } from '@pyreon/core'
import { registerReset, resetScope, resetSignal, signal } from '@pyreon/reactivity'
import { _holdsUntil } from '@pyreon/reactivity/internal'
import { mount } from '@pyreon/runtime-dom'
import { MutationObserver, QueryClient as CoreQueryClient } from '@tanstack/query-core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  MutationCache,
  type MutationOptions,
  QueryClient,
  QueryClientProvider,
  useMutation,
  type UseMutationResult,
  useQuery,
  useSSE,
  useStream,
  useSubscription,
} from '../index'

let undo: (() => void)[] = []
const unhandled: unknown[] = []
const onUnhandled = (err: unknown): void => void unhandled.push(err)
process.on('unhandledRejection', onUnhandled)

afterEach(async () => {
  for (const fn of undo) fn()
  undo = []
  await wait(5)
  const left = unhandled.splice(0)
  if (left.length > 0) throw new AggregateError(left, 'unhandled rejections')
})

const wait = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms))

function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (err: unknown) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })

  return { promise, resolve, reject }
}

function render(client: CoreQueryClient, view: () => unknown): HTMLElement {
  const el = document.createElement('div')
  undo.push(mount(h(QueryClientProvider, { client: client as QueryClient }, h(view as never, null)), el))

  return el
}

describe("resetScope('user') and the query cache", () => {
  it('drops everything of the user, keeps what is marked perUser: false', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    client.setQueryDefaults(['prices'], { perUser: false })
    await client.prefetchQuery({ queryKey: ['me'], queryFn: () => 'Ada' })
    await client.prefetchQuery({ queryKey: ['plans'], queryFn: () => 'public', perUser: false })
    await client.prefetchQuery({ queryKey: ['prices', 1], queryFn: () => 'also public' })
    client.setQueryData(['draft'], 'of Ada')
    await resetScope('user')
    expect(client.getQueryCache().getAll().map((q) => q.queryKey)).toEqual([['plans'], ['prices', 1]])
    await resetScope('test')
    expect(client.getQueryCache().getAll()).toEqual([])
  })

  it('aborts a fetch and drops its answer; who awaits it goes on with an error', async () => {
    const client = new QueryClient()
    const slow = deferred<string>()
    let signal!: AbortSignal
    const loading = client.fetchQuery({
      queryKey: ['me'],
      queryFn: (ctx) => {
        signal = ctx.signal

        return slow.promise
      },
    })
    const outcome = loading.then(
      () => 'answered',
      (err: Error) => err.constructor.name,
    )
    await resetScope('user')
    expect(signal.aborted).toBe(true)
    slow.resolve('Ada')
    expect(await outcome).toBe('CancelledError')
    await wait()
    expect(client.getQueryData(['me'])).toBeUndefined()
    expect(client.getQueryCache().getAll()).toEqual([])
  })

  it.each([undefined, 'initial'])('a component that stays mounted shows no old data and asks again, once, for the next user (initialData: %s)', async (initialData) => {
    let user = 'Ada'
    const queryFn = vi.fn(async () => user)
    const client = new QueryClient()
    const el = render(client, () => {
      const me = useQuery(() => ({ queryKey: ['me'], queryFn, initialData, staleTime: 0 }))

      return h('p', null, () => me.data() ?? 'nobody')
    })
    await wait()
    expect(el.textContent).toBe('Ada')
    user = 'Bob'
    await resetScope('user')
    expect(el.textContent).toBe(initialData ?? 'nobody')
    await wait()
    expect(el.textContent).toBe('Bob')
    expect(queryFn).toHaveBeenCalledTimes(2)
  })

  it('clears a client whose subclass counts how often it is asked for its caches, in fields of its own', async () => {
    class Counting extends QueryClient {
      #asked = 0

      override getQueryCache(): ReturnType<QueryClient['getQueryCache']> {
        this.#asked++

        return super.getQueryCache()
      }

      override getMutationCache(): ReturnType<QueryClient['getMutationCache']> {
        this.#asked++

        return super.getMutationCache()
      }

      get asked(): number {
        return this.#asked
      }
    }
    const client = new Counting()
    client.setQueryData(['me'], 'Ada')
    client.getMutationCache().build(client, { mutationKey: ['rename'] })
    expect(client.asked).toBeGreaterThan(0)
    await resetScope('user')
    expect(client.getQueryData(['me'])).toBeUndefined()
    expect(client.getMutationCache().getAll()).toEqual([])
  })

  it('clears a plain TanStack client given to the provider', async () => {
    const client = new CoreQueryClient()
    render(client, () => h('p', null, 'x'))
    client.setQueryData(['me'], 'Ada')
    await resetScope('user')
    expect(client.getQueryData(['me'])).toBeUndefined()
  })
})

describe("resetScope('user') and a mutation in flight", () => {
  type Save = UseMutationResult<string, Error, void>
  function saving(options: Partial<MutationOptions<string, Error, void>>, client = new QueryClient()) {
    const answer = deferred<string>()
    let mutation!: Save
    const el = render(client, () => {
      mutation = useMutation<string, Error, void>({ mutationFn: () => answer.promise, retry: 2, retryDelay: 1, ...options })

      return h('p', null, () => (mutation.isError() ? `failed: ${String(mutation.error())}` : mutation.status()))
    })

    return { answer, mutation, el, client }
  }

  for (const [how, finish] of [
    ['succeeds', (answer: { resolve: (v: string) => void }) => answer.resolve('saved')],
    ['fails', (answer: { reject: (err: unknown) => void }) => answer.reject(new Error('conflict'))],
    ['never ends', () => {}],
  ] as const) {
    it(`settles with an AbortError and runs no callback when the request ${how} afterwards`, async () => {
      const ran: string[] = []
      const note = (name: string) => () => void ran.push(name)
      const cache = new MutationCache({ onSuccess: note('cache success'), onError: note('cache error'), onSettled: note('cache settled') })
      const client = new QueryClient({ mutationCache: cache })
      const { answer, mutation, el } = saving(
        { onSuccess: note('success'), onError: note('error'), onSettled: note('settled'), invalidates: [['me']] },
        client,
      )
      const caller = (async () => {
        try {
          return await mutation.mutateAsync(undefined, {
            onSuccess: note('call success'),
            onError: note('call error'),
            onSettled: note('call settled'),
          })
        } catch (err) {
          return (err as Error).name
        } finally {
          ran.push('finally')
        }
      })()
      await wait()
      expect(el.textContent).toBe('pending')
      await resetScope('user')
      expect(await caller).toBe('AbortError')
      expect(el.textContent).toBe('idle')
      finish(answer as never)
      await wait(20)
      expect(ran).toEqual(['finally'])
      expect(el.textContent).toBe('idle')
    })
  }

  it('leaves mutate() without an unhandled rejection, and the next one works', async () => {
    const { answer, mutation, el } = saving({})
    mutation.mutate()
    await resetScope('user')
    await wait()
    answer.resolve('saved')
    mutation.mutate()
    await wait()
    expect(el.textContent).toBe('success')
  })

  /** What `fetch` does: the abort of its signal rejects in a microtask. */
  const request = (signal: AbortSignal): Promise<string> =>
    new Promise((_, reject) => signal.addEventListener('abort', () => queueMicrotask(() => reject(signal.reason))))

  it("does not roll back to the old user's data when the abort itself fails the request", async () => {
    const client = new QueryClient()
    client.setQueryData(['name'], 'Ada')
    const onError = vi.fn((_err: Error, _vars: void, previous: unknown) => void client.setQueryData(['name'], previous))
    const { mutation } = saving(
      {
        mutationFn: () => request(resetSignal()),
        onMutate: () => {
          const previous = client.getQueryData(['name'])
          client.setQueryData(['name'], 'Ada L.')

          return previous
        },
        onError: onError as never,
        retry: false,
      },
      client,
    )
    mutation.mutate()
    await wait()
    await resetScope('user')
    await wait(5)
    expect(onError).not.toHaveBeenCalled()
    expect(client.getQueryCache().getAll()).toEqual([])
  })

  it('a draft saved as the page leaves is not sent, and what it wrote to the cache goes', async () => {
    const client = new QueryClient()
    const sent = vi.fn(async () => 'saved')
    const written = vi.fn()
    const shown = signal(true)
    render(client, () => () => (shown() ? h(Editor, null) : null))
    function Editor() {
      const draft = useMutation<string, Error, string>({
        mutationFn: sent,
        onMutate: async (text) => {
          await client.cancelQueries({ queryKey: ['draft'] })
          client.setQueryData(['draft'], text)
          written()
        },
      })
      onUnmount(() => draft.mutate('of Ada'))

      return h('p', null, 'editor')
    }
    undo.push(_holdsUntil(() => shown.set(false), 'page'))
    await resetScope('user')
    await wait(5)
    expect(written).toHaveBeenCalledOnce()
    expect(sent).not.toHaveBeenCalled()
    expect(client.getQueryCache().getAll()).toEqual([])
    expect(client.getMutationCache().getAll()).toEqual([])
  })

  const inFlight = (client: QueryClient): Set<unknown> => (client.getMutationCache() as { flights?: Set<unknown> }).flights!

  it('ends one that would retry for ever', async () => {
    const mutationFn = vi.fn(async (): Promise<string> => {
      throw new Error('503')
    })
    const { mutation, client } = saving({ mutationFn, retry: true, retryDelay: 2 })
    mutation.mutate()
    await wait(10)
    await resetScope('user')
    const { calls } = mutationFn.mock
    const before = calls.length
    await wait(30)
    expect(calls).toHaveLength(before)
    expect(inFlight(client).size).toBe(0)
  })

  it('ends one that the end of other work has started', async () => {
    const late = deferred<string>()
    const onSuccess = vi.fn()
    const { mutation, el } = saving({ mutationFn: () => late.promise, onSuccess })
    void request(resetSignal()).catch(() => mutation.mutate())
    await resetScope('user')
    expect(el.textContent).toBe('idle')
    late.resolve('saved')
    await wait(5)
    expect(onSuccess).not.toHaveBeenCalled()
  })

  it("is not sent again when a plain TanStack observer of the app's own gets new options", async () => {
    const client = new CoreQueryClient()
    render(client, () => h('p', null, 'x'))
    const mutationFn = vi.fn(async (): Promise<string> => {
      throw new Error('503')
    })
    const options = { mutationFn, retry: true, retryDelay: 10 }
    const observer = new MutationObserver(client, options)
    observer.mutate().catch(() => {})
    await wait(1)
    await resetScope('user')
    observer.setOptions(options)
    await wait(40)
    expect(mutationFn).toHaveBeenCalledTimes(1)
  })

  it('finds its mutation when the app empties the cache in onMutate, and when one starts another', async () => {
    const client = new QueryClient()
    const { mutation } = saving({ onMutate: () => client.clear(), mutationFn: async () => 'saved' }, client)
    expect(await mutation.mutateAsync()).toBe('saved')
    await Promise.resolve()
    expect(inFlight(client).size).toBe(0)

    const inner = deferred<string>()
    const outer = deferred<string>()
    const nested = new QueryClient()
    const { mutation: second } = saving({ mutationFn: () => inner.promise }, nested)
    const { mutation: first } = saving({
      onMutate: () => second.mutate(),
      mutationFn: () => outer.promise,
      perUser: false,
    }, nested)
    const answer = first.mutateAsync()
    await wait()
    await resetScope('user')
    expect(second.status()).toBe('idle')
    expect(first.status()).toBe('pending')
    outer.resolve('done')
    expect(await answer).toBe('done')
  })

  it('does not send a retry as the next user', async () => {
    const mutationFn = vi.fn(async (): Promise<string> => {
      throw new Error('503')
    })
    const { mutation } = saving({ mutationFn, retry: 5, retryDelay: 10 })
    mutation.mutate()
    await wait(1)
    expect(mutationFn).toHaveBeenCalledTimes(1)
    await resetScope('user')
    await wait(60)
    expect(mutationFn).toHaveBeenCalledTimes(1)
  })
})

describe('a sign-out button built with useMutation', () => {
  function app(options: (go: (path: string) => void) => MutationOptions<unknown, Error, void>) {
    const client = new QueryClient()
    client.setQueryData(['me'], 'Ada')
    const visited: string[] = []
    let mutation!: UseMutationResult<unknown, Error, void>
    const el = render(client, () => {
      mutation = useMutation<unknown, Error, void>(options((path) => void visited.push(path)))

      return h('button', { onClick: () => mutation.mutate() }, () => (mutation.isError() ? 'Sign-out failed' : 'Sign out'))
    })

    return { client, el, visited, mutation: () => mutation, press: () => el.querySelector('button')!.click() }
  }

  it('resets in mutationFn, navigates in onSuccess', async () => {
    const { el, visited, press, client } = app((go) => ({
      mutationFn: async () => {
        await wait()
        await resetScope('user')
      },
      onSuccess: () => go('/login'),
      perUser: false,
    }))
    press()
    await wait(20)
    expect(visited).toEqual(['/login'])
    expect(el.textContent).toBe('Sign out')
    expect(client.getQueryCache().getAll()).toEqual([])
  })

  it('without `perUser: false` it ends like every other one, and development says so by name', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    undo.push(() => warn.mockRestore())
    const { el, visited, press } = app((go) => ({
      mutationKey: ['sign-out'],
      mutationFn: () => resetScope('user'),
      onSuccess: () => go('/login'),
    }))
    press()
    await wait(20)
    expect(visited).toEqual([])
    expect(el.textContent).toBe('Sign out')
    expect(warn.mock.calls).toEqual([[expect.stringMatching(/The mutation \["sign-out"\] called resetScope.*`perUser: false`/)]])
  })

  it('works the third time as it did the first', async () => {
    const { visited, press, client } = app((go) => ({
      mutationFn: async () => {
        await resetScope('user')
        go('/login')
      },
    }))
    for (const user of ['Ada', 'Bob', 'Cleo']) {
      client.setQueryData(['me'], user)
      press()
      await wait(20)
      expect(client.getQueryCache().getAll()).toEqual([])
    }
    expect(visited).toEqual(['/login', '/login', '/login'])
  })

  it('resets and navigates in mutationFn, without onSuccess', async () => {
    const { el, visited, press } = app((go) => ({
      mutationFn: async () => {
        await resetScope('user')
        go('/login')
      },
    }))
    press()
    await wait(20)
    expect(visited).toEqual(['/login'])
    expect(el.textContent).toBe('Sign out')
  })

  it('resets in mutationFn, and onSuccess waits for the navigation', async () => {
    const { visited, mutation } = app((go) => ({
      mutationFn: async () => {
        await resetScope('user')

        return 'signed out'
      },
      onSuccess: async () => {
        await wait(5)
        go('/login')
      },
      perUser: false,
    }))
    expect(await mutation().mutateAsync()).toBe('signed out')
    expect(visited).toEqual(['/login'])
  })

  it('resets and navigates in onSuccess', async () => {
    const { el, visited, press } = app((go) => ({
      mutationFn: () => wait(),
      onSuccess: async () => {
        await resetScope('user')
        go('/login')
      },
    }))
    press()
    await wait(20)
    expect(visited).toEqual(['/login'])
    expect(el.textContent).toBe('Sign out')
  })

  it('awaits mutateAsync in the handler', async () => {
    const { visited, mutation, el } = app(() => ({ mutationFn: () => resetScope('user'), perUser: false }))
    await mutation().mutateAsync()
    visited.push('/login')
    await wait(5)
    expect(visited).toEqual(['/login'])
    expect(el.textContent).toBe('Sign out')
  })
})

describe("resetScope('user') and live connections that stay on the page", () => {
  class Line {
    static all: Line[] = []
    static CONNECTING = 0
    static OPEN = 1
    static CLOSED = 2
    readyState = 1
    onmessage: ((event: { data: string; lastEventId: string }) => void) | null = null
    close = vi.fn(() => void (this.readyState = 2))

    constructor() {
      Line.all.push(this)
    }
  }
  const say = (line: Line | undefined, data: string): void => line!.onmessage?.({ data, lastEventId: '7' })

  for (const name of ['WebSocket', 'EventSource'] as const) {
    it(`${name}: closed for the old user, opened again for the next, nothing of the old one left`, async () => {
      Line.all = []
      vi.stubGlobal(name, Line)
      undo.push(() => vi.unstubAllGlobals())
      const heard: string[] = []
      let left!: () => unknown
      const el = render(new QueryClient(), () => {
        if (name === 'WebSocket') {
          useSubscription({ url: 'ws://x', onMessage: (event) => void heard.push(String(event.data)) })
          left = () => ''
        } else {
          const sse = useSSE({ url: '/feed', onMessage: (data) => void heard.push(data) })
          left = () => [sse.data(), sse.lastEventId()]
        }

        return h('p', null, 'x')
      })
      const [ada] = Line.all
      say(ada, 'for Ada')
      const done = resetScope('user')
      expect(ada!.close).toHaveBeenCalled()
      say(ada, 'late, for Ada')
      if (name === 'EventSource') expect(left()).toEqual([undefined, ''])
      await done
      expect(Line.all).toHaveLength(2)
      say(Line.all[1], 'for Bob')
      expect(heard).toEqual(['for Ada', 'for Bob'])
      undo.pop()!()
      await resetScope('user')
      expect(Line.all).toHaveLength(2)
      expect(el.isConnected).toBe(false)
    })
  }

  it('one that comes on the page while the reset runs listens once it is over', async () => {
    Line.all = []
    vi.stubGlobal('WebSocket', Line)
    undo.push(() => vi.unstubAllGlobals())
    const heard: string[] = []
    const cleared = deferred<void>()
    undo.push(registerReset(() => cleared.promise))
    const done = resetScope('user')
    render(new QueryClient(), () => {
      useSubscription({ url: 'ws://x', onMessage: (event) => void heard.push(String(event.data)) })

      return h('p', null, 'x')
    })
    await wait(5)
    expect(Line.all.map((line) => line.readyState)).toEqual([Line.CLOSED])
    say(Line.all[0], 'for Ada')
    cleared.resolve()
    await done
    expect(Line.all.map((line) => line.readyState)).toEqual([Line.CLOSED, Line.OPEN])
    say(Line.all[1], 'for Bob')
    expect(heard).toEqual(['for Bob'])
  })

  it('useStream: ends, forgets its events, starts again', async () => {
    let user = 'Ada'
    let events!: () => readonly string[]
    const starts: AbortSignal[] = []
    render(new QueryClient(), () => {
      const stream = useStream<string>(async function* (ctx) {
        starts.push(ctx.signal)
        const mine = user
        yield `${mine} 1`
        await wait(5)
        yield `${mine} 2`
      })
      events = stream.events

      return h('p', null, 'x')
    })
    await wait()
    expect(events()).toEqual(['Ada 1'])
    user = 'Bob'
    const done = resetScope('user')
    expect(starts[0]!.aborted).toBe(true)
    expect(events()).toEqual([])
    await done
    await wait(20)
    expect(events()).toEqual(['Bob 1', 'Bob 2'])
  })
})
