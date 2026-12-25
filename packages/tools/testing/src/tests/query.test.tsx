/**
 * `@pyreon/testing/query` — happy-dom suite.
 */
import { h } from '@pyreon/core'
import { useQuery, useQueryClient } from '@pyreon/query'
import { waitFor } from '@testing-library/dom'
import { describe, expect, it } from 'vitest'
import { render, renderHook } from '../index'
import { createTestQueryClient, withQueryClient } from '../query'

function Todos() {
  const query = useQuery(() => ({
    queryKey: ['todos'],
    queryFn: () => Promise.resolve([{ id: 1, title: 'write tests' }]),
  }))
  return <ul>{() => (query.data() ?? []).map((t) => h('li', null, t.title))}</ul>
}

function ClientProbe(props: { onClient: (client: unknown) => void }) {
  props.onClient(useQueryClient())
  return null
}

describe('createTestQueryClient', () => {
  it('defaults to retry: false + gcTime: Infinity for queries and mutations', () => {
    const client = createTestQueryClient()
    const defaults = client.getDefaultOptions()
    expect(defaults.queries?.retry).toBe(false)
    expect(defaults.queries?.gcTime).toBe(Number.POSITIVE_INFINITY)
    expect(defaults.mutations?.retry).toBe(false)
    expect(defaults.mutations?.gcTime).toBe(Number.POSITIVE_INFINITY)
  })

  it('user defaultOptions merge OVER the test defaults', () => {
    const client = createTestQueryClient({
      defaultOptions: { queries: { retry: 2, staleTime: 5_000 } },
    })
    const defaults = client.getDefaultOptions()
    expect(defaults.queries?.retry).toBe(2) // user override wins
    expect(defaults.queries?.staleTime).toBe(5_000)
    expect(defaults.queries?.gcTime).toBe(Number.POSITIVE_INFINITY) // default kept
    expect(defaults.mutations?.retry).toBe(false)
  })
})

describe('withQueryClient', () => {
  it('provides a fresh isolated client per call', () => {
    const seen: unknown[] = []
    const a = withQueryClient()
    const b = withQueryClient()
    for (const query of [a, b]) render(<ClientProbe onClient={(c) => seen.push(c)} />, { wrap: [query] })
    expect(seen).toEqual([a.client, b.client])
    expect(a.client).not.toBe(b.client)
  })

  it('a useQuery under the provider resolves against the test client', async () => {
    const { container } = render(<Todos />, { wrap: [withQueryClient()] })
    await waitFor(() => {
      expect(container.textContent).toContain('write tests')
    })
  })

  it('its client is there before the tree: seeded data is on the first render', () => {
    const query = withQueryClient()
    query.client.setQueryData(['todos'], [{ id: 1, title: 'seeded' }])
    expect(render(<Todos />, { wrap: [query] }).container.textContent).toBe('seeded')
  })

  it('takes your own client', () => {
    const client = createTestQueryClient()
    expect(withQueryClient(client).client).toBe(client)
  })

  it('goes around a hook too', () => {
    const query = withQueryClient()
    expect(renderHook(() => useQueryClient(), { wrap: [query] }).result.current).toBe(query.client)
  })
})
