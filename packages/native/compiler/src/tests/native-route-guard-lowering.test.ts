// Route guards on native: every guard either runs in front of the page it protects, or stops the compile.
//
// The web runs `beforeEnter` of every matched record, so a parent's guard covers its descendants at any depth. The same
// holds for the emitted dispatch and for the page a stack opens on. What the compiler cannot lower completely — in the
// guard, in a function it calls, or in another file it reads from — is an error naming the route, the reason and the
// form that works. Global guards: native-router-guard-shapes.test.ts and native-start-page-guards.test.ts.

import { describe, expect, it } from 'vitest'
import { createModuleIndex } from '../module-index'
import { isKotlincAvailable, isSwiftcAvailable, isSwiftUIAvailable } from '../validate'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'
import { runtimeSwiftSources, swiftErrorLines, typecheckAgainstRealRuntime } from './real-runtime-swift'

type Target = 'swift' | 'kotlin'
const TARGETS = ['swift', 'kotlin'] as const

const HEAD = `import { Text } from '@pyreon/primitives'
import { computed, signal } from '@pyreon/reactivity'
import { createRouter, redirect, routerTabs, RouterProvider, RouterView } from '@pyreon/router'
import { defineStore } from '@pyreon/store'
const authed = signal(false)
function g(to: { path: string }): boolean { return to.path !== '/admin' || authed() }
function Home() { return <Text>home</Text> }
function Admin() { return <Text>admin</Text> }
function Shell() { return <RouterView /> }
function Lost() { return <Text>lost</Text> }
`

/** An app whose router has a home page and `routes`, plus `options` beside them. */
const app = (routes: string, { pre = '', options = '', local = '' } = {}): string => `${HEAD}${pre}
export function App() {
  ${local}
  const router = createRouter({ routes: [{ path: '/', component: Home }, ${routes}]${options} })
  return <RouterProvider router={router}><RouterView /></RouterProvider>
}`

const guarded = (guard: string, pre = ''): string => app(`{ path: '/admin', component: Admin, ${guard} }`, { pre })

const emit = (source: string, target: Target): string => {
  const out = transform(source, { target, filename: 'App.tsx' })
  expect(out.warnings, target).toEqual([])

  return out.code
}

/** Both targets spelled alike: the state's owner is dropped, and `path` is the canonical path a guard is given. */
const plain = (condition: string): string =>
  condition
    .replace(/PyreonModuleState_\w+\.(shared\.)?/g, '')
    .replace(/PyreonStore_(\w+)\.(shared\.)?/g, '$1.')
    .replace(/PyreonRouter\.canonicalPath\(__pyreonPath\)/g, 'path')

/** What stands in front of the page the dispatch renders for `path`: '' for an open one, undefined for no such route. */
function gate(code: string, path: string, target: Target): string | undefined {
  const arms = code.split(target === 'swift' ? /(?=matchPath\(__pyreonPath, ")/ : /(?=matchPath\(__pyreonPath, "[^"]*"\) != null ->)/)
  const branch = arms.find((arm) => arm.startsWith(`matchPath(__pyreonPath, "${path}")`))
  if (branch === undefined) return undefined
  const condition = target === 'swift' ? /^[^\n]*\{\n\s*if (.*) \{\n/.exec(branch) : /-> (?:\{\n(?:\s*val __pyreonParams[^\n]*\n)?\s*)?if \((.*?)\) \w+(?:\(| \{)/.exec(branch)

  return condition === null ? '' : plain(condition[1]!)
}

/** What stands in front of the page a stack opens on (Swift renders it outside the dispatch). */
const rootGate = (code: string): string | undefined => {
  const root = /\n\s*(Group \{ if .*? \} \}|\w+\(\)|\w+ \{ .* \})\.frame\(/.exec(code)?.[1]

  return root === undefined ? undefined : plain(/^Group \{ if (.*?) \{ /.exec(root)?.[1] ?? '')
}

describe('a guard that lowers stands in front of its page', () => {
  /** Route table → the gate of each path. */
  const LOWERS: Record<string, [string, Record<string, string>]> = {
    'an inline expression': [guarded('beforeEnter: () => authed()'), { '/': '', '/admin': 'authed' }],
    'an inline block that only returns': [guarded('beforeEnter: () => { return authed() }'), { '/admin': 'authed' }],
    'a named function': [guarded('beforeEnter: g'), { '/': '', '/admin': 'g(path)' }],
    'a named function without a parameter': [guarded('beforeEnter: ok', 'function ok(): boolean { return authed() }'), { '/admin': 'ok()' }],
    'an inline guard that reads the path': [guarded("beforeEnter: (to) => to.path !== '/x'"), { '/admin': '__pyreonGuard0(path)' }],
    'an inline block body': [guarded('beforeEnter: (to) => { if (authed()) return true; return to.path !== "/admin" }'), { '/admin': '__pyreonGuard0(path)' }],
    'a method': [guarded('beforeEnter(to) { return to.path !== "/x" }'), { '/admin': '__pyreonGuard0(path)' }],
    'a function expression': [guarded('beforeEnter: function (to) { return to.path !== "/x" }'), { '/admin': '__pyreonGuard0(path)' }],
    'a const function': [guarded('beforeEnter: ok', "const ok = (to: { path: string }): boolean => to.path !== '/x'"), { '/admin': 'ok(path)' }],
    'an async arrow that does not wait': [guarded('beforeEnter: async () => authed()'), { '/admin': 'authed' }],
    'an array, in order': [guarded('beforeEnter: [g, () => authed()]'), { '/admin': '(g(path)) && (authed)' }],
    'a cast': [guarded('beforeEnter: (() => authed()) as any'), { '/admin': 'authed' }],
    'a store method': [
      guarded('beforeEnter: () => useAuth().store.canEnter()', "const useAuth = defineStore('auth', () => { const on = signal(false); const canEnter = (): boolean => on(); return { on, canEnter } })"),
      { '/admin': 'auth.canEnter()' },
    ],
    'a parent, for each child': [
      app("{ path: '/admin', component: Shell, beforeEnter: g, children: [{ path: 'users', component: Admin }, { path: 'logs', component: Admin }] }"),
      { '/': '', '/admin': 'g(path)', '/admin/users': 'g(path)', '/admin/logs': 'g(path)' },
    ],
    'a parent without a component': [
      app("{ path: '/admin', beforeEnter: () => authed(), children: [{ path: 'users', component: Admin }] }"),
      { '/': '', '/admin/users': 'authed' },
    ],
    'depth 2, parents first': [
      app("{ path: '/admin', beforeEnter: g, children: [{ path: 'users', component: Shell, beforeEnter: () => authed(), children: [{ path: 'all', component: Admin }] }] }"),
      { '/admin/users': '(g(path)) && (authed)', '/admin/users/all': '(g(path)) && (authed)' },
    ],
    'depth 3, parents first': [
      app(
        "{ path: '/a', beforeEnter: g, children: [{ path: 'b', component: Shell, children: [{ path: 'c', component: Shell, beforeEnter: () => authed(), children: [{ path: 'd', component: Admin, beforeEnter: ok }] }] }] }",
        { pre: 'function ok(): boolean { return authed() }' },
      ),
      { '/a/b': 'g(path)', '/a/b/c': '(g(path)) && (authed)', '/a/b/c/d': '(g(path)) && (authed) && (ok())' },
    ],
    'an absolute child path': [
      app("{ path: '/admin', beforeEnter: () => authed(), children: [{ path: '/users', component: Admin }] }"),
      { '/users': 'authed' },
    ],
    'a page with params': [
      app("{ path: '/users/:id', component: User, beforeEnter: g }", {
        pre: 'function User(props: { params: { id: string } }) { return <Text>{props.params.id}</Text> }',
      }),
      { '/users/:id': 'g(path)' },
    ],
    'a redirect, judged as the route it leads to': [
      app("{ path: '/old', redirect: '/admin/users' }, { path: '/admin', beforeEnter: g, children: [{ path: 'users', component: Admin }] }"),
      { '/old': 'g("/admin/users")', '/admin/users': 'g(path)' },
    ],
  }

  for (const [label, [source, gates]] of Object.entries(LOWERS)) {
    it.each(TARGETS)(`${label} (%s)`, (target) => {
      const code = emit(source, target)
      for (const [path, expected] of Object.entries(gates)) expect(gate(code, path, target), path).toBe(expected)
    })
  }

  it.each(TARGETS)('no guard, `undefined`, `null` and an empty list leave the page open, as on the web (%s)', (target) => {
    for (const none of ['', 'beforeEnter: undefined', 'beforeEnter: null', 'beforeEnter: []', 'middleware: []']) {
      expect(gate(emit(guarded(none), target), '/admin', target), none).toBe('')
    }
  })

  it.each(TARGETS)('a layout that reads a parameter its path does not have is named (%s)', (target) => {
    const team = 'function Team(props: { params: { team: string } }) { return <><Text>{props.params.team}</Text><RouterView /></> }'
    const source = (path: string): string => app(`{ path: '${path}', component: Team, children: [{ path: 'all', component: Admin }] }`, { pre: team })
    expect(transform(source('/t/:team'), { target }).warnings).toEqual([])
    expect(transform(source('/t'), { target }).warnings.join('\n')).toMatch(/route "\/t\/all": `Team` reads `params\.team`, which this path does not have/)
  })

  it.each(TARGETS)('a guard is given the canonical path, not the URL that was asked for (%s)', (target) => {
    const code = emit(guarded('beforeEnter: g'), target)
    expect(code).toContain('g(PyreonRouter.canonicalPath(__pyreonPath))')
  })

  it.each(TARGETS)('a guard that throws refuses, as on the web (%s)', (target) => {
    const source = app("{ path: '/a', component: Admin, beforeEnter: strict }, { path: '/b', component: Admin, beforeEnter: () => opened() }", {
      pre: "function strict(to: { path: string }): boolean { if (to.path === '/x') throw new Error('no'); return true }\nfunction opened(): boolean { if (!authed()) throw new Error('no'); return true }",
    })
    const code = emit(source, target)
    expect(code).toContain(target === 'swift' ? 'if (try? strict(PyreonRouter.canonicalPath(__pyreonPath))) ?? false {' : 'if (runCatching { strict(PyreonRouter.canonicalPath(__pyreonPath)) }.getOrDefault(false)) Admin()')
    expect(code).toMatch(target === 'swift' ? /if \(try\? \(try opened\(\)\)\) \?\? false \{/ : /if \(runCatching \{ opened\(\) \}\.getOrDefault\(false\)\) Admin\(\)/)
  })

  it.each(TARGETS)('the wildcard page stands in for a refused one only when nothing guards it (%s)', (target) => {
    const refused = (wildcard: string): string => {
      const code = emit(app(`{ path: '/admin', component: Admin, beforeEnter: () => authed() }, ${wildcard}`), target)

      return (target === 'swift' ? /Admin\(\)\n\s*\} else \{\n\s*(.*)\n/ : /Admin\(\) else (.*)\n/).exec(code)![1]!
    }
    expect(refused("{ path: '*', component: Lost }")).toBe('Lost()')
    expect(refused("{ path: '*', component: Lost, beforeEnter: g }")).toContain('access denied to')
  })

  it.each(TARGETS)('a guard on the wildcard covers every path no route matches (%s)', (target) => {
    const code = emit(app("{ path: '*', component: Lost, beforeEnter: () => authed() }"), target)
    expect(plain(code)).toMatch(target === 'swift' ? /else \{\n\s*if authed \{\n\s*Lost\(\)/ : /else -> if \(authed\) Lost\(\) else/)
  })
})

describe('the page a stack opens on is behind its guards', () => {
  const start = (routes: string, options = ''): string => `${HEAD}
export function App() {
  const router = createRouter({ routes: [${routes}]${options} })
  return <RouterProvider router={router}><RouterView /></RouterProvider>
}`

  it('Swift: the home page', () => {
    expect(rootGate(emit(start("{ path: '/', component: Home, beforeEnter: () => authed() }"), 'swift'))).toBe('authed')
    expect(rootGate(emit(start("{ path: '/', component: Home }"), 'swift'))).toBe('')
  })

  it('Swift: a home that redirects opens the page it leads to, with that page\'s guards', () => {
    const code = emit(start("{ path: '/', redirect: '/admin/users' }, { path: '/admin', beforeEnter: g, children: [{ path: 'users', component: Admin }] }"), 'swift')
    expect(rootGate(code)).toBe('g("/admin/users")')
  })

  it('Swift: without a `/` route the first page opens, and the global guards judge that page', () => {
    const code = emit(start("{ path: '/home', component: Home }", ', beforeEach: [g]'), 'swift')
    expect(code).toContain('let __pyreonRedirects: [(String, String?)] = [("/", "/home")]')
    expect(code).toContain('PyreonRouter(beforeEach: [{ to in g(__pyreonLanding(to)) }])')
  })

  it('Swift: each tab\'s first page', () => {
    const code = emit(
      `${HEAD.replace('import { Text }', 'import { Tab, Tabs, Text }')}
export function App() {
  const router = createRouter({
    routes: [{ path: '/', component: Home }, { path: '/admin', component: Admin, beforeEnter: () => authed() }],
    tabs: routerTabs([{ name: 'home', root: '/' }, { name: 'admin', root: '/admin' }]),
  })
  return (
    <RouterProvider router={router}>
      <Tabs router={router}>
        <Tab value="home" label="Home"><RouterView /></Tab>
        <Tab value="admin" label="Admin"><RouterView /></Tab>
      </Tabs>
    </RouterProvider>
  )
}`,
      'swift',
    )
    expect(plain(code)).toMatch(/tab: "admin"\) \{\n\s*Group \{ if authed \{ Admin\(\) \} else \{ Text\(verbatim: "Pyreon Router: access denied to \/admin"\) \} \}/)
    expect(code).toMatch(/tab: "home"\) \{\n\s*Home\(\)\.frame/)
  })
})

describe('what cannot be lowered stops the compile', () => {
  const EACH = "{ path: '/admin', component: Admin }"
  const each = (option: string, pre = ''): string => app(EACH, { pre, options: `, ${option}` })
  const REFUSED: Record<string, [string, RegExp]> = {
    'route middleware': [guarded('middleware: [g]'), /route "\/admin" `middleware` cannot be lowered .*beforeEnter: \(\) => isAllowed\(\)/],
    'router middleware': [each('middleware: [g]'), /router `middleware` cannot be lowered/],
    'a redirect function': [guarded("redirect: () => authed() ? undefined : '/'"), /route "\/admin" `redirect` cannot be lowered/],
    'beforeEach from a variable': [each('beforeEach: guards', 'const guards = [g]'), /router `beforeEach` cannot be lowered .*`guards` is not an array literal/],
    'a single beforeEach function': [each('beforeEach: g'), /`g` is not an array literal/],
    'a single inline beforeEach': [each('beforeEach: (to) => authed()'), /is not an array literal/],
    'beforeEach from a spread': [each('...{ beforeEach: [g] }'), /a `createRouter` config cannot be lowered .*a spread may carry `beforeEnter`/],
    'a route spread': [app("{ ...secure, path: '/admin', component: Admin }", { pre: 'const secure = { beforeEnter: g }' }), /a `createRouter` route cannot be lowered .*a spread/],
    'a computed route key': [guarded('[key]: g', "const key = 'beforeEnter'"), /the computed key `\[key\]` may carry/],
    'a route in a variable': [app('admin', { pre: "const admin = { path: '/admin', component: Admin, beforeEnter: g }" }), /the route `admin` cannot be lowered/],
    'a route list in a variable': [
      `${HEAD}const routes = [{ path: '/', component: Home, beforeEnter: g }]
export function App() { const router = createRouter({ routes }); return <RouterProvider router={router}><RouterView /></RouterProvider> }`,
      /the route list `routes` cannot be lowered/,
    ],
    'router options in a variable': [
      `${HEAD}const options = { routes: [{ path: '/', component: Home, beforeEnter: g }] }
export function App() { const router = createRouter(options); return <RouterProvider router={router}><RouterView /></RouterProvider> }`,
      /`createRouter\(options\)` cannot be lowered/,
    ],
    'a module-level router': [
      `${HEAD}const router = createRouter({ routes: [{ path: '/', component: Home, beforeEnter: g }] })
export function App() { return <RouterProvider router={router}><RouterView /></RouterProvider> }`,
      /a native router belongs to the component that renders it/,
    ],
    'a guard added after the router is built': [app(EACH, { pre: '' }).replace('  return <Rou', '  router.beforeEach(g)\n  return <Rou'), /`beforeEach` cannot be lowered .*takes its guards when it is created/],
    'an async guard': [guarded('beforeEnter: async () => { await authed(); return true }'), /`beforeEnter` cannot be lowered .*an async guard has no native lowering/],
    'a function that waits': [guarded('beforeEnter: () => ok()', 'const ok = async () => { await authed(); return true }'), /`ok`, which it runs, does not lower completely\. It waits/],
    'a path to redirect to': [guarded("beforeEnter: () => authed() ? true : '/'"), /`beforeEnter` cannot be lowered .*other than true \/ false/],
    'a path to redirect to, from a named guard': [guarded('beforeEnter: gate', "function gate(to: { path: string }) { return authed() ? true : '/login' }"), /guard `gate` .*other than true \/ false/],
    'a thrown redirect': [guarded('beforeEnter: gate', "function gate() { if (!authed()) throw redirect('/login'); return true }"), /`throw redirect\(…\)` cannot be lowered/],
    'a loader that redirects': [guarded("loader: () => { if (!authed()) throw redirect('/login'); return 1 }"), /route "\/admin" `loader` cannot be lowered to iOS\/Android: it can end with `throw`/],
    'a read of the query': [guarded('beforeEnter: (to) => to.query.key === "1"'), /reads `to\.query`; a native guard receives only the target path/],
    'the route object itself': [guarded('beforeEnter: (to): boolean => g(to)'), /reads `to` itself; a native guard receives only the target path/],
    'a component local beside the path': [app("{ path: '/admin', component: Admin, beforeEnter: (to) => to.path !== secret }", { local: "const secret = '/x'" }), /reads `secret`/],
    'a construct with no native form': [guarded('beforeEnter: (to) => { outer: { if (!authed()) break outer; return true } return to.path === "/x" }'), /part of it has no native lowering/],
  }

  for (const [label, [source, why]] of Object.entries(REFUSED)) {
    it.each(TARGETS)(`${label} (%s)`, (target) => {
      const compile = (): unknown => transform(source, { target, filename: 'App.tsx' })
      expect(compile).toThrow(why)
      expect(compile).toThrow(/^\[Pyreon\] App\.tsx:\d+:\d+: .*iOS\/Android/)
    })
  }

  it.each(TARGETS)('a hook that decides nothing is warned about and left out (%s)', (target) => {
    const out = transform(guarded('beforeLeave: () => authed()'), { target })
    expect(out.warnings.join('\n')).toMatch(/route "\/admin" `beforeLeave`: .*It does not run on iOS\/Android/)
    expect(gate(out.code, '/admin', target)).toBe('')
  })
})

describe('what a guard returns', () => {
  const WHOLE = [
    '() => authed()',
    '(to) => authed()',
    '() => { return authed() }',
    '() => authed.peek()',
    '() => ready()',
    "() => role() === 'admin'",
  ]
  const PRE = "const ready = computed(() => authed() && role() === 'admin')\nconst role = signal<'admin' | 'user'>('user')"
  for (const guard of WHOLE) {
    it.each(TARGETS)(`\`${guard}\` is a boolean, on the router and on a route (%s)`, (target) => {
      for (const source of [app("{ path: '/admin', component: Admin }", { pre: PRE, options: `, beforeEach: [${guard}]` }), guarded(`beforeEnter: ${guard}`, PRE)]) {
        expect(transform(source, { target }).warnings).toEqual([])
      }
    })
  }

  it.each(TARGETS)('a module signal that holds no boolean stops the compile (%s)', (target) => {
    expect(() => transform(app("{ path: '/admin', component: Admin }", { pre: "const name = signal('a')", options: ', beforeEach: [() => name()]' }), { target })).toThrow(/something other than true \/ false/)
  })
})

describe('what a guard runs is lowered completely, or the compile stops', () => {
  /** A statement neither target can express; the parser leaves it out with a warning. */
  const LOST = 'outer: { if (!authed()) break outer }'
  const PARTLY = /does not lower completely\. .*labeled statement/

  it.each(TARGETS)('a function, a computed and a constant it reaches (%s)', (target) => {
    const reached: Record<string, [string, string]> = {
      'a function': ['ok()', `function ok(): boolean { ${LOST} return true }`],
      'a function that function calls': ['first()', `function ok(): boolean { ${LOST} return true }\nfunction first(): boolean { return ok() }`],
      'a computed': ['ok()', `const ok = computed(() => { ${LOST} return true })`],
      'a store method': ['useAuth().store.ok()', `const useAuth = defineStore('auth', () => { const on = signal(false); const ok = (): boolean => { ${LOST} return true }; return { on, ok } })`],
      'a class instance': ['rules.ok()', 'class Rules { ok() { return true } }\nconst rules = new Rules()'],
    }
    for (const [label, [call, pre]] of Object.entries(reached)) {
      expect(() => transform(guarded(`beforeEnter: () => ${call}`, pre), { target }), label).toThrow(label === 'a class instance' ? /`rules`, which it runs, does not lower completely/ : PARTLY)
    }
  })

  it.each(TARGETS)('a file-level function reads the file\'s declarations, also where the component has one of the same name (%s)', (target) => {
    const source = (at: { file?: string; local?: string; guard?: string }): string =>
      app(`{ path: '/admin', component: Admin, beforeEnter: ${at.guard ?? '() => enter()'} }`, {
        pre: `function ok(): boolean { ${at.file ?? ''} return true }\nfunction enter(): boolean { return ok() }`,
        local: `const ok = computed(() => { ${at.local ?? ''} return authed() })`,
      })
    const compile = (at: Parameters<typeof source>[0]) => (): unknown => transform(source(at), { target })
    expect(compile({ file: LOST })).toThrow(PARTLY)
    expect(compile({ local: LOST })).not.toThrow()
    expect(compile({ local: LOST, guard: '() => ok()' })).toThrow(PARTLY)
    expect(compile({ file: LOST, guard: '() => ok()' })).not.toThrow()
  })

  it.each(TARGETS)('a browser global, and a value whose type is not known (%s)', (target) => {
    const refused: Record<string, [string, RegExp]> = {
      "() => window.location.pathname === '/'": ['', /a route guard cannot be lowered to iOS\/Android: window is a JavaScript\/browser global/],
      '() => ok()': ['function ok(): boolean { return Promise.resolve(authed()) as any }', /`ok`, which it runs, does not lower completely\. It gives a promise, and a native guard answers synchronously/],
      '() => later()': ['async function later() { return true }', /`later`, which it runs, does not lower completely\. It gives a promise/],
      '() => stored()': ["function stored(): boolean { const x = JSON.parse('true'); return x }", /`stored`, which it runs, does not lower completely\. `JSON\.parse/],
    }
    for (const [guard, [pre, why]] of Object.entries(refused)) expect(() => transform(guarded(`beforeEnter: ${guard}`, pre), { target }), guard).toThrow(why)
  })

  it.each(TARGETS)('code the guard does not run keeps its warning (%s)', (target) => {
    const out = transform(
      guarded(
        'beforeEnter: () => useAuth().store.on()',
        `const useAuth = defineStore('auth', () => { const on = signal(false); const log = () => { ${LOST} }; return { on, log } })\nfunction other() { ${LOST} }`,
      ),
      { target },
    )
    expect(out.warnings.join('\n')).toContain('labeled statement')
    expect(gate(out.code, '/admin', target)).toBe('auth.on')
  })
})

describe('what a guard reads from another file is held to the same rule there', () => {
  const AUTH = `import { signal } from '@pyreon/reactivity'
export const authed = signal(false)
export function canEnter(): boolean { return authed() }
export function check(path: string): boolean { return path !== '/admin' || authed() }
export function partly(): boolean { outer: { if (!authed()) break outer } return true }
export const RULES = ['/admin']
`
  const STORE = `import { defineStore } from '@pyreon/store'
import { signal } from '@pyreon/reactivity'
export const useAuth = defineStore('auth', () => {
  const on = signal(false)
  const canEnter = (): boolean => on()
  const partly = (): boolean => { outer: { if (!on()) break outer } return true }
  return { on, canEnter, partly }
})
`
  const FILES: Record<string, string> = {
    '/app/auth.tsx': AUTH,
    '/app/store.tsx': STORE,
    '/app/plain.ts': 'export function canEnter(): boolean { return true }\n',
    '/app/between.tsx': "import { partly } from './auth'\nexport function through(): boolean { return partly() }\n",
    '/app/ping.tsx': "import { pong } from './pong'\nexport function ping(n: number): boolean { return n > 3 ? true : pong(n + 1) }\n",
    '/app/pong.tsx': "import { ping } from './ping'\nexport function pong(n: number): boolean { return ping(n) }\n",
  }
  const compile = (imported: string, guard: string, target: Target): string => {
    const files: Record<string, string> = { ...FILES, '/app/App.tsx': guarded(guard, imported) }
    const moduleIndex = createModuleIndex({ readModule: (path) => files[path], compiledModules: Object.keys(files).filter((f) => f.endsWith('.tsx')) })

    return transform(files['/app/App.tsx']!, { target, filename: '/app/App.tsx', moduleIndex }).code
  }

  it.each(TARGETS)('a function, a store and files that import each other lower (%s)', (target) => {
    const gateOf = (imported: string, guard: string): string | undefined => gate(compile(imported, guard, target), '/admin', target)
    expect(gateOf("import { canEnter } from './auth'", 'beforeEnter: () => canEnter()')).toBe('canEnter()')
    expect(gateOf("import { check } from './auth'", 'beforeEnter: (to): boolean => check(to.path)')).toBe('__pyreonGuard0(path)')
    expect(gateOf("import { useAuth } from './store'", 'beforeEnter: () => useAuth().store.canEnter()')).toBe('auth.canEnter()')
    expect(gateOf("import { ping } from './ping'", 'beforeEnter: () => ping(1)')).toMatch(/^ping\(1/)
  })

  it.each(TARGETS)('a call into another file is named unless the guard says it answers a boolean (%s)', (target) => {
    const warningsOf = (guard: string): readonly string[] => {
      const files: Record<string, string> = { ...FILES, '/app/App.tsx': guarded(`beforeEnter: ${guard}`, "import { check } from './auth'") }
      const moduleIndex = createModuleIndex({ readModule: (path) => files[path], compiledModules: Object.keys(files).filter((f) => f.endsWith('.tsx')) })

      return transform(files['/app/App.tsx']!, { target, filename: '/app/App.tsx', moduleIndex }).warnings
    }
    expect(warningsOf('(to): boolean => check(to.path)')).toEqual([])
    expect(warningsOf('(to) => check(to.path)')).toEqual([expect.stringMatching(/route "\/admin" `beforeEnter`: the compiler cannot tell what an inline guard returns, and the native build fails if it is not a boolean\. If it is a boolean, annotate it/)])
  })

  const REFUSED: Record<string, [string, string, RegExp]> = {
    'a function that lowers in part': ["import { partly } from './auth'", '() => partly()', /^\[Pyreon\] \/app\/auth\.tsx: `partly`, which a route guard reads, cannot be lowered .*labeled statement/],
    'a function reached through a third file': ["import { through } from './between'", '() => through()', /^\[Pyreon\] \/app\/auth\.tsx: `partly`/],
    'a store method that lowers in part': ["import { useAuth } from './store'", '() => useAuth().store.partly()', /^\[Pyreon\] \/app\/store\.tsx: `useAuth`.*`partly`, which it runs/],
    'state, which only its own file can read': ["import { authed as on } from './auth'", '() => on()', /a route guard cannot be lowered/],
    'a renamed import': ["import { canEnter as ok } from './auth'", '() => ok()', /under another name/],
    'a file that is not there': ["import { canEnter } from './nowhere'", '() => canEnter()', /was not found/],
    'a file the native build does not compile': ["import { canEnter } from './plain'", '() => canEnter()', /does not compile/],
    'a package without native code': ["import { canEnter } from 'some-auth'", '() => canEnter()', /it reads `canEnter` from 'some-auth', which has no native code/],
    'a guard passed by name': ["import { check } from './auth'", 'check', /`beforeEnter: \(\) => check\(\)`, or `beforeEnter: \(to\): boolean => check\(to\.path\)`/],
  }
  for (const [label, [imported, guard, why]] of Object.entries(REFUSED)) {
    it.each(TARGETS)(`${label} stops the compile (%s)`, (target) => {
      expect(() => compile(imported, `beforeEnter: ${guard}`, target)).toThrow(why)
    })
  }

  it.each(TARGETS)('a store member the guard does not use keeps its warning (%s)', (target) => {
    expect(() => compile("import { useAuth } from './store'", 'beforeEnter: () => useAuth().store.on()', target)).not.toThrow()
  })
})

describe('what decides about a page outside its guard stops the compile', () => {
  const compile = (files: Record<string, string>, target: Target): { code: string; warnings: readonly string[] } => {
    const moduleIndex = createModuleIndex({ readModule: (path) => files[path], compiledModules: Object.keys(files).filter((f) => f.endsWith('.tsx')) })

    return transform(files['/app/App.tsx']!, { target, filename: '/app/App.tsx', moduleIndex })
  }
  const page = (field: string, pre = ''): string => app(`{ path: '/admin', component: Admin, ${field} }`, { pre })
  /** An app whose component runs `statement` after it created the router. */
  const after = (statement: string, pre = ''): string => app("{ path: '/admin', component: Admin }", { pre }).replace('  return <Rou', `  ${statement}\n  return <Rou`)
  const ADDS = "import { getActiveRouter, useRouter } from '@pyreon/router'\nexport function guardAll(r: Router) { add(r) }\nfunction add(r: Router) { r.beforeEach(() => false) }\nexport function useGuards() { const r = useRouter(); r.beforeEach(() => false) }\nexport function install() { getActiveRouter()!.beforeEach(() => false) }\nexport const setup = { guards: install, log: () => { console.log('x') } }"
  const LOADS = "import { notFound, redirect } from '@pyreon/router'\nexport const load = () => { deep() }\nfunction deep() { notFound() }\nexport default () => redirect('/')"

  /** Two members, of which `login` throws. */
  const MEMBERS = "total: () => 1, login: (p: string) => { if (p === '') throw new Error('empty') }"
  const STORE = "const useA = defineStore('a', () => { const total = signal(0); const login = (p: string) => { if (p === '') throw new Error('empty') }; return { total, login } })"
  const API = `import { signal } from '@pyreon/reactivity'\nimport { defineStore } from '@pyreon/store'\nexport ${STORE}
export const api = { ${MEMBERS} }\nexport function total(): number { return 1 }\nexport function login(p: string): void { if (p === '') throw new Error('empty') }`
  /** An app whose `/admin` loads with `loader`, beside a file that has the store, the object and the functions. */
  const loads = (loader: string, pre = ''): Record<string, string> => ({ '/app/App.tsx': page(`loader: ${loader}`, pre), '/app/api.tsx': API })
  /** An app whose `/admin` page runs `statement` before it renders. */
  const body = (statement: string, pre = ''): string =>
    app("{ path: '/secret', component: Secret }", { pre: `${pre}\nfunction Secret() {\n  ${statement}\n  return <Text>secret</Text>\n}` })
  const IN_BODY = /^\[Pyreon\] \/app\/App\.tsx:\d+:\d+: `redirect\(\)` in a component's body \(\/app\/\w+\.tsx?:\d+:\d+\) cannot be lowered to iOS\/Android: the page would render\. Guard the route instead/

  const SEARCH = "import { defineSearch, lazySearch, redirect } from '@pyreon/router'"
  const REFUSED: Record<string, [Record<string, string>, RegExp]> = {
    'a loader that calls the store method that throws': [loads("() => { useA().store.login(''); return 1 }", "import { useA } from './api'"), /`loader` cannot be lowered .*it can end with `throw` \(\/app\/api\.tsx:3:\d+\)/],
    'a loader that takes the throwing method out of the store': [loads("() => { const { login: go } = useA().store; go(''); return 1 }", "import { useA } from './api'"), /`loader` cannot be lowered/],
    'a loader that calls the throwing function of a module': [loads("() => { api.login(''); return 1 }", "import * as api from './api'"), /`loader` cannot be lowered/],
    'a loader that calls the throwing function of an object': [loads("() => { api.login(''); return 1 }", `const api = { ${MEMBERS} }`), /`loader` cannot be lowered/],
    'a loader that picks a function by a key it computes': [loads("() => { const k = authed() ? 'login' : 'total'; return api[k]('') }", `const api = { ${MEMBERS} }`), /`loader` cannot be lowered/],
    'a loader that gives the object to a package': [loads('() => runAll(api)', `import { runAll } from 'pkg'\nconst api = { ${MEMBERS} }`), /`loader` cannot be lowered/],
    'a redirect thrown in a component': [{ '/app/App.tsx': body("if (!authed()) throw redirect('/')") }, IN_BODY],
    'an error thrown in a component': [{ '/app/App.tsx': body("if (!authed()) throw new Error('no access')") }, /`throw` in a component's body .* the page would render.*If it is about something else than who sees the page, return what the page shows then\..*pass the value as a prop or keep it in a store\./],
    'a redirect called in a component': [{ '/app/App.tsx': body("if (!authed()) redirect('/')") }, IN_BODY],
    'a redirect behind a call in a component': [{ '/app/App.tsx': body('requireUser()', "import { requireUser } from './user'"), '/app/user.ts': "import { redirect } from '@pyreon/router'\nexport function requireUser() { redirect('/') }" }, IN_BODY],
    'a function that finds the router itself': [{ '/app/App.tsx': after('install()', "import { install } from './guards'"), '/app/guards.ts': ADDS }, /`install` adds a guard to the router \(\/app\/guards\.ts:5:\d+\)/],
    'a method that finds the router itself': [{ '/app/App.tsx': after('setup.guards()', "import { setup } from './guards'"), '/app/guards.ts': ADDS }, /`setup\.guards` adds a guard to the router/],
    'a loader in another file': [
      { '/app/App.tsx': page('loader: () => load()', "import { load } from './load'"), '/app/load.ts': LOADS },
      /^\[Pyreon\] \/app\/App\.tsx:\d+:\d+: route "\/admin" `loader` cannot be lowered to iOS\/Android: it can end with `notFound\(\)` \(\/app\/load\.ts:3:\d+\)/,
    ],
    'a loader passed by name, from a default export': [{ '/app/App.tsx': page('loader: load', "import load from './load'"), '/app/load.ts': LOADS }, /it can end with `redirect\(\)` \(\/app\/load\.ts:4:\d+\)/],
    'a loader that calls through a namespace': [{ '/app/App.tsx': page("loader: () => R.redirect('/')", "import * as R from '@pyreon/router'") }, /it can end with `redirect\(\)`/],
    'a server loader': [{ '/app/App.tsx': page("serverLoader: () => { if (!authed()) throw redirect('/'); return 1 }") }, /`serverLoader` cannot be lowered .*no server runs beside a native app/],
    'a search': [{ '/app/App.tsx': page("search: defineSearch((raw) => { if (!authed()) throw redirect('/'); return raw })", SEARCH) }, /`search` cannot be lowered .*it does not run on iOS\/Android/],
    'a search in a constant': [{ '/app/App.tsx': page('search', `${SEARCH}\nconst search = defineSearch((raw) => { redirect('/'); return raw })`) }, /`search` cannot be lowered .*it can end with `redirect\(\)`/],
    'a search of another file': [{ '/app/App.tsx': page('search: ordersSearch', "import { ordersSearch } from './orders'"), '/app/orders.tsx': `${SEARCH}\nexport const ordersSearch = defineSearch((raw) => { redirect('/'); return raw })` }, /it can end with `redirect\(\)` \(\/app\/orders\.tsx:2:\d+\)/],
    'a search with a schema whose check leaves': [{ '/app/App.tsx': page("search: defineSearch(s.object({ q: s.string().refine(() => { redirect('/'); return true }) }))", `${SEARCH}\nimport { s } from '@pyreon/validate'`) }, /`search` cannot be lowered/],
    'a search that is loaded': [{ '/app/App.tsx': page("search: lazySearch(() => import('./orders').then((m) => m.search))", SEARCH), '/app/orders.ts': `${SEARCH}\nexport const search = defineSearch((raw) => { redirect('/'); return raw })` }, /`search` cannot be lowered .*it can end with `redirect\(\)` \(\/app\/orders\.ts:2:\d+\)/],
    'a loaded search that is a function': [{ '/app/App.tsx': page("search: lazySearch(async () => (await import('./orders')).search)", SEARCH), '/app/orders.ts': `${SEARCH}\nexport const search = (raw: unknown) => { redirect('/'); return raw }` }, /it can end with `redirect\(\)` \(\/app\/orders\.ts:2:\d+\)/],
    'a function of another file that adds a guard': [
      { '/app/App.tsx': after('guardAll(router)', "import { guardAll } from './guards'"), '/app/guards.ts': ADDS },
      /router `beforeEach` cannot be lowered to iOS\/Android: `guardAll` adds a guard to the router \(\/app\/guards\.ts:3:\d+\)/,
    ],
    'a hook that adds a guard': [{ '/app/App.tsx': after('useGuards()', "import { useGuards } from './guards'"), '/app/guards.ts': ADDS }, /`useGuards` adds a guard to the router/],
    'a package that is given the router': [{ '/app/App.tsx': after('track(router)', "import { track } from 'analytics'") }, /the router is given to `track` from 'analytics', which the compiler cannot read, so it may add a guard/],
  }
  for (const [label, [files, why]] of Object.entries(REFUSED)) {
    it.each(TARGETS)(`${label} (%s)`, (target) => {
      expect(() => compile(files, target)).toThrow(why)
    })
  }

  it.each(TARGETS)('a loader whose exit stays inside it, and a function that only reads the router, compile (%s)', (target) => {
    const caught = page('loader: () => load()', "function load(): number { try { if (!authed()) throw new Error('no'); return 1 } catch (e) { return 0 } }")
    expect(compile({ '/app/App.tsx': caught }, target).warnings).toEqual([])
    const logged = after('onMount(() => { log(router) })', "import { log } from './log'\nimport { onMount } from '@pyreon/core'")
    expect(() => compile({ '/app/App.tsx': logged, '/app/log.tsx': 'export function log(r: unknown): void { console.log("router") }' }, target)).not.toThrow()
    const other = after('onMount(() => { setup.log() })', "import { setup } from './guards'\nimport { onMount } from '@pyreon/core'")
    expect(() => compile({ '/app/App.tsx': other, '/app/guards.ts': ADDS }, target)).not.toThrow()
  })

  it.each(TARGETS)('a loader beside a member that throws compiles (%s)', (target) => {
    const kept: Record<string, Record<string, string>> = {
      'a store of the file': loads('() => useA().store.total()', STORE),
      'a store of another file': loads('() => useA().store.total()', "import { useA } from './api'"),
      'the functions of a module': loads('() => api.total()', "import * as api from './api'"),
      'an object of functions': loads('() => api.total()', `const api = { ${MEMBERS} }`),
      'an object of another file': loads('() => api.total()', "import { api } from './api'"),
    }
    // Other warnings can name the `throw` itself, or the namespace import; none is about the loader.
    for (const [label, files] of Object.entries(kept)) expect(compile(files, target).warnings.join('\n'), label).not.toMatch(/loader/)
  })

  it.each(TARGETS)('a component statement that keeps nobody out stays a warning (%s)', (target) => {
    for (const statement of ['if (authed()) { console.log(1) }', "const redirect = (p: string) => { console.log(p) }\n  if (authed()) redirect('/')"]) {
      expect(compile({ '/app/App.tsx': body(statement) }, target).warnings.join('\n'), statement).toMatch(/Component Secret: .* was DROPPED/)
    }
  })

  it.each(TARGETS)('a route field that is left out is named (%s)', (target) => {
    const left: Record<string, RegExp> = {
      'serverLoader: () => 1': /route "\/admin" `serverLoader`/,
      'validateSearch: (raw) => raw': /route "\/admin" `validateSearch`.*Write `search: defineSearch\(…\)`/,
      "alias: '/a'": /route "\/admin" `alias`.*Write a second route/,
      'loader: load': /Route `loader` for route "\/admin" is not an inline arrow/,
    }
    for (const [field, why] of Object.entries(left)) {
      expect(transform(page(field, 'function load(): number { return 1 }'), { target }).warnings.join('\n'), field).toMatch(why)
    }
  })

  it.each(TARGETS)('the search of a route is left out, named by the route, and declares nothing (%s)', (target) => {
    const orders = `${SEARCH}\nexport const leaves = () => { redirect('/') }\nexport const search = defineSearch((raw) => ({ page: Number(raw.page) || 1 }))`
    const kept: Record<string, [field: string, pre: string]> = {
      'in the route': ['search: defineSearch((raw) => ({ page: Number(raw.page) || 1 }))', SEARCH],
      'in a constant': ['search', `${SEARCH}\nconst search = defineSearch((raw) => ({ page: Number(raw.page) || 1 }))`],
      'in an exported constant': ['search: ordersSearch', `${SEARCH}\nexport const ordersSearch = defineSearch((raw) => ({ page: 1 }))`],
      'under another name': ['search', "import { defineSearch as reads } from '@pyreon/router'\nconst search = reads((raw) => ({ page: 1 }))"],
      'loaded, beside a function that leaves': ["search: lazySearch(() => import('./orders').then((m) => m.search))", SEARCH],
      'loaded, in a constant': ['search', `${SEARCH}\nconst search = lazySearch(() => import('./orders').then(({ search }) => search))`],
      'of another file': ['search', "import { search } from './orders'"],
    }
    for (const [label, [field, pre]] of Object.entries(kept)) {
      const { code, warnings } = compile({ '/app/App.tsx': page(field, pre), '/app/orders.tsx': orders }, target)
      expect(warnings, label).toEqual([expect.stringMatching(/^\[pyreon-native\] route "\/admin" `search` has no native form and is left out .*Check the values where the page reads them/)])
      expect(code, label).not.toMatch(/search|reads/i)
    }
  })

  it.each(TARGETS)("a component's own name is not the refused one of the file (%s)", (target) => {
    const search = `${SEARCH}\nconst search = defineSearch((raw) => ({ page: 1 }))`
    const own: Record<string, [body: string, pre: string]> = {
      'a signal': ["function Own() { const search = signal('a'); return <Text>{search()}</Text> }", search],
      'a computed': ["function Own() { const search = computed(() => 'a'); return <Text>{search()}</Text> }", search],
      'a prop': ['function Own({ search }: { search: string }) { return <Text>{search}</Text> }', search],
      'a route parameter': ['function Own() { const { search } = useParams<{ search: string }>(); return <Text>{search}</Text> }', `${search}\nimport { useParams } from '@pyreon/router'`],
      'beside a helper that cannot lower': ["function Own() { const list = signal('a'); return <Text>{list()}</Text> }", "import { useQuery } from '@pyreon/query'\nfunction list() { return useQuery({ queryKey: ['a'], queryFn: () => 1 }) }"],
    }
    for (const [label, [body, pre]] of Object.entries(own)) {
      expect(() => compile({ '/app/App.tsx': page('meta: 1', `${pre}\n${body}`) }, target), label).not.toThrow()
      const read = label.startsWith('beside') ? 'list()' : 'search'
      expect(() => compile({ '/app/App.tsx': page('meta: 1', `${pre}\n${body}\nfunction Reader() { return <Text>{String(${read})}</Text> }`) }, target), label).toThrow(/natively/)
    }
  })

  it.each(TARGETS)('native code that reads the search of a route stops the build (%s)', (target) => {
    const reads = (name: string): string => `\nfunction Reader() { return <Text>{String(${name})}</Text> }`
    const why = /is read here, and nothing declares it natively:[^]*it is the `search` of a route, which does not run on iOS\/Android/
    expect(() => compile({ '/app/App.tsx': page('search', `${SEARCH}\nconst search = defineSearch((raw) => ({ page: 1 }))${reads('search')}`) }, target)).toThrow(why)
    expect(() => compile({ '/app/App.tsx': page('search', `import { search } from './orders'${reads('search')}`), '/app/orders.tsx': `${SEARCH}\nexport const search = defineSearch((raw) => ({ page: 1 }))` }, target)).toThrow(why)
  })
})

describe('the emitted guards compile', () => {
  const everything = app(
    `{ path: '/admin', component: Shell, beforeEnter: [g, strict], children: [
      { path: 'users', component: Shell, beforeEnter: () => authed(), children: [{ path: 'all', component: Admin, beforeEnter: (to) => to.path !== '/x' }] },
      { path: 'store', component: Admin, beforeEnter: () => useAuth().store.canEnter() },
    ] },
    { path: '/group', beforeEnter: () => strictToo(), children: [{ path: 'page', component: Admin }] },
    { path: '/users/:id', component: User, beforeEnter: g },
    { path: '/old', redirect: '/admin/users/all' },
    { path: '*', component: Lost, beforeEnter: g }`,
    {
      options: ', beforeEach: [g, strict]',
      pre: `function strict(to: { path: string }): boolean { if (to.path === '/x') throw new Error('no'); return true }
function strictToo(): boolean { if (!authed()) throw new Error('no'); return true }
function User(props: { params: { id: string } }) { return <Text>{props.params.id}</Text> }
const useAuth = defineStore('auth', () => { const on = signal(false); const canEnter = (): boolean => on(); return { on, canEnter } })`,
    },
  )

  it.skipIf(!isSwiftcAvailable())('swiftc, against the stubs', { timeout: 120_000 }, () => {
    const verdict = validateSwiftWithStubs(emit(everything, 'swift'))
    expect(verdict.ok, verdict.error).toBe(true)
  })

  it.skipIf(!isSwiftUIAvailable())('swiftc, against the real SDK and the real router', { timeout: 180_000 }, () => {
    const diagnostics = typecheckAgainstRealRuntime([{ name: 'App.swift', code: emit(everything, 'swift') }], { sources: runtimeSwiftSources() })
    expect(diagnostics === null ? '' : swiftErrorLines(diagnostics)).toBe('')
  })

  it.skipIf(!isKotlincAvailable())('kotlinc', { timeout: 300_000 }, () => {
    const verdict = validateKotlin(emit(everything, 'kotlin'))
    expect(verdict.ok, verdict.error).toBe(true)
  })
})
