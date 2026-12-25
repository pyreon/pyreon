/**
 * A page that holds its own gate and reads the session and the CSP nonce in its
 * component. Both hooks answer on the server only (`null` and `''` in the
 * browser), and the browser loads their modules: they must run there.
 */
import { signal } from '@pyreon/reactivity'
import { useLoaderData } from '@pyreon/router'
import { useNonce } from '@pyreon/zero/csp'
import { requireUser, useSession } from '@pyreon/zero/session'

export const middleware = requireUser({ redirectTo: '/about' })

export default function AccountPage() {
  const data = useLoaderData<{ user: string }>()
  const session = useSession()
  const nonce = useNonce()
  const seen = signal('not asked')

  return (
    <main data-testid="account">
      <p data-testid="account-user">{data()?.user}</p>
      <button
        type="button"
        data-testid="account-ask"
        onClick={() => seen.set(session === null && nonce === '' ? 'server only' : 'in the browser')}
      >
        Where is the session?
      </button>
      <p data-testid="account-seen">{seen()}</p>
    </main>
  )
}
