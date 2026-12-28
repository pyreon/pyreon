// @vitest-environment node
/** `resetScope()` on a server: a module-level client loses the data of the request it is called in, and only that. */
import { resetScope } from '@pyreon/reactivity'
import { runWithRequestContext } from '@pyreon/runtime-server'
import { describe, expect, it } from 'vitest'
import { dehydrate, QueryClient } from '../index'

const client = new QueryClient()
const shared = new QueryClient({ shareAcrossRequests: true })
const names = (state: { queries: { state: { data: unknown } }[] }): unknown[] => state.queries.map((q) => q.state.data)

describe('resetScope() with two requests at the same time', () => {
  it('clears the client of its own request, not of the other, nor a shared one', async () => {
    shared.setQueryData(['prices'], 'public')
    let signedOut!: () => void
    const wait = new Promise<void>((r) => (signedOut = r))
    const ada = runWithRequestContext(async () => {
      await client.prefetchQuery({ queryKey: ['me'], queryFn: async () => 'Ada' })
      await resetScope('user')
      signedOut()

      return names(dehydrate(client))
    })
    const bob = runWithRequestContext(async () => {
      await client.prefetchQuery({ queryKey: ['me'], queryFn: async () => 'Bob' })
      await wait

      return [...names(dehydrate(client)), shared.getQueryData(['prices'])]
    })
    expect(await ada).toEqual([])
    expect(await bob).toEqual(['Bob', 'public'])
  })

  it('a client made in a request is cleared with it', async () => {
    const seen = await runWithRequestContext(async () => {
      const own = new QueryClient()
      own.setQueryData(['me'], 'Ada')
      await resetScope('user')

      return own.getQueryData(['me'])
    })
    expect(seen).toBeUndefined()
  })
})
