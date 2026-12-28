// What a route function or a component body can run, followed through the app's own code (`route-reach.ts`).
//
// A loader that can end without a result, a component statement that sends the user away and a guard added to a router
// that exists already are compile errors. What they run is followed through what a call is given: the functions of an
// object, a key only known at run time, a parameter, a spread, a class, a re-export. A value whose contents the source
// does not say counts as run. The plain shapes are in native-route-guard-lowering.test.ts.

import { describe, expect, it } from 'vitest'
import { createModuleIndex } from '../module-index'
import { transform } from './first-party-plugins'

type Target = 'swift' | 'kotlin'
type Files = Record<string, string>
const TARGETS = ['swift', 'kotlin'] as const

const HEAD = `import { Stack, Text } from '@pyreon/primitives'
import { effect, signal } from '@pyreon/reactivity'
import { onMount } from '@pyreon/core'
import { createRouter, notFound, redirect, RouterProvider, RouterView } from '@pyreon/router'
import { defineStore } from '@pyreon/store'
import { QueryClient } from '@pyreon/query'
const authed = signal(false)
const queryClient = new QueryClient()
function Home() { return <Text>home</Text> }
`

/** Another file of the app: `login` leaves, `total` does not. */
const API = `import { redirect } from '@pyreon/router'
import { signal } from '@pyreon/reactivity'
import { defineStore } from '@pyreon/store'
const n = signal(0)
export function total(): number { return n() }
export function login(): void { if (n() === 0) redirect('/login') }
export const api = { total: () => n(), login: () => { if (n() === 0) redirect('/login') } }
export const useA = defineStore('a', () => { const t = signal(0); const login = () => { if (t() === 0) redirect('/login') }; return { t, login } })
export const late = { get me() { if (n() === 0) redirect('/login'); return 1 } }
export class Api { run(k: string) { return (this as any)[k]() } login() { redirect('/login') } }
export const holder = { get: () => api }
export const query = { queryKey: ['me'], queryFn: login }
export const calm = { a: () => 1, b: () => 2 }
`

const INDEX = `export { login as go, api as tools } from './api'
export * as ns from './api'
export { redirect as leave } from '@pyreon/router'
`

const GUARDS = `import { getActiveRouter } from '@pyreon/router'
export class Guards { install() { getActiveRouter()!.beforeEach(() => false) } log() { console.log('x') } }
export const guards = new Guards()
export const later = { install: () => { getActiveRouter()!.beforeEach(() => false) }, log: () => { console.log('x') } }
export const viaValues = () => { Object.values(later).forEach((f) => f()) }
`

const app = (routes: string, pre: string, statement = ''): string => `${HEAD}${pre}
export function App() {
  const router = createRouter({ routes: [{ path: '/', component: Home }${routes}] })
  ${statement}
  return <RouterProvider router={router}><RouterView /></RouterProvider>
}`

/** An app whose `/admin` loads with `loader`. */
const loads = (loader: string, pre = ''): string => app(`, { path: '/admin', component: Home, loader: ${loader} }`, pre)

/** An app whose `/secret` page runs `statement`, then returns `page`. */
const body = (statement: string, pre = '', page = '<Text>secret</Text>'): string =>
  app(", { path: '/secret', component: Secret }", `${pre}\nfunction Secret() {\n  ${statement}\n  return ${page}\n}`)

const compile = (source: string, target: Target): readonly string[] => {
  const files: Files = { '/app/App.tsx': source, '/app/api.ts': API, '/app/index.ts': INDEX, '/app/guards.ts': GUARDS }
  const moduleIndex = createModuleIndex({ readModule: (path) => files[path], compiledModules: ['/app/App.tsx'] })

  return transform(source, { target, filename: '/app/App.tsx', moduleIndex }).warnings
}

/** Every row of `rows` stops the compile with `why`. */
const stops = (rows: Record<string, string>, why: RegExp): void => {
  for (const [label, source] of Object.entries(rows)) {
    it.each(TARGETS)(`${label} (%s)`, (target) => {
      expect(() => compile(source, target)).toThrow(why)
    })
  }
}

const KEY = "const key = (): string => 'login'"
const from = (names: string, file = './api'): string => `import { ${names} } from '${file}'`

describe('a loader that can end without a result stops the compile', () => {
  const LOADER = /^\[Pyreon\] \/app\/App\.tsx:\d+:\d+: route "\/admin" `loader` cannot be lowered to iOS\/Android: it can end with/
  describe('through a client it gives a function to', () => {
    stops(
      {
        'an inline function': loads("() => queryClient.fetchQuery({ queryKey: ['me'], queryFn: () => { if (!authed()) redirect('/login'); return 1 } })"),
        'an inline function that throws': loads("() => queryClient.fetchQuery({ queryKey: ['me'], queryFn: () => { if (!authed()) throw new Error('no'); return 1 } })"),
        'an awaited call': loads("async () => { await queryClient.ensureQueryData({ queryKey: ['me'], queryFn: () => { redirect('/login') } }) }"),
        'a named function': loads("() => queryClient.fetchQuery({ queryKey: ['me'], queryFn: login })", from('login')),
        'a shorthand function': loads("() => queryClient.ensureQueryData({ queryKey: ['me'], queryFn })", 'function queryFn() { if (!authed()) notFound(); return 1 }'),
        'options from another file': loads('() => queryClient.fetchQuery(query)', from('query')),
        'a client made in the loader': loads("() => new QueryClient().fetchQuery({ queryKey: ['me'], queryFn: login })", from('login')),
        'a client a package made': loads("() => { const c = make(); return c.call({ task: () => { redirect('/login') } }) }", "import { make } from 'pkg'"),
        'a function of a package': loads("() => run({ task: () => { redirect('/login') } })", "import { run } from '@pyreon/rx'"),
      },
      LOADER,
    )
  })
  describe('through a parameter', () => {
    stops(
      {
        'a key it is given': loads("() => { pick(api, 'login'); return 1 }", `${from('api')}\nfunction pick(o: any, k: string) { return o[k]() }`),
        'a store and a key': loads("() => { pick(useA().store, 'login'); return 1 }", `${from('useA')}\nconst pick = (o: any, k: string) => o[k]()`),
        'every function of the object': loads('() => { all(api); return 1 }', `${from('api')}\nfunction all(o: any) { for (const f of Object.values(o)) (f as any)() }`),
        'the rest of the object': loads('() => { all(api); return 1 }', `${from('api')}\nfunction all({ total, ...rest }: any) { Object.values(rest).forEach((f: any) => f()) }`),
        'a destructured member': loads('() => { run(api); return 1 }', `${from('api')}\nfunction run({ login }: any) { login() }`),
        'a package it passes the object to': loads('() => { run(api); return 1 }', `${from('api')}\nimport { runAll } from 'pkg'\nfunction run(o: any) { runAll(o) }`),
        'what a function returns unchanged': loads('() => { (same(api) as any)[key()](); return 1 }', `${from('api')}\n${KEY}\nconst same = (x: any) => x`),
        'the options an own function runs': loads("() => call({ task: () => { redirect('/login') } })", 'function call(o: { task: () => void }) { o.task(); return 1 }'),
      },
      LOADER,
    )
  })
  describe('through a value', () => {
    stops(
      {
        'a renamed member': loads('() => { const { login: x } = api; x(); return 1 }', from('api')),
        'the rest of a store': loads('() => { const { t, ...rest } = useA().store; rest.login(); return 1 }', from('useA')),
        'a copy of a store': loads('() => { const s = { ...useA().store }; s.login(); return 1 }', from('useA')),
        'a constant key': loads('() => { (api as any)[K](); return 1 }', `${from('api')}\nconst K = 'login'`),
        'a variable set later': loads('() => { let o: any; o = api; o[key()](); return 1 }', `${from('api')}\n${KEY}`),
        'a variable another function sets': loads('() => after()', `${from('login, total')}\nlet after: any = total\nfunction setup() { after = login }`),
        'a variable set to an object': loads('() => o.login()', `${from('api, calm')}\nlet o: any = calm\nfunction setup() { o = api }`),
        'a variable set to what a function makes': loads('() => after()', "let after: any = () => 1\nfunction make() { return () => { redirect('/') } }\nfunction setup() { after = make() }"),
        'a variable set by a pattern': loads('() => after()', `${from('api')}\nlet after: any = () => 1\nfunction setup() { ({ login: after } = api) }`),
        'a member set later': loads('() => own.login()', `${from('login')}\nconst own: any = { login: () => 1 }\nfunction setup() { own.login = login }`),
        'members copied into an object': loads('() => own.login()', `${from('login')}\nconst own: any = { login: () => 1 }\nObject.assign(own, { login })`),
        'an element of a loop': loads('() => { for (const o of [api]) (o as any)[key()](); return 1 }', `${from('api')}\n${KEY}`),
        'what a method answers': loads('() => { (holder.get() as any)[key()](); return 1 }', `${from('holder')}\n${KEY}`),
        'a method that calls another by key': loads("() => { new Api().run('login'); return 1 }", from('Api')),
        'a getter': loads('() => late.me', from('late')),
        'a getter a spread reads': loads('() => { const x = { ...late }; return 1 }', from('late')),
      },
      LOADER,
    )
  })
  describe('through a re-export', () => {
    stops(
      {
        'a renamed function': loads('() => { go(); return 1 }', from('go', './index')),
        'a renamed object': loads('() => { tools.login(); return 1 }', from('tools', './index')),
        'a namespace': loads('() => { ns.api.login(); return 1 }', from('ns', './index')),
        '`redirect` itself': loads("() => { leave('/'); return 1 }", from('leave', './index')),
      },
      LOADER,
    )
  })

  it.each(TARGETS)('a loader that runs only what ends with a result compiles (%s)', (target) => {
    const calm = {
      'a variable set to a result of a function that throws': loads('() => user', "let user: any = null\nasync function fetchUser() { if (!authed()) throw new Error('no'); return { name: 'x' } }\nasync function load() { user = await fetchUser() }"),
      'a variable beside one of the same name': loads('() => user', `${from('login')}\nlet user: any = null\nfunction other() { let user: any = 1; user = login; return user }`),
      'an index into a list, beside a store that leaves': loads('() => at([1, 2], 0) + useA().store.t()', `${from('useA')}\nconst at = (xs: number[], i: number): number => xs[i]!`),
    }
    for (const [label, source] of Object.entries(calm)) expect(() => compile(source, target), label).not.toThrow()
  })

  // The loader is in the native output, and so is the name it reads: no native file declares a value of `api.ts`.
  it.each(TARGETS)('such a loader is refused only for a value of a file native does not compile (%s)', (target) => {
    const calm: Record<string, [name: string, source: string]> = {
      'a client that runs a calm function': ['total', loads("() => queryClient.fetchQuery({ queryKey: ['n'], queryFn: total })", from('total'))],
      'a named member beside one that leaves': ['api', loads('() => pick(api)', `${from('api')}\nconst pick = (o: any) => o.total()`)],
      'a key into an object without one that leaves': ['calm', loads("() => pick(calm, 'a')", `${from('calm')}\nfunction pick(o: any, k: string) { return o[k]() }`)],
    }
    for (const [label, [name, source]] of Object.entries(calm)) {
      expect(() => compile(source, target), label).toThrow(`[Pyreon] \`${name}\` is read here, and nothing declares it natively:\n  - \`${name}\` is imported from './api'`)
    }
  })
})

describe('a component that sends the user away stops the compile, whatever statement it stands in', () => {
  const NEED = from('login')
  stops(
    {
      'an `if` that returns': body("if (!authed()) { redirect('/login'); return null }"),
      '`||`': body("authed() || redirect('/login')"),
      '`&&`': body('!authed() && notFound()'),
      'a ternary': body("authed() ? null : redirect('/login')"),
      '`void`': body('void login()', NEED),
      'a sequence': body('console.log(1), login()', NEED),
      'an optional call': body('login?.()', NEED),
      'a cast': body('(login() as any)', NEED),
      'an assignment': body("let ok = true\n  ok = authed() || (redirect('/login') as never)"),
      'a `switch`': body("switch (1) { case 1: redirect('/login') }"),
      'a destructured function': body('const { login: go } = api\n  go()', from('api')),
      'an accessor in what it renders': body('', '', "<Stack>{() => { if (!authed()) redirect('/login'); return <Text>secret</Text> }}</Stack>"),
      'a layout': app(
        ", { path: '/s', component: Lay, children: [{ path: 'in', component: Home }] }",
        "function Lay() {\n  authed() || redirect('/login')\n  return <RouterView />\n}",
      ),
    },
    /^\[Pyreon\] \/app\/App\.tsx:\d+:\d+: `(?:redirect|notFound)\(\)` in a component's body .*cannot be lowered to iOS\/Android: the page would render/,
  )

  it.each(TARGETS)('a handler sends the user away when they act (%s)', (target) => {
    const press = body('', "import { Button } from '@pyreon/primitives'", "<Button onPress={() => { redirect('/') }}>x</Button>")
    expect(() => compile(press, target)).not.toThrow()
    expect(() => compile(body('api.total()', from('api')), target)).not.toThrow()
  })
})

describe('a guard added to a router that exists stops the compile, naming the call that adds it', () => {
  const adds = (statement: string, name: string): string => app('', from(name, './guards'), statement)
  const NAMED: Record<string, [string, string, string]> = {
    'a method of an instance': ['guards.install()', 'guards', 'guards.install'],
    'a method of a new instance': ['new Guards().install()', 'Guards', 'new Guards().install'],
    'every function of an object': ['viaValues()', 'viaValues', 'viaValues'],
    'a function given to `onMount`': ['onMount(later.install)', 'later', 'onMount'],
    'a function given to `effect`': ['effect(guards.install)', 'guards', 'effect'],
    'a call inside `onMount`': ['onMount(() => { later.install() })', 'later', 'later.install'],
  }
  for (const [label, [statement, name, call]] of Object.entries(NAMED)) {
    it.each(TARGETS)(`${label} (%s)`, (target) => {
      expect(() => compile(adds(statement, name), target)).toThrow(`\`${call}\` adds a guard to the router (/app/guards.ts:`)
    })
  }

  it.each(TARGETS)('a call that adds none compiles (%s)', (target) => {
    for (const statement of ['later.log()', 'onMount(later.log)', 'onMount(() => { later.log() })']) {
      expect(() => compile(adds(statement, 'later'), target), statement).not.toThrow()
    }
    expect(() => compile(adds('guards.log()', 'guards'), target)).not.toThrow()
  })
})
