/**
 * /gate-nav-probe — client navigations into gated routes (#5084), for the
 * ssr-node e2e. Both targets have a server loader, so a click fetches
 * `/_pyreon/data?path=<page>` and the page's gate answers that request:
 *
 * - `/members?tab=1` — a redirecting `_layout` gate → a client navigation to
 *   `/about?next=/members?tab=1`, no reload.
 * - `/guarded` — a 401 gate → a document load of `/guarded`, which shows the
 *   gate's own 401 answer (what a full page load shows).
 * - `/guard-not-found` — a page guard that throws `notFound()` (#5114) → a
 *   document load of `/guard-not-found`: the server renders the app's
 *   not-found page inside the root layout.
 * - `/guard-not-found-client` — a guard that denies only in the browser → a
 *   document load; the server renders the real page, which stays.
 */
import { RouterLink } from '@pyreon/router'

export default function GateNavProbe() {
  return (
    <main data-testid="gate-nav-probe">
      <RouterLink to="/members?tab=1" data-testid="nav-members">
        Members
      </RouterLink>
      <RouterLink to="/guarded" data-testid="nav-guarded">
        Guarded
      </RouterLink>
      <RouterLink to="/guard-not-found" data-testid="nav-guard-not-found">
        Guard not found
      </RouterLink>
      <RouterLink to="/guard-not-found-client" data-testid="nav-guard-not-found-client">
        Guard not found (browser only)
      </RouterLink>
    </main>
  )
}
