/** The example "Who is signed in" of the router's docs: one loader that asks on the server and in the browser. */
import { type ComponentFn, h } from '@pyreon/core'
import { isServer } from '@pyreon/reactivity'
import { redirect, type RouteRecord, RouterView, useLoaderData } from '@pyreon/router'

interface User {
  name: string
}

const api = isServer ? 'http://localhost:4000' : ''

async function getUser(request?: Request): Promise<User | null> {
  const cookie = request?.headers.get('cookie')
  const answer = await fetch(`${api}/api/me`, cookie ? { headers: { cookie } } : {})
  if (answer.status === 401) return null
  if (!answer.ok) throw new Error(`/api/me answered ${answer.status}`)

  return answer.json() as Promise<User>
}

const MembersLayout: ComponentFn = () => {
  const user = useLoaderData<User>()

  return h('main', null, h('h1', null, () => user().name), h(RouterView, null))
}

// pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: an unmatched URL must stay unmatched
export const routes: RouteRecord[] = [
  { path: '/', component: () => h('p', null, 'Home') },
  { path: '/login', component: () => h('p', null, 'Login') },
  {
    path: '/members',
    component: MembersLayout,
    gcTime: 0,
    loader: async ({ request }) => {
      const user = await getUser(request)
      if (!user) redirect('/login')

      return user
    },
    children: [
      { path: 'orders', component: () => h('p', null, 'Orders') },
      { path: 'invoices', component: () => h('p', null, 'Invoices') },
    ],
  },
]

/** The API: it knows a visitor by the cookie. `jar` is the cookie that a browser adds to every request itself. */
export function answerAsApi(jar: () => string) {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    asked.push(url)
    const cookie = jar() || new Headers(init?.headers).get('cookie')

    return cookie === 'sid=ada' ? Response.json({ name: 'Ada' }) : new Response(null, { status: 401 })
  })

  return asked
}
