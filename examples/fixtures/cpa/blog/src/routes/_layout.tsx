import { RouterView } from '@pyreon/router'
import { ColorModeToggle } from '@pyreon/zero/color-mode'
import { Link } from '@pyreon/zero/link'

export function layout() {
  return (
    <>
      <header class="site-header">
        <div class="site-header-inner">
          <Link
            to="/"
            class="site-logo"
          >
            Blog
          </Link>
          <nav class="site-nav">
            <Link
              to="/"
              prefetch="intent"
              exactActiveClass="nav-active"
            >
              Home
            </Link>
            <Link
              to="/blog"
              prefetch="intent"
              activeClass="nav-active"
            >
              All posts
            </Link>
            <Link
              to="/about"
              prefetch="intent"
              exactActiveClass="nav-active"
            >
              About
            </Link>
            <a
              href="/blog/rss.xml"
              title="RSS feed"
            >
              RSS
            </a>
            <ColorModeToggle />
          </nav>
        </div>
      </header>

      <main class="site-main">
        <div class="site-main-inner">
          <RouterView />
        </div>
      </main>

      <footer class="site-footer">Built with Pyreon Zero.</footer>
    </>
  )
}
