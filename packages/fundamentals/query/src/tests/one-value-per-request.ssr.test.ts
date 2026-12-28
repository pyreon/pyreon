// @vitest-environment node
import { computed } from '@pyreon/reactivity'
import { runWithRequestContext } from '@pyreon/runtime-server'
import { expect, it } from 'vitest'
import { QueryClient } from '../index'

const client = new QueryClient()
const user = computed(() => client.getQueryData<string>(['me']) ?? 'none')
const viaCache = computed(() => client.getQueryCache().find({ queryKey: ['me'] })?.state.data ?? 'none')

it('a module-level computed over the query cache has one value per request', async () => {
  for (const name of ['anna', 'ben']) {
    const seen = await runWithRequestContext(async () => {
      client.setQueryData(['me'], name)
      return [user(), viaCache()]
    })
    expect(seen).toEqual([name, name])
  }
  expect(await runWithRequestContext(async () => user())).toBe('none')
})
