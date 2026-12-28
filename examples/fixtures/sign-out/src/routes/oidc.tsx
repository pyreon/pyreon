import { useOidc } from '@pyreon/auth'

/** A sign-in that leaves the app: the provider is `api/provider`, with a page of its own. */
export default function OidcPage() {
  const auth = useOidc({
    issuer: 'http://localhost:5238/api/provider',
    clientId: 'fixture',
    redirectUri: 'http://localhost:5238/oidc',
    scope: 'profile',
  })

  return (
    <main data-testid="oidc-page">
      <p data-testid="oidc-status">{() => `${auth.status()} ${auth.error() ?? ''}`.trim()}</p>
      <button type="button" data-testid="oidc-sign-in" onClick={() => auth.signIn()}>Sign in</button>
      <button type="button" data-testid="oidc-sign-out" onClick={() => auth.signOut()}>Sign out</button>
    </main>
  )
}
