/**
 * A page that calls every hook that reads a client, and what such hooks may
 * still hold on to once they ended. Takes the hooks as an argument, so a test
 * decides which entry of the package it runs.
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import type { QueryClient } from '@tanstack/query-core'

type Hooks = Pick<
  typeof import('../../browser'),
  | 'useInfiniteQuery'
  | 'useIsFetching'
  | 'useIsMutating'
  | 'useMutation'
  | 'useMutationState'
  | 'useQueries'
  | 'useQuery'
>

export const tick = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** A `queryFn` that answers `value` after `ms`. */
export const after = <T>(ms: number, value: T) => async () => {
  await tick(ms)

  return value
}

/** What still holds on to `client`: the observers of its queries, and whether anything listens to its caches. */
export const attached = (client: QueryClient) => ({
  observers: client.getQueryCache().getAll().reduce((sum, query) => sum + query.getObserversCount(), 0),
  queryListener: client.getQueryCache().hasListeners(),
  mutationListener: client.getMutationCache().hasListeners(),
})

export const NOTHING = { observers: 0, queryListener: false, mutationListener: false }

/** What {@link everyHook} shows on its first render, and once its 4 queries have data. */
export const FIRST = '- - - - 4 0 0 idle'
export const LATER = 'one pages many-1 many-2 0 0 0 idle'

export const everyHook = (hooks: Hooks): ComponentFn => () => {
  const one = hooks.useQuery(() => ({ queryKey: ['one'], queryFn: after(5, 'one') }))
  const pages = hooks.useInfiniteQuery(() => ({
    queryKey: ['pages'],
    queryFn: after(5, 'pages'),
    initialPageParam: 0,
    getNextPageParam: () => undefined,
  }))
  const many = hooks.useQueries(() => [
    { queryKey: ['many', 1], queryFn: after(5, 'many-1') },
    { queryKey: ['many', 2], queryFn: after(5, 'many-2') },
  ])
  const fetching = hooks.useIsFetching()
  const mutating = hooks.useIsMutating()
  const mutations = hooks.useMutationState()
  const save = hooks.useMutation({ mutationFn: after(5, 'saved') })

  return h('p', null, () =>
    [
      one.data(),
      pages.data()?.pages[0],
      ...many().map((result) => result.data),
      fetching(),
      mutating(),
      mutations().length,
      save.status(),
    ]
      .map((value) => value ?? '-')
      .join(' '),
  )
}
