import { Link, RouterView } from '@pyreon/router'
import { Toaster } from '@pyreon/toast'
import { useProfile } from '../state'

/** Outside the page: it shows the user too, and nothing in here is written for a sign-out. */
export function layout() {
  const { store } = useProfile()
  // Read once, at setup, as a component that was not written for a change of user does.
  const greeting = `Hello ${store.name()}`

  return (
    <div>
      <header>
        <span data-testid="header-name">{store.name()}</span>
        <span data-testid="greeting">{greeting}</span>
        <Link to="/logout" data-testid="logout-link">Sign out by a page</Link>
      </header>
      <RouterView />
      <Toaster />
    </div>
  )
}
