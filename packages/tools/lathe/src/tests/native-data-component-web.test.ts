// @vitest-environment happy-dom
/**
 * The generated `<Op>Data` components are shared source: PMTC lowers them to
 * a native render-prop view, and the WEB build mounts them as ordinary Pyreon
 * components. A Pyreon component body runs ONCE, so the emitted
 * `return props.children(q.data())` read the query's data at mount — while it
 * was still `undefined` — and never re-rendered: on the web every generated
 * data component stayed at its loading state forever.
 *
 * Mounted for real, through the real runtime and the real query client,
 * against a fetch whose response is released on demand, so the test observes
 * the loading render AND the settled one.
 */
import { h, type VNodeChild } from '@pyreon/core'
import { QueryClient, QueryClientProvider } from '@pyreon/query'
import { mount } from '@pyreon/runtime-dom'
import { cleanEmitted, emitToDisk } from './helpers/emit-to-disk'
import { MOMENTS, type Step } from './helpers/query-moments'

const SPEC = JSON.stringify({
  openapi: '3.0.3',
  info: { title: 'T', version: '1' },
  servers: [{ url: 'https://api.test' }],
  paths: {
    '/pets/{id}': {
      get: {
        operationId: 'getPet',
        tags: ['pets'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': {
            description: 'ok',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } },
          },
        },
      },
    },
    '/pets': {
      get: {
        operationId: 'listPets',
        tags: ['pets'],
        parameters: [
          { name: 'q', in: 'query', schema: { type: 'string' } },
          { name: 'limit', in: 'query', schema: { type: 'integer' } },
          { name: 'open', in: 'query', schema: { type: 'boolean' } },
        ],
        responses: {
          '200': { description: 'ok', content: { 'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/Pet' } } } } },
        },
      },
    },
  },
  components: {
    schemas: { Pet: { type: 'object', required: ['name'], properties: { name: { type: 'string' } } } },
  },
})

interface Pet {
  name: string
}

type Children<T> = (data: T | undefined, error: Error | undefined, refetch: () => void) => VNodeChild
type DataComponent = (props: { id: string; children: Children<Pet> }) => VNodeChild

interface Filter {
  q?: string | undefined
  limit?: number | undefined
  open?: boolean | undefined
}

type ListComponent = (props: Filter & { children: Children<Pet[]> }) => VNodeChild

const realFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = realFetch
})

afterAll(() => cleanEmitted('native-data-web'))

const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0))
}

describe('generated <Op>Data components on the web', () => {
  it('re-render when the query settles, and again when the prop changes', async () => {
    const e = emitToDisk('native-data-web', SPEC, { target: 'multiplatform', plugins: ['schemas', 'client', 'queries'] })
    expect(e.file('pets.native.tsx')).toContain('return (() => props.children(__q.data(), ')
    const mod = await e.load<{ GetPetData: DataComponent }>('pets.native.tsx')

    const pending: Array<{ url: string; release: () => void }> = []
    globalThis.fetch = ((input: RequestInfo | URL) => {
      const url = input instanceof Request ? input.url : String(input)
      return new Promise<Response>((resolve) => {
        const name = url.endsWith('/1') ? 'Rex' : 'Fido'
        pending.push({
          url,
          release: () =>
            resolve(new Response(JSON.stringify({ name }), { headers: { 'content-type': 'application/json' } })),
        })
      })
    }) as typeof fetch

    const { signal } = await import('@pyreon/reactivity')
    const id = signal('1')
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const host = document.createElement('div')
    document.body.appendChild(host)
    const dispose = mount(
      h(QueryClientProvider, { client }, () =>
        h(mod.GetPetData, {
          get id() {
            return id()
          },
          children: (pet) => h('p', null, pet ? pet.name : 'loading'),
        }),
      ),
      host,
    )

    await settle()
    expect(host.textContent).toBe('loading')
    expect(pending.map((p) => p.url)).toEqual(['https://api.test/pets/1'])

    pending[0]?.release()
    await settle()
    expect(host.textContent).toBe('Rex')

    id.set('2')
    await settle()
    expect(pending.map((p) => p.url)).toContain('https://api.test/pets/2')
    pending.at(-1)?.release()
    await settle()
    expect(host.textContent).toBe('Fido')

    dispose()
    host.remove()
  })

  it('shows the moments of the table, and does not build its content again for a refresh', async () => {
    const e = emitToDisk('native-data-web', SPEC, { target: 'multiplatform', plugins: ['schemas', 'client', 'queries'] })
    const { GetPetData } = await e.load<{ GetPetData: DataComponent }>('pets.native.tsx')
    const requests = holdRequests()
    const { signal } = await import('@pyreon/reactivity')
    const id = signal('a')
    let refetch = (): void => {}
    let builds = 0
    const page = mountPage(() =>
      h(GetPetData, {
        get id() {
          return id()
        },
        children: (pet, error, again) => {
          builds++
          refetch = again

          return h('p', null, pet ? pet.name : error ? 'error' : 'loading')
        },
      }),
    )
    const steps: Record<Step, () => void> = {
      open: () => {},
      fail: () => requests.at(-1)?.answer(new Response('no', { status: 500 })),
      refetch: () => refetch(),
      'answer one': () => requests.at(-1)?.answer(Response.json({ name: 'one' })),
      'answer two': () => requests.at(-1)?.answer(Response.json({ name: 'two' })),
      'other key': () => id.set('b'),
      'late answer': () => requests.at(-2)?.answer(Response.json({ name: 'late' })),
    }

    const shown: string[] = []
    for (const [i, { step, shows }] of MOMENTS.entries()) {
      const before = builds
      steps[step]()
      await settle()
      shown.push(page.text())
      if (shows === MOMENTS[i - 1]?.shows && shows !== 'loading') expect(builds, `${step}: built again`).toBe(before)
    }
    page.close()

    expect(shown).toEqual(MOMENTS.map((m) => m.shows))
  })

  it('sends an optional parameter only when it has a value, and asks again without it', async () => {
    const e = emitToDisk('native-data-web', SPEC, { target: 'multiplatform', plugins: ['schemas', 'client', 'queries'] })
    const { ListPetsData } = await e.load<{ ListPetsData: ListComponent }>('pets.native.tsx')
    const requests = holdRequests()
    const { signal } = await import('@pyreon/reactivity')
    const filter = signal<Filter>({})
    const page = mountPage(() =>
      h(ListPetsData, {
        get q() {
          return filter().q
        },
        get limit() {
          return filter().limit
        },
        get open() {
          return filter().open
        },
        children: (pets) => h('p', null, pets ? pets.map((p) => p.name).join() : 'loading'),
      }),
    )
    await settle()
    for (const next of [{ q: '' }, { limit: 0 }, { open: false }, { q: 'a b', limit: 5, open: true }] satisfies Filter[]) {
      filter.set(next)
      await settle()
    }
    expect(requests.map((r) => r.url.slice('https://api.test/pets'.length))).toEqual(['', '?q=', '?limit=0', '?open=false', '?q=a+b&limit=5&open=true'])

    // From a value back to none: the first address again. The answer to the address before it comes too late.
    filter.set({})
    await settle()
    expect(requests.at(-1)?.url).toBe('https://api.test/pets')
    requests.at(-1)?.answer(Response.json([{ name: 'all' }]))
    await settle()
    requests.find((r) => r.url.endsWith('open=true'))?.answer(Response.json([{ name: 'late' }]))
    await settle()
    expect(page.text()).toBe('all')
    page.close()
  })
})

interface HeldRequest {
  readonly url: string
  readonly answer: (response: Response) => void
}

/** Every request from here on waits until the test answers it. */
function holdRequests(): HeldRequest[] {
  const requests: HeldRequest[] = []
  globalThis.fetch = ((input: RequestInfo | URL) =>
    new Promise<Response>((answer) => {
      requests.push({ url: input instanceof Request ? input.url : String(input), answer })
    })) as typeof fetch

  return requests
}

function mountPage(content: () => VNodeChild): { text: () => string; close: () => void } {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const dispose = mount(h(QueryClientProvider, { client }, content), host)

  return {
    text: () => host.textContent ?? '',
    close: () => {
      dispose()
      host.remove()
    },
  }
}
