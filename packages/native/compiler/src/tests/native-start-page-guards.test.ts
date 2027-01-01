// The start page of a router with global guards: the app's home, and each tab's first page.
//
// The runtime judges it before it shows (`rootRefused`, asserted by the router packages' own tests). What the compiler
// owns is asserted here: the root view asks, a refused one shows what every refused route shows, a page over a refused
// root offers no way back to it, and a router without global guards emits none of this.

import { describe, expect, it } from 'vitest'
import { isKotlincAvailable, isSwiftcAvailable, isSwiftUIAvailable } from '../validate'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'
import { runtimeSwiftSources, swiftErrorLines, typecheckAgainstRealRuntime } from './real-runtime-swift'

const HEAD = `import { onMount } from '@pyreon/core'
import { Button, Tab, Tabs, Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'
import { createRouter, routerTabs, useRouter, RouterProvider, RouterView } from '@pyreon/router'
const signedIn = signal(false)
function Home() { return <Text>home</Text> }
function NotFound() { return <Text>404</Text> }
function Login() {
  const router = useRouter()
  return <Button onPress={() => { signedIn.set(true); router.replace('/') }}>Sign in</Button>
}
`

const GUARD = `beforeEach: [(to) => to.path === '/login' || signedIn()]`

const app = (options: string, wildcard = ''): string => `${HEAD}
export function App() {
  const router = createRouter({ routes: [{ path: '/', component: Home }, { path: '/login', component: Login }${wildcard}]${options} })
  onMount(() => { if (!signedIn()) router.replace('/login') })
  return <RouterProvider router={router}><RouterView /></RouterProvider>
}`

const nested = `${HEAD}
function Shell() { return <RouterView /> }
export function App() {
  const router = createRouter({ routes: [{ path: '/', component: Home }, { path: '/app', component: Shell, children: [{ path: 'login', component: Login }] }], ${GUARD} })
  return <RouterProvider router={router}><Text>Header</Text><RouterView /></RouterProvider>
}`

const tabs = `${HEAD}
export function App() {
  const router = createRouter({
    routes: [{ path: '/', component: Home }, { path: '/login', component: Login }],
    tabs: routerTabs([{ name: 'home', root: '/' }, { name: 'login', root: '/login' }]),
    ${GUARD},
  })
  return (
    <RouterProvider router={router}>
      <Tabs router={router}>
        <Tab value="home" label="Home"><RouterView /></Tab>
        <Tab value="login" label="Login"><RouterView /></Tab>
      </Tabs>
    </RouterProvider>
  )
}`

const throwing = `${HEAD}
function check(to: string): boolean { if (to === '/x') throw new Error('no'); return true }
function log(to: string) { if (to === '/x') throw new Error('no') }
export function App() {
  const router = createRouter({ routes: [{ path: '/', component: Home }], beforeEach: [check], afterEach: [log] })
  return <RouterProvider router={router}><RouterView /></RouterProvider>
}`

const guarded = app(`, ${GUARD}`)
const withWildcard = app(`, ${GUARD}`, `, { path: '*', component: NotFound }`)

const emit = (source: string, target: 'swift' | 'kotlin'): string => {
  const out = transform(source, { target })
  expect(out.warnings).toEqual([])

  return out.code
}

describe('the start page of a router with global guards', () => {
  it('Swift: the root view asks the router, and a page over a refused root has no back button', () => {
    const code = emit(guarded, 'swift')
    expect(code).toContain(
      'Group { if router.rootRefused() { Text(verbatim: "Pyreon Router: access denied to /") } else { Home() } }.frame(',
    )
    expect(code).toContain('.navigationBarBackButtonHidden(!router.canGoBack)')
  })

  it('Kotlin: the refused root comes before every route', () => {
    expect(emit(guarded, 'kotlin')).toContain(
      'when {\n      router.path.value.isEmpty() && router.rootRefused() -> Text(text = "Pyreon Router: access denied to ${__pyreonPath}")\n      PyreonRouter.matchPath(__pyreonPath, "/") != null -> Home()',
    )
  })

  it('a refused start shows the wildcard page when the app has one, as every refused route does', () => {
    expect(emit(withWildcard, 'swift')).toContain('if router.rootRefused() { NotFound() } else { Home() }')
    expect(emit(withWildcard, 'kotlin')).toContain('router.rootRefused() -> NotFound()')
  })

  it('every tab asks about its own root', () => {
    const swift = emit(tabs, 'swift')
    expect(swift).toContain('if router.rootRefused("home") { Text(verbatim: "Pyreon Router: access denied to /") } else { Home() }')
    expect(swift).toContain('if router.rootRefused("login") { Text(verbatim: "Pyreon Router: access denied to /login") } else { Login() }')
    const kotlin = emit(tabs, 'kotlin')
    for (const tab of ['home', 'login']) {
      expect(kotlin).toContain(`router.tabPath("${tab}").isEmpty() && router.rootRefused("${tab}") -> `)
    }
  })

  it('a nested table and a RouterView with siblings ask too', () => {
    expect(emit(nested, 'swift')).toContain('if router.rootRefused() {')
    expect(emit(nested, 'swift')).toContain('.navigationBarBackButtonHidden(!router.canGoBack)')
    expect(emit(nested, 'kotlin')).toContain('router.path.value.isEmpty() && router.rootRefused() -> ')
  })

  it('a router without global guards emits none of it', () => {
    for (const options of ['', ', afterEach: [(to) => { console.log(to.path) }]']) {
      for (const target of ['swift', 'kotlin'] as const) {
        const code = transform(app(options), { target }).code
        expect(code).not.toContain('rootRefused')
        expect(code).not.toContain('canGoBack')
      }
    }
  })

  it('a guard that can throw refuses, and a hook that can throw ends there', () => {
    // Kotlin exceptions need no mark at the call: the runtime catches them (router-kotlin's own tests).
    expect(emit(throwing, 'swift')).toContain(
      'PyreonRouter(beforeEach: [{ to in (try? check(to)) ?? false }], afterEach: [{ to in _ = try? log_(to) }])',
    )
  })

  it('an inline guard is private to its file, so another file can have its own', () => {
    expect(emit(guarded, 'swift')).toContain('private func __pyreonGuard0(')
    expect(emit(guarded, 'kotlin')).toContain('private fun __pyreonGuard0(')
  })

  const sources = { guarded, withWildcard, nested, tabs, throwing }
  it.skipIf(!isSwiftcAvailable())('swiftc accepts every shape', { timeout: 120_000 }, () => {
    for (const [name, source] of Object.entries(sources)) {
      expect(validateSwiftWithStubs(emit(source, 'swift')), name).toMatchObject({ ok: true })
    }
  })
  it.skipIf(!isSwiftUIAvailable())('the tab-bar shape compiles against the real SDK and the real router', { timeout: 180_000 }, () => {
    const files = [{ name: 'App.swift', code: emit(tabs, 'swift') }]
    const diagnostics = typecheckAgainstRealRuntime(files, { sources: runtimeSwiftSources() })
    expect(diagnostics === null ? '' : swiftErrorLines(diagnostics)).toBe('')
  })
  it.skipIf(!isKotlincAvailable())('kotlinc accepts every shape', { timeout: 300_000 }, () => {
    for (const [name, source] of Object.entries(sources)) {
      expect(validateKotlin(emit(source, 'kotlin')), name).toMatchObject({ ok: true })
    }
  })
})
