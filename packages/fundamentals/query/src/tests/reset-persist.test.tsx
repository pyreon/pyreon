/** `resetScope('user')` and what `@pyreon/query/persist` wrote to disk. */
import { h } from '@pyreon/core'
import { resetScope } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { onlineManager } from '@tanstack/query-core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, useMutation, useQuery } from '../index'
import {
  createAsyncStoragePersister,
  createSyncStoragePersister,
  experimental_createQueryPersister,
  persistQueryClient,
  PersistQueryClientProvider,
} from '../persist'

let undo: (() => void)[] = []

beforeEach(() => {
  localStorage.clear()
})

afterEach(async () => {
  for (const fn of undo) fn()
  undo = []
  onlineManager.setOnline(true)
  await new Promise((r) => setTimeout(r, 40)) // The throttled writes of this test's clients.
})

const wait = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms))
const onDisk = (): string => JSON.stringify({ ...localStorage })

/** A store of the app's own, such as IndexedDB behind three functions. */
function ownStore(delay = 0) {
  const values = new Map<string, string>()

  return {
    values,
    getItem: async (key: string) => {
      const value = values.get(key) ?? null
      await wait(delay)

      return value
    },
    setItem: async (key: string, value: string) => void values.set(key, value),
    removeItem: async (key: string) => void values.delete(key),
  }
}

describe("resetScope('user') and a persisted cache", () => {
  it('leaves only what is marked perUser: false on disk, and no throttled write brings the rest back', async () => {
    const client = new QueryClient()
    const persister = createSyncStoragePersister({ storage: localStorage, throttleTime: 30 })
    const [stop, restored] = persistQueryClient({ queryClient: client, persister })
    undo.push(stop)
    await restored
    await client.prefetchQuery({ queryKey: ['me'], queryFn: () => 'Ada' })
    await client.prefetchQuery({ queryKey: ['plans'], queryFn: () => 'public plans', perUser: false })
    await wait(40)
    expect(onDisk()).toContain('Ada')
    // Within the throttle: a write with it is still to come.
    client.setQueryData(['cart'], 'cart of Ada')
    await resetScope('user')
    expect(onDisk()).not.toContain('Ada')
    await wait(60)
    expect(onDisk()).not.toContain('Ada')
    expect(onDisk()).toContain('public plans')
  })

  it('deletes it at a sign-out on a page that never made the persister', async () => {
    const before = new QueryClient()
    const [stop, restored] = persistQueryClient({
      queryClient: before,
      persister: createSyncStoragePersister({ storage: localStorage, throttleTime: 1 }),
    })
    await restored
    before.setQueryData(['me'], 'Ada')
    await wait(10)
    stop()
    const snapshot = { ...localStorage }
    await resetScope('test')
    // The next page load: the same disk, no client.
    for (const [key, value] of Object.entries(snapshot)) localStorage.setItem(key, value)
    expect(onDisk()).toContain('Ada')
    await resetScope('user')
    expect(onDisk()).not.toContain('Ada')
  })

  it('a restore on its way brings nothing back', async () => {
    const store = ownStore(20)
    const first = new QueryClient()
    const persister = createAsyncStoragePersister({ storage: store, throttleTime: 1 })
    const [stop, restored] = persistQueryClient({ queryClient: first, persister })
    await restored
    first.setQueryData(['me'], 'Ada')
    await wait(10)
    stop()
    expect([...store.values.values()].join()).toContain('Ada')

    const client = new QueryClient()
    const [stopSecond, restoring] = persistQueryClient({ queryClient: client, persister })
    undo.push(stopSecond)
    await wait(5)
    await resetScope('user', { tabs: false })
    await restoring
    expect(client.getQueryData(['me'])).toBeUndefined()
    await wait(10)
    expect([...store.values.values()].join()).not.toContain('Ada')
  })

  it('is off the disk when resetScope() is done, however long the throttle is', async () => {
    const store = ownStore()
    const client = new QueryClient()
    const persister = createAsyncStoragePersister({ storage: store, throttleTime: 150 })
    const [stop, restored] = persistQueryClient({ queryClient: client, persister })
    undo.push(stop)
    await restored
    client.setQueryData(['me'], 'Ada')
    await vi.waitFor(() => expect([...store.values.values()].join()).toContain('Ada'))
    client.setQueryData(['cart'], 'cart of Ada') // Still to be written.
    await resetScope('user', { tabs: false })
    expect([...store.values.values()].join()).not.toContain('Ada')
    await wait(200)
    expect([...store.values.values()].join()).not.toContain('Ada')
  })

  it('leaves no entry at all when the cache is no longer persisted', async () => {
    const store = ownStore()
    const client = new QueryClient()
    const persister = createAsyncStoragePersister({ storage: store, throttleTime: 1 })
    const [stop, restored] = persistQueryClient({ queryClient: client, persister })
    await restored
    client.setQueryData(['me'], 'Ada')
    await vi.waitFor(() => expect([...store.values.values()].join()).toContain('Ada'))
    stop()
    await resetScope('user', { tabs: false })
    expect(store.values.size).toBe(0)
  })

  it('never restores what an earlier user left in a store no sign-out could reach', async () => {
    const store = ownStore()
    const options = { storage: store, throttleTime: 1 }
    const first = new QueryClient()
    const [stop, restored] = persistQueryClient({ queryClient: first, persister: createAsyncStoragePersister(options) })
    await restored
    first.setQueryData(['me'], 'Ada')
    await wait(10)
    stop()
    const left = new Map(store.values)
    await resetScope('user')
    // As if the sign-out had happened on a page without this persister.
    for (const [key, value] of left) store.values.set(key, value)

    const client = new QueryClient()
    const [stopSecond, restoring] = persistQueryClient({
      queryClient: client,
      persister: createAsyncStoragePersister(options),
    })
    undo.push(stopSecond)
    await restoring
    expect(client.getQueryData(['me'])).toBeUndefined()
    expect(store.values.size).toBe(0)
  })

  it('does not send a mutation that waits offline as the next user', async () => {
    const sent = vi.fn(async (_: string) => 'ok')
    const client = new QueryClient()
    client.setMutationDefaults(['order'], { mutationFn: sent })
    const persister = createSyncStoragePersister({ storage: localStorage, throttleTime: 1 })
    let order!: (item: string) => Promise<unknown>
    const view = () => {
      const mutation = useMutation<string, Error, string>({ mutationKey: ['order'] })
      order = mutation.mutateAsync
      const me = useQuery(() => ({ queryKey: ['me'], queryFn: () => 'x', enabled: false }))

      return h('p', null, () => String(me.data()))
    }
    undo.push(mount(h(PersistQueryClientProvider, { client, persistOptions: { persister } }, h(view, null)), document.createElement('div')))
    await wait(5)
    onlineManager.setOnline(false)
    const outcome = order('book for Ada').catch((err: Error) => err.name)
    await wait(20)
    expect(onDisk()).toContain('book for Ada')
    await resetScope('user')
    expect(await outcome).toBe('AbortError')
    await wait(20)
    expect(onDisk()).not.toContain('book for Ada')
    onlineManager.setOnline(true)
    await wait(20)
    expect(sent).not.toHaveBeenCalled()
  })
})

describe("resetScope('user') and one stored entry per query", () => {
  const load = async (storage: object, answer: string): Promise<unknown> => {
    const { persisterFn } = experimental_createQueryPersister({ storage: storage as Storage })
    const client = new QueryClient()
    const data = await client.fetchQuery({ queryKey: ['me'], queryFn: () => answer, persister: persisterFn as never })
    await wait(5)

    return data
  }

  it('web storage: deleted at the sign-out', async () => {
    expect(await load(localStorage, 'Ada')).toBe('Ada')
    // The next page load reads it back.
    expect(await load(localStorage, 'not asked')).toBe('Ada')
    await resetScope('user')
    expect(onDisk()).not.toContain('Ada')
    expect(await load(localStorage, 'Bob')).toBe('Bob')
  })

  it('a store without a list of its entries: never read for the next user', async () => {
    const store = ownStore()
    expect(await load(store, 'Ada')).toBe('Ada')
    expect(await load(store, 'not asked')).toBe('Ada')
    await resetScope('user')
    expect(await load(store, 'Bob')).toBe('Bob')
    expect([...store.values.values()].join()).not.toContain('Ada')
  })

  it('a store with entries(): deleted at the sign-out', async () => {
    const store = ownStore()
    const listed = { ...store, entries: async () => [...store.values] }
    expect(await load(listed, 'Ada')).toBe('Ada')
    await resetScope('user')
    expect(store.values.size).toBe(0)
  })

  it('also when the app kept only the function it gives to its queries, for each persister of the store', async () => {
    const store = ownStore()
    const listed = { ...store, entries: async () => [...store.values] }
    const kept = ['a', 'b'].map((prefix) => (() => experimental_createQueryPersister({ storage: listed, prefix }).persisterFn)())
    const client = new QueryClient()
    for (const [i, persisterFn] of kept.entries()) {
      await client.fetchQuery({ queryKey: ['me', i], queryFn: () => 'Ada', persister: persisterFn as never })
    }
    await wait(5)
    expect(store.values.size).toBe(2)
    store.values.set('of-the-app', 'stays')
    globalThis.gc!()
    await resetScope('user')
    expect([...store.values.keys()]).toEqual(['of-the-app'])
    expect(kept).toHaveLength(2)
  })
})
