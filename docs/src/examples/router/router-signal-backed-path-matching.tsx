import { For } from '@pyreon/core'
import { createRouter, RouterLink, RouterProvider, RouterView, useParams } from '@pyreon/router'

const Home = () => <p>Choose a book.</p>

function Book() {
  const params = useParams<{ id: string }>()

  return <p>You are reading book {params.id}.</p>
}

const NotFound = () => <p>There is no page at this address.</p>

const links = [
  { to: '/', label: 'Home' },
  { to: '/books/1', label: 'Book 1' },
  { to: '/books/2', label: 'Book 2' },
  { to: '/missing', label: 'Broken link' },
]

/**
 * Follow the links: the first route whose pattern fits the path is shown.
 * `mode: 'memory'` keeps the path inside this example; an app leaves it out.
 */
export default function RouterSignalBackedPathMatching() {
  const router = createRouter({
    mode: 'memory',
    routes: [
      { path: '/', component: Home },
      { path: '/books/:id', component: Book },
      { path: '(.*)', component: NotFound },
    ],
  })

  return (
    <RouterProvider router={router}>
      <div class="col">
        <nav class="row" aria-label="Example">
          <For each={links} by={(link) => link.to}>
            {(link) => <RouterLink to={link.to}>{link.label}</RouterLink>}
          </For>
          <button onClick={() => router.back()}>Back</button>
        </nav>
        <div class="card">
          <div class="muted">Path: {router.currentRoute().path}</div>
          <RouterView />
        </div>
      </div>
    </RouterProvider>
  )
}
