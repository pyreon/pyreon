import type { Props } from '@pyreon/core'
import { Link, RouterView } from '@pyreon/router'

/** Root layout — a nav + the matched page. */
export function layout(_props: Props) {
  return (
    <div id="layout">
      <nav>
        <Link to="/" data-testid="nav-home">Home</Link>
        <Link to="/posts/1" data-testid="nav-post">Post 1</Link>
        <Link to="/stream" data-testid="nav-stream">Stream</Link>
        <Link to="/secret" data-testid="nav-secret">Secret</Link>
      </nav>
      <main>
        <RouterView />
      </main>
    </div>
  )
}
