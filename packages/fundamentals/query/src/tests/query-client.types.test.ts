/**
 * Compile-time tests: every client this package hands out is the `QueryClient`
 * it exports, so code can name that type once and pass the client on. Checked by
 * `tsc` (the package's `typecheck`); the bodies are never called at runtime.
 */

import { MutationCache as CoreMutationCache, QueryCache as CoreQueryCache, QueryClient as CoreQueryClient } from '@tanstack/query-core'
import { useContext } from '@pyreon/core'
import { describe, expectTypeOf, it } from 'vitest'
import {
  MutationCache,
  provideQueryClient,
  QueryCache,
  QueryClient,
  QueryClientContext,
  type QueryClientProviderProps,
  useMutation,
  useQueryClient,
  type UseSSEOptions,
  type UseStreamOptions,
  type UseSubscriptionOptions,
} from '../index'

const save = async (): Promise<number> => 1

describe('the client the package hands out is its exported QueryClient', () => {
  it('useQueryClient, and the context', () => {
    const typeOnly = () => {
      expectTypeOf(useQueryClient()).toEqualTypeOf<QueryClient>()
      expectTypeOf(useContext(QueryClientContext)).toEqualTypeOf<QueryClient | null>()
    }
    void typeOnly
  })

  it('the callbacks that receive a client', () => {
    expectTypeOf<Parameters<UseSubscriptionOptions['onMessage']>[1]>().toEqualTypeOf<QueryClient>()
    expectTypeOf<Parameters<NonNullable<UseSSEOptions<string>['onMessage']>>[1]>().toEqualTypeOf<QueryClient>()
    expectTypeOf<Parameters<NonNullable<UseStreamOptions<string>['onEvent']>>[1]>().toEqualTypeOf<QueryClient>()
  })

  it('takes the `transfer` option, as a client made with `new QueryClient()` does', () => {
    const typeOnly = () => useQueryClient().prefetchQuery({ queryKey: ['user'], queryFn: save, transfer: false })
    void typeOnly
  })

  it('the client TanStack passes to a mutation', () => {
    const typeOnly = () => {
      useMutation({
        mutationFn: save,
        onSuccess: (_data, _variables, _result, context) => {
          expectTypeOf(context.client).toExtend<QueryClient>()
        },
      })
    }
    void typeOnly
  })
})

describe('a client or cache made with TanStack’s own class', () => {
  it('fits everywhere the package takes one, and both directions agree', () => {
    expectTypeOf<CoreQueryClient>().toExtend<QueryClient>()
    expectTypeOf<QueryClient>().toExtend<CoreQueryClient>()
    expectTypeOf<CoreQueryCache>().toExtend<QueryCache>()
    expectTypeOf<CoreMutationCache>().toExtend<MutationCache>()
    expectTypeOf<CoreQueryClient>().toExtend<Parameters<typeof provideQueryClient>[0]>()
    expectTypeOf<CoreQueryClient>().toExtend<QueryClientProviderProps['client']>()
  })
})
