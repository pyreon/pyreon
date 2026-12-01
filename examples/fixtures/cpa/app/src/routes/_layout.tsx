import { QueryClientProvider } from '@pyreon/query'
import { RouterView } from '@pyreon/router'
import { Link } from '@pyreon/zero/link'
import { ThemeToggle } from '@pyreon/zero/theme'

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
