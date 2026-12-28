// `useOidc` (@pyreon/auth) → the native OIDC session container.
//
// One shared screen — sign in, show who, sign out at the provider — must lower with ZERO warnings on
// both targets and COMPILE (stub-typechecked here; the real-SDK lanes run the same probes). The
// shapes an author actually writes are covered on purpose: a status comparison (`=== 'signedIn'`)
// compiles only because native `status` is a String, and `signOut({ endProviderSession })` only
// because the receiver rewrites the object literal into a labelled argument.
import { describe, expect, it } from 'vitest'
import { transform, transformOrRefusal, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'

const SCREEN = `import { useOidc } from '@pyreon/auth'
import { Stack, Text, Button, Show } from '@pyreon/primitives'

const ISSUER = 'https://accounts.example.com'

export function Account() {
  const auth = useOidc({
    issuer: ISSUER,
    clientId: 'app',
    redirectUri: 'https://app.example.com/callback',
    nativeRedirectUri: 'com.example.app:/oauth',
    scope: 'openid profile email offline_access',
    postLogoutRedirectUri: 'com.example.app:/bye',
    authorizationParams: { prompt: 'consent' },
  })
  return (
    <Stack>
      <Text>{auth.status()}</Text>
      <Show when={auth.isAuthenticated()}>
        <Text>{auth.claim('email') ?? auth.subject() ?? ''}</Text>
        <Button onPress={() => auth.refresh()}>Refresh</Button>
        <Button onPress={() => auth.signOut({ endProviderSession: true })}>Sign out everywhere</Button>
        <Button onPress={() => auth.signOut()}>Sign out</Button>
      </Show>
      <Show when={auth.status() !== 'signedIn'}>
        <Button onPress={() => auth.signIn()}>Sign in</Button>
      </Show>
      <Show when={auth.error() !== undefined}>
        <Text>{auth.error() ?? ''}</Text>
      </Show>
    </Stack>
  )
}
`

const swift = () => transform(SCREEN, { target: 'swift' })
const kotlin = () => transform(SCREEN, { target: 'kotlin' })

describe('useOidc → PyreonOidcAuth', () => {
  it('lowers with zero warnings on both targets', () => {
    expect(swift().warnings).toEqual([])
    expect(kotlin().warnings).toEqual([])
  })

  it('bakes the static config into the native initialiser, using the native redirect', () => {
    const s = swift().code
    expect(s).toContain(
      '@State private var auth = PyreonOidcAuth(issuer: "https://accounts.example.com", clientId: "app", redirectUri: "com.example.app:/oauth", scope: "openid profile email offline_access", postLogoutRedirectUri: "com.example.app:/bye", authorizationParams: ["prompt": "consent"])',
    )
    const k = kotlin().code
    expect(k).toContain(
      'val auth = rememberPyreonOidcAuth(issuer = "https://accounts.example.com", clientId = "app", redirectUri = "com.example.app:/oauth", scope = "openid profile email offline_access", postLogoutRedirectUri = "com.example.app:/bye", authorizationParams = mapOf("prompt" to "consent"))',
    )
    expect(s).not.toContain('https://app.example.com/callback')
  })

  it('reads accessors as properties (Kotlin: Compose state) and keeps the calls', () => {
    const s = swift().code
    expect(s).toContain('auth.status')
    expect(s).not.toContain('auth.status()')
    expect(s).toContain('auth.isAuthenticated')
    expect(s).toContain('auth.claim("email")')
    expect(s).toContain('auth.signOut(endProviderSession: true)')
    expect(s).toContain('auth.signIn()')
    const k = kotlin().code
    expect(k).toContain('auth.status.value')
    expect(k).not.toMatch(/auth\.isAuthenticated\.value/)
    expect(k).toContain('auth.signOut(endProviderSession = true)')
    expect(k).toContain('auth.error.value')
  })

  it.skipIf(!isSwiftcAvailable())('the Swift emit typechecks', () => {
    const r = validateSwiftWithStubs(swift().code)
    expect(r.ok, r.ok ? '' : String(r.error)).toBe(true)
  })

  it.skipIf(!isKotlincAvailable())('the Kotlin emit compiles', () => {
    const r = validateKotlin(kotlin().code)
    expect(r.ok, r.ok ? '' : String(r.error)).toBe(true)
  }, 180_000)
})

describe('useOidc config the native initialiser cannot bake', () => {
  const screen = (opts: string) => `import { useOidc } from '@pyreon/auth'
import { Text } from '@pyreon/primitives'
export function A(props: { issuer: string }) {
  const auth = useOidc(${opts})
  return <Text>{auth.status()}</Text>
}
`
  const cases: [string, string, RegExp][] = [
    ['a runtime issuer', `{ issuer: props.issuer, clientId: 'a', redirectUri: 'x:/cb' }`, /`issuer` must be a string literal/],
    ['an insecure issuer', `{ issuer: 'http://idp.example', clientId: 'a', redirectUri: 'x:/cb' }`, /`issuer` must be https/],
    ['a missing clientId', `{ issuer: 'https://idp.example', redirectUri: 'x:/cb' }`, /`clientId` is required/],
    ['a reserved parameter', `{ issuer: 'https://idp.example', clientId: 'a', redirectUri: 'x:/cb', authorizationParams: { state: 'x' } }`, /cannot set "state"/],
    ['a redirect URI the matcher refuses', `{ issuer: 'https://idp.example', clientId: 'a', redirectUri: 'x:/cb', nativeRedirectUri: 'com.bücher.app:/cb' }`, /cannot be matched safely.*punycode/],
    ['response_mode (form_post would drop the binding cookie)', `{ issuer: 'https://idp.example', clientId: 'a', redirectUri: 'x:/cb', authorizationParams: { response_mode: 'form_post' } }`, /cannot set "response_mode"/],
    ['a non-literal options object', `makeOptions()`, /must be an object literal/],
    ['an unknown option', `{ issuer: 'https://idp.example', clientId: 'a', redirectUri: 'x:/cb', clientSecret: 's' }`, /`clientSecret` is not a useOidc option/],
    ['a session class that does not exist', `{ issuer: 'https://idp.example', clientId: 'a', redirectUri: 'x:/cb', sessionAccessibility: 'always' }`, /`sessionAccessibility` must be one of/],
    ['a runtime session class', `{ issuer: 'https://idp.example', clientId: 'a', redirectUri: 'x:/cb', sessionAccessibility: props.issuer }`, /`sessionAccessibility` must be one of/],
  ]
  for (const [what, opts, msg] of cases) {
    it(`${what} is reported and nothing half-configured is emitted`, () => {
      for (const target of ['swift', 'kotlin'] as const) {
        const r = transformOrRefusal(screen(opts), { target })
        // `auth` is read by the view: the compile is refused with the reason (#5162), not emitted reading nothing.
        expect(r.refused, target).toMatch(/^\[Pyreon\] `auth` is read in A/)
        expect(r.warnings.join('\n'), target).toMatch(msg)
        expect(r.code, target).not.toMatch(/PyreonOidcAuth\(|rememberPyreonOidcAuth\(/)
      }
    })
  }

  it('warns about two providers on one native redirect URI (OAuth mix-up), and not about one per provider', () => {
    const two = (a: string, b: string) => `import { useOidc } from '@pyreon/auth'
import { Text } from '@pyreon/primitives'
export function A() {
  const google = useOidc({ issuer: 'https://accounts.google.com', clientId: 'g', redirectUri: 'https://app.example/cb/google', nativeRedirectUri: '${a}' })
  const evil = useOidc({ issuer: 'https://evil.example', clientId: 'e', redirectUri: 'https://app.example/cb/evil', nativeRedirectUri: '${b}' })
  return <Text>{google.status() + evil.status()}</Text>
}
`
    for (const target of ['swift', 'kotlin'] as const) {
      const shared = transform(two('com.example.app:/oauth', 'Com.Example.App:///oauth'), { target })
      expect(shared.warnings.join('\n'), target).toMatch(/share the native redirect URI Com\.Example\.App:\/\/\/oauth.*own `nativeRedirectUri`/)
      // Still emitted: whether both providers send `iss` is decided at run time.
      expect(shared.code, target).toMatch(/PyreonOidcAuth\(issuer: "https:\/\/evil\.example"|rememberPyreonOidcAuth\(issuer = "https:\/\/evil\.example"/)
      const own = transform(two('com.example.app:/oauth/google', 'com.example.app:/oauth/evil'), { target })
      expect(own.warnings, target).toEqual([])
    }
  })

  it('starts the launch refresh when the view appears on iOS (Compose: rememberPyreonOidcAuth does it)', () => {
    expect(swift().code).toContain('.onAppear { auth.start() }')
  })

  it('loopback http is accepted (local development provider)', () => {
    const r = transform(screen(`{ issuer: 'http://localhost:8080/realms/dev', clientId: 'a', redirectUri: 'x:/cb' }`), { target: 'swift' })
    expect(r.warnings).toEqual([])
    expect(r.code).toContain('PyreonOidcAuth(issuer: "http://localhost:8080/realms/dev"')
  })

  it('warns when the native apps would reuse a web https redirect', () => {
    const r = transform(screen(`{ issuer: 'https://idp.example', clientId: 'a', redirectUri: 'https://app.example/cb' }`), { target: 'kotlin' })
    expect(r.warnings.join('\n')).toMatch(/no `nativeRedirectUri`/)
    expect(r.code).toContain('redirectUri = "https://app.example/cb"')
  })

  it('web-only options are ignored natively, silently', () => {
    const r = transform(screen(`{ issuer: 'https://idp.example', clientId: 'a', redirectUri: 'x:/cb', flows: undefined, fetch: undefined, timeoutMs: 5000 }`), { target: 'swift' })
    expect(r.warnings).toEqual([])
  })

  it('a per-call postLogoutRedirectUri on signOut is reported, not dropped', () => {
    const src = `import { useOidc } from '@pyreon/auth'
import { Button } from '@pyreon/primitives'
export function A() {
  const auth = useOidc({ issuer: 'https://idp.example', clientId: 'a', redirectUri: 'x:/cb' })
  return <Button onPress={() => auth.signOut({ postLogoutRedirectUri: 'x:/bye' })}>out</Button>
}
`
    expect(transform(src, { target: 'swift' }).warnings.join('\n')).toMatch(/take `postLogoutRedirectUri` once, in the useOidc options/)
  })

  it('revokeTokens on signOut is reported: native always revokes when the provider advertises it', () => {
    const src = `import { useOidc } from '@pyreon/auth'
import { Button } from '@pyreon/primitives'
export function A() {
  const auth = useOidc({ issuer: 'https://idp.example', clientId: 'a', redirectUri: 'x:/cb' })
  return <Button onPress={() => auth.signOut({ revokeTokens: false })}>out</Button>
}
`
    for (const target of ['swift', 'kotlin'] as const) {
      expect(transform(src, { target }).warnings.join('\n')).toMatch(/native sign-out always revokes the tokens/)
    }
  })

  it('pending() is named, with the read that works on every target', () => {
    const src = (read: string) => `import { useOidc } from '@pyreon/auth'
import { Button } from '@pyreon/primitives'
export function A() {
  const auth = useOidc({ issuer: 'https://idp.example', clientId: 'a', redirectUri: 'x:/cb' })
  return <Button disabled={${read}} onPress={() => auth.signIn()}>in</Button>
}
`
    for (const target of ['swift', 'kotlin'] as const) {
      for (const read of ['auth.pending()', '() => auth.pending()', 'auth.pending']) {
        expect(transform(src(read), { target }).warnings, `${target} ${read}`).toEqual([
          "useOidc: auth.pending() is not available on iOS and Android yet. Write `auth.status() === 'signingIn'`, which reads the same on every target.",
        ])
      }
      expect(transform(src("auth.status() === 'signingIn'"), { target }).warnings).toEqual([])
    }
  })
})

// #4981 / #4987 review: a TS app can choose the Keychain class of the native session store.
describe('useOidc sessionAccessibility', () => {
  const screen = (extra: string) => `import { useOidc } from '@pyreon/auth'
import { Text } from '@pyreon/primitives'
export function A() {
  const auth = useOidc({ issuer: 'https://idp.example', clientId: 'a', redirectUri: 'com.example.app:/cb'${extra} })
  return <Text>{auth.status()}</Text>
}
`
  it('lowers to the session store with that class on Swift, and typechecks', () => {
    const r = transform(screen(`, sessionAccessibility: 'afterFirstUnlock'`), { target: 'swift' })
    expect(r.warnings).toEqual([])
    expect(r.code).toContain('store: KeychainSecureBackend(service: "com.pyreon.auth", accessibility: .afterFirstUnlock))')
    const v = validateSwiftWithStubs(r.code)
    expect(v.ok, v.ok ? '' : String(v.error)).toBe(true)
  })

  it('lowers to the factory argument on Kotlin, and compiles', () => {
    const r = transform(screen(`, sessionAccessibility: 'whenUnlockedThisDeviceOnly'`), { target: 'kotlin' })
    expect(r.warnings).toEqual([])
    expect(r.code).toContain('sessionAccessibility = PyreonSecureAccessibility.whenUnlockedThisDeviceOnly)')
    const v = validateKotlin(r.code)
    expect(v.ok, v.ok ? '' : String(v.error)).toBe(true)
  }, 180_000)

  it('absent or undefined keeps the default store, with no warning', () => {
    for (const extra of ['', ', sessionAccessibility: undefined']) {
      for (const target of ['swift', 'kotlin'] as const) {
        const r = transform(screen(extra), { target })
        expect(r.warnings, `${target} ${extra}`).toEqual([])
        expect(r.code).not.toMatch(/KeychainSecureBackend|sessionAccessibility/)
      }
    }
  })
})
