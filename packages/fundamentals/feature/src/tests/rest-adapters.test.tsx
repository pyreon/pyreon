/**
 * Putting an existing REST API on `defineFeature` (#5195).
 *
 * - An error the `fetcher` throws that the app typed reaches the caller
 *   unchanged. It used to be wrapped as `NetworkError: failed before a response
 *   was received`, though a response had been received. A transport failure
 *   is still a network failure (the full rule is tested in
 *   `@pyreon/http`'s `transport-failure-rule.test.ts`).
 * - `updateMethod`, `mapError`, `unwrapList` and `keyScope` adapt the
 *   request method, the error, the list envelope and the cache keys.
 */
import { QueryClient, QueryClientProvider } from '@pyreon/query'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { NetworkError } from '@pyreon/http'
import { z } from 'zod'
import { defineFeature } from '../define-feature'

function Capture<T>({ fn }: { fn: () => T }) {
  fn()
  return null
}

const cleanups: Array<() => void> = []

afterEach(() => {
  for (const c of cleanups.splice(0)) c()
})

function mountWith<T>(client: QueryClient, fn: () => T): T {
  let result: T | undefined
  const el = document.createElement('div')
  document.body.appendChild(el)
  const unmount = mount(
    <QueryClientProvider client={client}>
      <Capture
        fn={() => {
          result = fn()
        }}
      />
    </QueryClientProvider>,
    el,
  )
  cleanups.push(() => {
    unmount()
    el.remove()
  })

  return result as T
}

const makeClient = (): QueryClient =>
  new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })

const schema = z.object({ name: z.string() })

type Call = { method: string; url: string }

/** A fake server: records each request and answers with `reply(call)`. */
function fakeFetch(reply: (call: Call) => Response): { fetcher: typeof fetch; calls: Call[] } {
  const calls: Call[] = []
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = { method: init?.method ?? 'GET', url: String(input) }
    calls.push(call)

    return reply(call)
  }) as typeof fetch

  return { fetcher, calls }
}

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const settle = (ms = 30): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

class TypedError extends Error {
  readonly status = 409

  constructor(readonly code: string) {
    super(code)
  }
}

describe('an error the fetcher typed reaches the caller unchanged', () => {
  it('a typed error thrown for a 409 is not relabelled as a NetworkError', async () => {
    const thrown = new TypedError('name_taken')
    const fetcher = (async () => {
      throw thrown
    }) as unknown as typeof fetch
    const items = defineFeature({ name: 'items-throw', schema, api: '/v1/items', fetcher })
    const update = mountWith(makeClient(), () => items.useUpdate())
    const error = await update.mutateAsync({ id: 1, data: { name: 'x' } }).catch((e: unknown) => e)
    expect(error).toBe(thrown)
    expect(error).not.toBeInstanceOf(NetworkError)
  })

  it.each([
    ["code: 'name_taken'", Object.assign(new Error('taken'), { code: 'name_taken' })],
    ['statusCode: 409', Object.assign(new Error('conflict'), { statusCode: 409 })],
    ["status: '409'", Object.assign(new Error('conflict'), { status: '409' })],
    ['a ky-style response', Object.assign(new Error('conflict'), { response: { status: 409 } })],
    ["a plain Error('name_taken')", new Error('name_taken')],
  ])('an app error reaches the caller unchanged: %s', async (_label, thrown) => {
    const fetcher = (async () => {
      throw thrown
    }) as unknown as typeof fetch
    const items = defineFeature({ name: 'items-fields', schema, api: '/v1/items', fetcher })
    const update = mountWith(makeClient(), () => items.useUpdate())
    const error = await update.mutateAsync({ id: 1, data: { name: 'x' } }).catch((e: unknown) => e)
    expect(error).toBe(thrown)
  })

  it.each([
    ['a TypeError (how fetch reports a network failure)', new TypeError('Failed to fetch')],
    ['a plain Error with a transport message', new Error('Network connection lost.')],
    ['a Node network code', Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' })],
  ])('%s is still a NetworkError', async (_label, thrown) => {
    const fetcher = (async () => {
      throw thrown
    }) as unknown as typeof fetch
    const items = defineFeature({ name: 'items-net', schema, api: '/v1/items', fetcher })
    const update = mountWith(makeClient(), () => items.useUpdate())
    const error = await update.mutateAsync({ id: 1, data: { name: 'x' } }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(NetworkError)
    expect((error as NetworkError).cause).toBe(thrown)
  })
})

describe('updateMethod', () => {
  it('PATCH is sent by useUpdate and by an edit-mode form submit; PUT stays the default', async () => {
    const { fetcher, calls } = fakeFetch(() => json(200, { name: 'x' }))
    const patching = defineFeature({
      name: 'items-patch',
      schema,
      api: '/v1/items',
      fetcher,
      updateMethod: 'PATCH',
    })
    const putting = defineFeature({ name: 'items-put', schema, api: '/v1/items', fetcher })
    const client = makeClient()
    const [patch, put] = mountWith(client, () => [patching.useUpdate(), putting.useUpdate()] as const)
    await patch.mutateAsync({ id: 1, data: { name: 'x' } })
    await put.mutateAsync({ id: 2, data: { name: 'y' } })
    const form = mountWith(client, () => patching.useForm({ mode: 'edit', id: 3 }))
    await settle()
    await form.handleSubmit()
    const writes = calls.filter((c) => c.method !== 'GET')
    expect(writes.map((c) => `${c.method} ${new URL(c.url, 'http://x').pathname}`)).toEqual([
      'PATCH /v1/items/1',
      'PUT /v1/items/2',
      'PATCH /v1/items/3',
    ])
  })
})

describe('mapError', () => {
  it('builds the thrown error from the status and the parsed body', async () => {
    const { fetcher } = fakeFetch(() => json(409, { error: { code: 'name_taken' } }))
    const seen: unknown[] = []
    const items = defineFeature({
      name: 'items-maperror',
      schema,
      api: '/v1/items',
      fetcher,
      mapError: (res) => {
        seen.push({ status: res.status, body: res.body, method: res.method, url: res.url })
        return new TypedError((res.body as { error: { code: string } }).error.code)
      },
    })
    const update = mountWith(makeClient(), () => items.useUpdate())
    const error = await update.mutateAsync({ id: 1, data: { name: 'x' } }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(TypedError)
    expect((error as TypedError).code).toBe('name_taken')
    expect(seen).toEqual([
      { status: 409, body: { error: { code: 'name_taken' } }, method: 'PUT', url: '/v1/items/1' },
    ])
  })

  it('receives undefined for a body that is not JSON', async () => {
    const { fetcher } = fakeFetch(() => new Response('Bad Gateway', { status: 502 }))
    let body: unknown = 'unset'
    const items = defineFeature({
      name: 'items-maperror-text',
      schema,
      api: '/v1/items',
      fetcher,
      mapError: (res) => {
        body = res.body
        return new Error(`status ${res.status}`)
      },
    })
    const del = mountWith(makeClient(), () => items.useDelete())
    const error = await del.mutateAsync(1).catch((e: unknown) => e)
    expect((error as Error).message).toBe('status 502')
    expect(body).toBeUndefined()
  })

  it('without it, the default error keeps message, status and errors', async () => {
    const { fetcher } = fakeFetch(() => json(422, { message: 'invalid', errors: { name: 'short' } }))
    const items = defineFeature({ name: 'items-default-error', schema, api: '/v1/items', fetcher })
    const create = mountWith(makeClient(), () => items.useCreate())
    const error = (await create.mutateAsync({ name: 'x' }).catch((e: unknown) => e)) as Error & {
      status: number
      errors: unknown
    }
    expect(error.message).toBe('invalid')
    expect(error.status).toBe(422)
    expect(error.errors).toEqual({ name: 'short' })
  })
})

describe('unwrapList', () => {
  it('reads the records out of an envelope for useList and useSearch', async () => {
    const { fetcher } = fakeFetch(() => json(200, { items: [{ name: 'a' }, { name: 'b' }], total: 2 }))
    const items = defineFeature({
      name: 'items-envelope',
      schema,
      api: '/v1/items',
      fetcher,
      unwrapList: (body) => (body as { items: { name: string }[] }).items,
    })
    const term = signal('a')
    const [list, search] = mountWith(makeClient(), () => [items.useList(), items.useSearch(term)] as const)
    await settle()
    expect(list.data()).toEqual([{ name: 'a' }, { name: 'b' }])
    expect(search.data()).toEqual([{ name: 'a' }, { name: 'b' }])
  })
})

describe('keyScope', () => {
  it('a static prefix starts every key the feature builds', async () => {
    const { fetcher } = fakeFetch(() => json(200, [{ name: 'a' }]))
    const items = defineFeature({
      name: 'items',
      schema,
      api: '/v1/items',
      fetcher,
      keyScope: ['api', 'tenant-1'],
    })
    const client = makeClient()
    mountWith(client, () => [items.useList(), items.useById(7)])
    await settle()
    const keys = client
      .getQueryCache()
      .getAll()
      .map((q) => q.queryKey)
    expect(keys).toEqual([
      ['api', 'tenant-1', 'items', 'list', {}],
      ['api', 'tenant-1', 'items', 7],
    ])
    expect(items.queryKey()).toEqual(['api', 'tenant-1', 'items'])
    expect(items.queryKey('list')).toEqual(['api', 'tenant-1', 'items', 'list'])
  })

  it('an accessor prefix re-keys the queries when it changes, and mutations invalidate under it', async () => {
    const { fetcher, calls } = fakeFetch((call) =>
      call.method === 'GET' ? json(200, [{ name: 'a' }]) : json(200, { name: 'a' }),
    )
    const tenant = signal('t1')
    const items = defineFeature({
      name: 'items',
      schema,
      api: '/v1/items',
      fetcher,
      keyScope: () => ['tenant', tenant()],
    })
    const client = makeClient()
    const [, create] = mountWith(client, () => [items.useList(), items.useCreate()] as const)
    await settle()
    tenant.set('t2')
    await settle()
    expect(client.getQueryData(['tenant', 't1', 'items', 'list', {}])).toEqual([{ name: 'a' }])
    expect(client.getQueryData(['tenant', 't2', 'items', 'list', {}])).toEqual([{ name: 'a' }])
    const listReads = () => calls.filter((c) => c.method === 'GET').length
    expect(listReads()).toBe(2)
    await create.mutateAsync({ name: 'b' })
    await settle()
    expect(listReads()).toBe(3)
  })

  it('a failed update rolls back the scope it wrote to, though the scope changed in flight', async () => {
    let answer: (res: Response) => void = () => {}
    const fetcher = ((_input: RequestInfo | URL, init?: RequestInit) =>
      init?.method === 'PUT'
        ? new Promise<Response>((resolve) => {
            answer = resolve
          })
        : Promise.resolve(json(200, { name: 'server' }))) as typeof fetch
    const tenant = signal('t1')
    const items = defineFeature({
      name: 'items-rollback',
      schema,
      api: '/v1/items',
      fetcher,
      keyScope: () => [tenant()],
    })
    const client = makeClient()
    const t1 = ['t1', 'items-rollback', 1]
    const t2 = ['t2', 'items-rollback', 1]
    client.setQueryData(t1, { name: 'old t1' })
    client.setQueryData(t2, { name: 'old t2' })
    const update = mountWith(client, () => items.useUpdate())
    const pending = update.mutateAsync({ id: 1, data: { name: 'optimistic' } }).catch((e: unknown) => e)
    await settle()
    expect(client.getQueryData(t1)).toEqual({ name: 'optimistic' })
    tenant.set('t2')
    answer(json(422, { message: 'invalid' }))
    await pending
    expect(client.getQueryData(t1)).toEqual({ name: 'old t1' })
    expect(client.getQueryData(t2)).toEqual({ name: 'old t2' })
  })
})

describe('every write keeps the keyScope it started in (#5222 review)', () => {
  type Write = 'create' | 'update' | 'delete' | 'form'
  const WRITES: Write[] = ['create', 'update', 'delete', 'form']

  /** A feature whose writes wait until `answer` is called; reads answer at once. */
  function setup(write: Write) {
    let answer: (res: Response) => void = () => {}
    const fetcher = ((_input: RequestInfo | URL, init?: RequestInit) =>
      init?.method && init.method !== 'GET'
        ? new Promise<Response>((resolve) => {
            answer = resolve
          })
        : Promise.resolve(json(200, { name: 'server' }))) as typeof fetch
    const tenant = signal('t1')
    const items = defineFeature({ name: `scoped-${write}`, schema, api: '/v1/items', fetcher, keyScope: () => [tenant()] })
    const client = makeClient()
    const invalidated: unknown[] = []
    const original = client.invalidateQueries.bind(client)
    client.invalidateQueries = ((filters?: { queryKey?: unknown }) => {
      invalidated.push(filters?.queryKey)

      return original(filters as never)
    }) as typeof client.invalidateQueries
    const start = mountWith(client, (): (() => Promise<unknown>) => {
      if (write === 'create') {
        const m = items.useCreate()
        return () => m.mutateAsync({ name: 'n' })
      }
      if (write === 'update') {
        const m = items.useUpdate()
        return () => m.mutateAsync({ id: 1, data: { name: 'n' } })
      }
      if (write === 'delete') {
        const m = items.useDelete()
        return () => m.mutateAsync(1)
      }
      const form = items.useForm({ initialValues: { name: 'n' } })

      return () => form.handleSubmit()
    })

    return { start, tenant, invalidated, answer: (res: Response) => answer(res), name: `scoped-${write}` }
  }

  it.each(WRITES)('%s: a success invalidates the scope it started in', async (write) => {
    const { start, tenant, invalidated, answer, name } = setup(write)
    const pending = start().catch((e: unknown) => e)
    await settle()
    tenant.set('t2')
    answer(json(200, { name: 'n' }))
    await pending
    await settle()
    expect(invalidated).toEqual([['t1', name]])
  })

  it.each(WRITES)('%s: a failure touches nothing in the new scope', async (write) => {
    const { start, tenant, invalidated, answer } = setup(write)
    const pending = start().catch((e: unknown) => e)
    await settle()
    tenant.set('t2')
    answer(json(422, { message: 'invalid' }))
    await pending
    await settle()
    expect(invalidated).toEqual([])
  })
})
