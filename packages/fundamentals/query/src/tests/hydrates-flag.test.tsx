/**
 * What `@pyreon/vite-plugin` writes for an app that takes nothing over from a
 * server (`__PYREON_HYDRATES__` is `false`, see `WithHydration`), and for one
 * that does. Without the plugin nothing is written: every other test here.
 */
import { signal } from '@pyreon/reactivity'
import { _deliverTransfer } from '@pyreon/reactivity/internal'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider, useQuery } from '../index'

const g = globalThis as { __PYREON_HYDRATES__?: boolean; __PYREON_TRANSFER__?: unknown[] }
const MINUTE = 60_000
let unmount = (): void => {}

afterEach(() => {
  // The first client that is mounted hears the actions.
  unmount()
  delete g.__PYREON_HYDRATES__
  delete g.__PYREON_TRANSFER__
})

/** Mounts a page that shows one query over a page a server sent with its data. */
async function open(hydrates: boolean): Promise<{ ask: ReturnType<typeof vi.fn>; client: QueryClient; text: () => string }> {
  g.__PYREON_HYDRATES__ = hydrates
  g.__PYREON_TRANSFER__ = [{ k: 'query', v: { '["name","a"]': { d: 'sent', t: Date.now() } } }]
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: MINUTE } } })
  const ask = vi.fn(async (id: string) => `asked ${id}`)
  const id = signal('a')
  const Name = () => {
    const name = useQuery(() => ({ queryKey: ['name', id()], queryFn: () => ask(id()) }))

    return <button onClick={() => id.set('b')}>{() => name.data() ?? 'loading'}</button>
  }
  unmount = mount(
    <QueryClientProvider client={client}>
      <Name />
    </QueryClientProvider>,
    document.body,
  )
  await vi.waitFor(() => expect(document.body.textContent).not.toBe('loading'))

  return { ask, client, text: () => document.body.textContent ?? '' }
}

describe('an app that takes nothing over from a server', () => {
  it('asks for its data itself, and works as any other', async () => {
    const { ask, client, text } = await open(false)
    expect(text()).toBe('asked a')
    expect(ask).toHaveBeenCalledTimes(1)

    document.querySelector('button')!.click()
    await vi.waitFor(() => expect(text()).toBe('asked b'))
    await client.invalidateQueries()
    expect(ask.mock.calls).toEqual([['a'], ['b'], ['b']])
  })

  it('leaves what is in the page alone', async () => {
    await open(false)
    expect(g.__PYREON_TRANSFER__).toMatchObject([{ k: 'query', v: { '["name","a"]': { d: 'sent' } } }])
  })
})

describe('an app that does', () => {
  it('shows what the server sent, and hears an action', async () => {
    const { ask, text } = await open(true)
    expect(text()).toBe('sent')
    expect(ask).not.toHaveBeenCalled()

    _deliverTransfer('invalidate', [['name']])
    await vi.waitFor(() => expect(text()).toBe('asked a'))
  })
})
