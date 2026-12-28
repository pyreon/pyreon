import { h } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import { providerCases } from '@pyreon/test-utils/provider-cases'
import { HydrationBoundary, IsRestoringProvider, QueryClient, QueryClientProvider, QueryErrorResetBoundary } from '../index'
import { PersistQueryClientProvider } from '../persist'

const client = (children: VNodeChild) => h(QueryClientProvider, { client: new QueryClient() }, children)
const persister = { persistClient: () => {}, restoreClient: () => undefined, removeClient: () => {} }

providerCases('<QueryClientProvider>', client)
providerCases('<HydrationBoundary>', (children) => client(h(HydrationBoundary, null, children)))
providerCases('<QueryErrorResetBoundary>', (children) => client(h(QueryErrorResetBoundary, null, children)))
providerCases('<IsRestoringProvider>', (children) => h(IsRestoringProvider, { value: false }, children))
providerCases('<PersistQueryClientProvider>', (children) => h(PersistQueryClientProvider, { client: new QueryClient(), persistOptions: { persister } }, children))
