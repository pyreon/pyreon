import type { ApiContext } from '@pyreon/zero/api-routes'

/** An OpenID Connect provider for `/oidc`. Its page asks for one click and sends the user back. */
export function GET({ request }: ApiContext): Response {
  const { origin, pathname, searchParams } = new URL(request.url)
  const issuer = `${origin}/api/provider`
  if (pathname.endsWith('/openid-configuration')) {
    return Response.json({ issuer, authorization_endpoint: `${issuer}/login`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/jwks` })
  }
  const back = new URLSearchParams({ code: `for-${searchParams.get('state')}`, state: searchParams.get('state') ?? '' })

  return new Response(`<a href="${origin}/oidc?${back}">Continue</a>`, { headers: { 'content-type': 'text/html' } })
}

export const POST = (): Response => Response.json({ access_token: 'at', token_type: 'Bearer' })
