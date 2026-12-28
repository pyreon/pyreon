import { RouterView } from '@pyreon/router'
import { ColorModeToggle } from '@pyreon/zero/color-mode'
import { Link } from '@pyreon/zero/link'

/**
 * Public marketing layout. Wraps `/`, `/login`, `/signup` — anything outside
 * `/app/*`. The auth-gated `app/_layout.tsx` provides its own sidebar shell.
 */
export function layout() {
  return <RouterView />
}

export function MarketingHeader() {
  return (
    <header class="marketing-header">
      <Link
        to="/"
        class="marketing-logo"
      >
        Dashboard
      </Link>
      <nav class="marketing-nav">
        <Link to="/login">Sign in</Link>
        <Link
          to="/signup"
          class="btn btn-primary"
        >
          Get started
        </Link>
        <ColorModeToggle />
      </nav>
    </header>
  )
}
