/**
 * The app of `query-transfer.browser.test.ts`, shared by the server
 * (`transfer-server.ts`) and the bundled client (`transfer-client.ts`), as an
 * app shares its routes. `/fresh` and `/stale` differ only in `staleTime`;
 * `/late` renders its query in a Suspense boundary the stream sends last.
 */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { h, isServer, Suspense } from '@pyreon/core'
import { type RouteRecord, RouterView } from '@pyreon/router'
import { defineQueryClient, QueryClient, QueryClientProvider, queryOptions, useQuery } from '@pyreon/query'

export interface Post {
  title: string
  servedBy: 'server' | 'browser'
}

/** On the server the data is read in the process; in the browser over HTTP, where the server counts it. */
const readPost = async (): Promise<Post> =>
  isServer
    ? { title: 'Hello </script><b>world</b>', servedBy: 'server' }
    : ((await (await fetch('/api/post')).json()) as Post)

const postQuery = (staleTime: number) => queryOptions({ queryKey: ['post', { staleTime }], queryFn: readPost, staleTime })

const getQueryClient = defineQueryClient(() => new QueryClient())

const PostView: ComponentFn<{ staleTime: number }> = (props) => {
  const post = useQuery(() => postQuery(props.staleTime))

  return h('p', { id: 'post' }, () => {
    const data = post.data()

    return data === undefined ? 'pending' : `${data.title} (${data.servedBy})`
  })
}

/** The late part: on the server it takes a while; in the browser it is there at once. */
const LateView: ComponentFn<{ staleTime: number }> = (props) => {
  if (!isServer) return h(PostView, props)
  const late = async (): Promise<VNodeChild> => {
    await new Promise<void>((r) => setTimeout(r, 30))
    await getQueryClient().prefetchQuery(postQuery(props.staleTime))

    return h(PostView, props)
  }

  return h(late as unknown as ComponentFn, null)
}

const page = (path: string, staleTime: number): RouteRecord => ({
  path,
  component: () => h(PostView, { staleTime }),
  loader: async () => {
    await getQueryClient().prefetchQuery(postQuery(staleTime))
  },
})

export const routes: RouteRecord[] = [
  page('/fresh', 60_000),
  page('/stale', 0),
  { path: '/late', component: () => h(Suspense, { fallback: h('i', null, 'loading') }, h(LateView, { staleTime: 60_000 })) },
]

export const App: ComponentFn = () => h(QueryClientProvider, { client: getQueryClient() }, h('main', null, h(RouterView, null)))
