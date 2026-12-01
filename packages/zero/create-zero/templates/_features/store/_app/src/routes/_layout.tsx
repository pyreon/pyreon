import { QueryClient, QueryClientProvider } from '@pyreon/query'
import { RouterView } from '@pyreon/router'
import { Link } from '@pyreon/zero/link'
import { ThemeToggle } from '@pyreon/zero/theme'

import { useAppStore } from '../stores/app'

export function layout() {
  // Created HERE, not at module scope. A module is evaluated once per server
  // process, so a module-level client would be one cache shared by every
  // request: data one visitor's query fetched would be rendered for the next.
  // This layout (it has no loader) runs once per server request and once per
  // app in the browser: navigation re-renders the routes inside it, not it.
  const queryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: 30000 } },
  })

  const app = useAppStore()
  const sidebarOpen = app.store.sidebarOpen
  const toggleSidebar = app.store.toggleSidebar

  return (
    <QueryClientProvider client={queryClient}>
      <header class="app-header">
        <div class="app-header-inner">
          <Link
            href="/"
            class="app-logo"
          >
            <span class="logo-mark">Z</span>
            <span>Zero</span>
          </Link>
          <nav class="app-nav">
            <Link
              href="/"
              prefetch="viewport"
              exactActiveClass="nav-active"
            >
              Home
            </Link>
            <Link
              href="/counter"
              prefetch="hover"
              exactActiveClass="nav-active"
            >
              Counter
            </Link>
            <Link
              href="/posts"
              prefetch="hover"
              activeClass="nav-active"
            >
              Posts
            </Link>
            <Link
              href="/about"
              prefetch="hover"
              exactActiveClass="nav-active"
            >
              About
            </Link>
            <Link
              href="/dashboard"
              prefetch="hover"
              exactActiveClass="nav-active"
            >
              Dashboard
            </Link>
            <button
              type="button"
              class="sidebar-toggle"
              onClick={toggleSidebar}
              title="Toggle sidebar"
            >
              {() => (sidebarOpen() ? '◀' : '▶')}
            </button>
            <ThemeToggle class="theme-toggle" />
          </nav>
        </div>
      </header>

      <main class="app-main">
        <RouterView />
      </main>

      <footer class="app-footer">Built with Pyreon Zero — signal-based, fine-grained.</footer>
    </QueryClientProvider>
  )
}
