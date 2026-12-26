/**
 * One table for `bearer()`'s origin boundary, run in Node with and without an
 * inbound request (`origin-boundary.test.ts`) and in real browsers
 * (`origin-boundary.browser.test.ts`): the answer must not depend on where the
 * client runs.
 *
 * `own` is the origin a relative URL lands on there. `sent` says whether the
 * request stays on the `baseUrl` origin, so whether it carries the token.
 */
export interface OriginCase {
  baseUrl: string
  path: string
  sent: boolean
}

export function originCases(own: string): OriginCase[] {
  return [
    // A root base: every path is under it, and a network-path reference is not a path.
    { baseUrl: '/', path: '/users', sent: true },
    { baseUrl: '/', path: 'users', sent: true },
    { baseUrl: '/', path: '/', sent: true },
    { baseUrl: '/', path: `${own}/users`, sent: true },
    { baseUrl: '/', path: '//other.test/users', sent: false },
    { baseUrl: '/', path: '/\\other.test/users', sent: false },
    { baseUrl: '/', path: '\\/other.test/users', sent: false },
    { baseUrl: '/', path: '\\\\other.test/users', sent: false },
    { baseUrl: '/', path: '/\t/other.test/users', sent: false },
    { baseUrl: '/', path: '/\n/other.test/users', sent: false },
    { baseUrl: '/', path: 'https://other.test/users', sent: false },
    { baseUrl: '/', path: 'HTTPS://OTHER.TEST/users', sent: false },

    // A path base: the join keeps every one of these under it.
    { baseUrl: '/api', path: 'users', sent: true },
    { baseUrl: '/api', path: '//other.test/users', sent: true },
    { baseUrl: '/api/', path: '/\\other.test/users', sent: true },
    { baseUrl: '/api', path: `${own}/elsewhere`, sent: true },
    { baseUrl: '/api', path: 'https://other.test/users', sent: false },

    // An absolute base: scheme, host and port decide together.
    { baseUrl: 'https://api.test', path: 'users', sent: true },
    { baseUrl: 'https://api.test', path: '//other.test/users', sent: true },
    { baseUrl: 'https://api.test/v1/', path: 'https://api.test/v2', sent: true },
    { baseUrl: 'https://api.test', path: 'https://API.test:443/users', sent: true },
    { baseUrl: 'https://api.test', path: 'https://api.test:8443/users', sent: false },
    { baseUrl: 'https://api.test', path: 'http://api.test/users', sent: false },
    { baseUrl: 'https://api.test', path: 'https://api.test.other.test/users', sent: false },
    { baseUrl: 'https://api.test', path: 'https://api.test@other.test/users', sent: false },
    { baseUrl: 'https://api.test', path: `${own}/users`, sent: false },
  ]
}

/**
 * Custom schemes: the URL parser reports the origin of each of these as the
 * text `null`, so the scheme and host decide. Independent of where it runs.
 */
export const customSchemeCases: OriginCase[] = [
  { baseUrl: 'app://local/api', path: 'users', sent: true },
  { baseUrl: 'app://local/api', path: 'app://local/elsewhere', sent: true },
  { baseUrl: 'app://local/api', path: '//other.test/users', sent: true },
  { baseUrl: 'capacitor://localhost/api', path: '/users', sent: true },
  { baseUrl: 'http+unix://%2Frun%2Fapi.sock/v1', path: 'users', sent: true },
  { baseUrl: 'app://local/api', path: 'app://other/users', sent: false },
  { baseUrl: 'app://local/api', path: 'app://local:81/users', sent: false },
  { baseUrl: 'app://local/api', path: 'app://local@other/users', sent: false },
  { baseUrl: 'app://local/api', path: 'capacitor://local/users', sent: false },
  { baseUrl: 'app://local/api', path: 'https://local/users', sent: false },
  { baseUrl: 'http+unix://%2Frun%2Fapi.sock/v1', path: 'http+unix://%2Frun%2Fother.sock/v1', sent: false },
  { baseUrl: '/', path: 'app://local/users', sent: false },
  // Without a host there is nothing to compare: two of them never match.
  { baseUrl: 'app:///api', path: 'users', sent: false },
  { baseUrl: 'app:///api', path: 'file:///api/users', sent: false },
]
