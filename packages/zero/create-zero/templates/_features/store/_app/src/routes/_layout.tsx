import { QueryClientProvider } from '@pyreon/query'
import { RouterView } from '@pyreon/router'
import { ColorModeToggle } from '@pyreon/zero/color-mode'
import { Link } from '@pyreon/zero/link'

import { getQueryClient } from '../lib/query-client'
import { useAppStore } from '../stores/app'

export function layout() {
  const app = useAppStore()
  const sidebarOpen = app.store.sidebarOpen
  const toggleSidebar = app.store.toggleSidebar

  return (
    <QueryClientProvider client={getQueryClient()}>
      <header class="app-header">
        <div class="app-header-inner">
          <Link
            to="/"
            class="app-logo"
          >
            <span class="logo-mark">Z</span>
            <span>Zero</span>
          </Link>
          <nav class="app-nav">
            <Link
              to="/"
              prefetch="viewport"
              exactActiveClass="nav-active"
            >
              Home
            </Link>
            <Link
              to="/counter"
              prefetch="intent"
              exactActiveClass="nav-active"
            >
              Counter
            </Link>
            <Link
              to="/posts"
              prefetch="intent"
              activeClass="nav-active"
            >
              Posts
            </Link>
            <Link
              to="/about"
              prefetch="intent"
              exactActiveClass="nav-active"
            >
              About
            </Link>
            <Link
              to="/dashboard"
              prefetch="intent"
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
            <ColorModeToggle class="theme-toggle" />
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
