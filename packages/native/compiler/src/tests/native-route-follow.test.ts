// Where a value comes from when the code that is reached does not say: a handler another file sets, a list another
// function fills, an import that cannot be read, a member of a router taken whole (`route-follow.ts`, `route-value.ts`).
//
// The search answers yes, no or "the source does not say", and only "no" compiles. What a route's own code runs directly
// is in native-route-reach.test.ts.

import { describe, expect, it } from 'vitest'
import { createModuleIndex } from '../module-index'
import { transform } from './first-party-plugins'

const TARGETS = ['swift', 'kotlin'] as const
type Files = Record<string, string>

const HEAD = `import { Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'
import { createRouter, RouterProvider, RouterView } from '@pyreon/router'
const authed = signal(false)
function Home() { return <Text>home</Text> }
`

const API = `import { redirect } from '@pyreon/router'
import { computed, signal } from '@pyreon/reactivity'
export const user = signal('')
export const total = () => 1
export const noop = () => {}
export function need(): void { if (user() === '') redirect('/login') }
export async function needLater() { if (user() === '') redirect('/login'); return 1 }
export const items = async () => (await fetch('/items')).json()
export const report = (e: unknown) => { console.error(e) }
export const again = (e: unknown) => { throw e }
export const isOk = computed(() => { if (user() === '') redirect('/login'); return true })
export const api: any = { total, need }
export const plain = { total }
export const first: any = () => second
const second: any = () => () => { need() }
export const calm: any = () => () => undefined
export const plan = [[noop], [need]]
export const steps = () => [() => [need]]
export const calmSteps = () => [() => [noop]]
`

/** What other files give the values that a route's code calls. */
const LATER = `import { redirect } from '@pyreon/router'
import { signal } from '@pyreon/reactivity'
import { extend } from './extend'
import { need, noop, total } from './api'
let expired: () => void = noop
export const setExpired = (f: () => void) => { expired = f }
export const get = async (path: string) => { expired(); return (await fetch(path)).json() }
const handlers: (() => void)[] = []
export const onExpired = (f: () => void) => { handlers.push(f) }
export const runEach = () => { handlers.forEach((h) => h()) }
export const runLoop = () => { for (const h of handlers) h() }
export const runFirst = () => { handlers.shift()!() }
export const byKind = new Map<string, () => void>()
export const runKind = (kind: string) => { byKind.get(kind)!() }
export const current = signal<any>(null)
export const config: any = { auth: null, keep: total }
export const settings = { save: noop, keep: total }
export const keyed: any = {}
export class Client {
  private all: Record<string, (() => void)[]> = {}
  constructor(private readonly failed: () => void) {}
  on(name: string, f: () => void) { (this.all[name] ??= []).push(f) }
  emit(name: string) { this.all[name]?.forEach((f) => f()) }
  get() { this.failed(); return 1 }
}
export const quiet = new Client(noop)
export const strict = new Client(() => { redirect('/login') })
export function start() {
  setExpired(() => { redirect('/login') })
  onExpired(need)
  byKind.set('user', need)
  current.set(() => { redirect('/login') })
  config.auth = { deny: need }
  extend(settings, { save: need })
  const kind = String(user())
  keyed[kind] = need
  quiet.on('fail', need)
  ;(globalThis as any).demandUser = need
}
const user = signal('')
start()
`

const FILES: Files = {
  '/app/api.ts': API,
  '/app/later.ts': LATER,
  '/app/extend.ts': 'export function extend(target: any, more: any) { for (const key of Object.keys(more)) target[key] = more[key] }',
  '/app/need.ts': "import { need } from './api'\nexport default () => { need() }",
  '/app/barrel.ts': "export { default as requireUser } from './need'\nconst make = () => ({ check: () => { redirect('/login') } })\nexport const { check } = make()\nimport { redirect } from '@pyreon/router'",
  '/app/leave.ts': "import * as Router from '@pyreon/router'\nconst { redirect: go } = Router\nexport const leave = () => { go('/login') }\nexport const leaveBy = (name: string) => { (Router as any)[name]('/login') }",
  '/app/install.ts': "import { getActiveRouter } from '@pyreon/router'\nexport default function () { getActiveRouter()!.beforeEach(() => false) }",
  '/app/hooks.ts': "export { default as install } from './install'",
}

const app = (route: string, pre: string, statement = ''): string => `${HEAD}${pre}
export function App() {
  ${statement}
  const router = createRouter({ routes: [{ path: '/', component: Home }, ${route}] })
  return <RouterProvider router={router}><RouterView /></RouterProvider>
}`

const loads = (statement: string, imports: string): string => app(`{ path: '/admin', component: Home, loader: async () => { ${statement}; return 1 } }`, imports)

const page = (statement: string, imports: string): string => app("{ path: '/secret', component: Secret }", `${imports}\nfunction Secret() {\n  ${statement}\n  return <Text>secret</Text>\n}`)

function compile(source: string, target: 'swift' | 'kotlin', more: Files = {}, filename = '/app/App.tsx'): readonly string[] {
  const files: Files = { ...FILES, ...more, '/app/App.tsx': source }
  const moduleIndex = createModuleIndex({ readModule: (path) => files[path], compiledModules: Object.keys(files).filter((path) => path.endsWith('.tsx')) })

  return transform(files[filename]!, { target, filename, moduleIndex }).warnings
}

/** Every statement of `rows` stops the compile in a loader and in a page's body. */
function stops(rows: Record<string, string>, imports: string): void {
  for (const [label, statement] of Object.entries(rows)) {
    it.each(TARGETS)(`${label} (%s)`, (target) => {
      expect(() => compile(loads(statement, imports), target)).toThrow(/^\[Pyreon\] .*route "\/admin" `loader` cannot be lowered to iOS\/Android/)
      if (!statement.includes('await')) expect(() => compile(page(statement, imports), target)).toThrow(/^\[Pyreon\] .*in a component's body.* cannot be lowered to iOS\/Android|^\[Pyreon\] .*this statement of a component's body cannot be lowered/)
    })
  }
}

describe('a function that is handed over later is followed to where it is set', () => {
  stops(
    {
      'a variable another function sets': 'await l.get("/x")',
      'a list, by `forEach`': 'l.runEach()',
      'a list, by a loop': 'l.runLoop()',
      'the first of a list': 'l.runFirst()',
      'a map': "l.runKind('user')",
      'a signal': 'l.current()()',
      'a member set later': 'l.config.auth.deny()',
      'a member copied in under a run-time key': 'l.settings.save()',
      'a member set under a run-time key': 'l.keyed.user()',
      'an instance that keeps lists by name': "l.quiet.emit('fail')",
      'an instance made with it': 'l.strict.get()',
      'the global object': '(globalThis as any).demandUser()',
    },
    "import * as l from './later'",
  )

  it.each(TARGETS)('a component runs what its elements give it (%s)', (target) => {
    const card = (check: string): Files => ({
      '/app/Card.tsx': `import { Text } from '@pyreon/primitives'
import { need } from './api'
const total = () => {}
export function Card(props: { check: () => void }) { props.check(); return <Text>card</Text> }
export function Use() { return <Card check={${check}} /> }`,
    })
    expect(() => compile(page('', ''), target, card('need'), '/app/Card.tsx')).toThrow("`redirect()` in a component's body (/app/api.ts:")
    expect(() => compile(page('', ''), target, card('total'), '/app/Card.tsx')).not.toThrow()
  })

  it.each(TARGETS)('a file compiled alone cannot see who sets it (%s)', (target) => {
    const source = loads('expired()', 'let expired = () => {}\nexport function setExpired(f: () => void) { expired = f }')
    expect(() => transform(source, { target })).toThrow('`expired(…)` runs a function that is set or passed in elsewhere')
  })
})

/** A setter that is called in plain sight with something harmless, and in another way with something that leaves. */
describe('every call that can set a kept function counts', () => {
  const box = (more: string): Files => ({
    '/app/box.ts': `import { signal } from '@pyreon/reactivity'
import { need, noop, user } from './api'
let kept: () => void = noop
export function setKept(f: () => void) { kept = f }
export const run = () => { kept() }
setKept(noop)
const make = (f: () => void) => ({ go: () => { f() } })
const now = (f: () => void) => { let own = noop; own = f; own() }
${more}`,
  })
  const loader = loads('b.run()', "import * as b from './box'")
  const ways = {
    'given to another function with it': 'const apply = (f: any, v: any) => f(v)\napply(setKept, need)',
    'in a list': '[setKept].forEach((set) => set(need))',
    'in a table, by a run-time key': 'const table: any = { setKept }\ntable[String(user())](need)',
    'in a map': "new Map([['x', setKept]]).get('x')!(need)",
    'in a signal': 'signal(setKept)()(need)',
    'under another name': 'const set = setKept\nset(need)',
    'by `call`': 'setKept.call(null, need)',
    'by `apply`': 'setKept.apply(null, [need])',
    'by `bind`': 'setKept.bind(null, need)()',
    'after `bind`': 'const set = setKept.bind(null)\nset(need)',
    'by `Reflect.apply`': 'Reflect.apply(setKept, null, [need])',
    'by a promise': 'Promise.resolve(need).then(setKept)',
    'by a package': "import { apply } from '@acme/apply'\napply(setKept, need)",
    'through an object that another function replaces': 'let one = make(noop)\nexport const swap = () => { one = make(need) }\nsetKept(() => { one.go() })',
  }
  for (const [label, more] of Object.entries(ways)) {
    it.each(TARGETS)(`${label} (%s)`, (target) => {
      expect(() => compile(loader, target, box(more))).toThrow('it can end with `redirect()` (/app/api.ts:')
    })
  }

  it.each(TARGETS)('a call that belongs to other code does not (%s)', (target) => {
    for (const more of [
      'const one = make(noop)\nsetKept(() => { one.go() })\nexport const press = () => { make(need).go() }',
      'setKept(() => { now(noop) })\nexport const press = () => { now(need) }',
    ]) {
      expect(() => compile(loader, target, box(more)), more).not.toThrow()
    }
  })
})

describe('a function that is reached in several steps', () => {
  const A = "import * as a from './api'"
  stops(
    {
      'each answers the next': 'let next: any = a.first; while (next) next = next()',
      'lists in a list': 'for (const group of a.plan) for (const f of group) f()',
      'a function that answers functions': 'a.steps().forEach((step) => { step().forEach((f) => f()) })',
      'put together by `reduce`': '[a.need].reduce((before: any, f) => () => { before(); f() }, a.noop)()',
      'a value of a comma': 'let one = (a.need(), 1)',
    },
    A,
  )

  it.each(TARGETS)('compiles when none of them can leave (%s)', (target) => {
    for (const statement of ['let next: any = a.calm; while (next) next = next()', 'a.calmSteps().forEach((step) => { step().forEach((f) => f()) })']) {
      expect(() => compile(loads(statement, A), target), statement).not.toThrow()
    }
  })
})

/** The build compiles such a file with the hook put into the component, and other files still import the file as it is. */
describe('a file with a hook of its own', () => {
  const HOOKS = `import * as a from './api'
function useCheck(run: () => void) { const n = signal(0); run(); return n }
function useCalm(run: () => void) { const n = signal(0); return n }
export const handlers: (() => void)[] = []`
  const using = (hook: string): string => page(`const n = ${hook}`, HOOKS).replace('<Text>secret</Text>', '<Text>{n()}</Text>')

  it.each(TARGETS)('what the hook runs counts as the component (%s)', (target) => {
    expect(() => compile(using('useCheck(a.need)'), target)).toThrow("`redirect()` in a component's body")
    expect(() => compile(using('useCheck(a.noop)'), target)).not.toThrow()
    expect(() => compile(using('useCalm(a.need)'), target)).not.toThrow()
  })

  it.each(TARGETS)('another file fills its list (%s)', (target) => {
    const more = (f: string): Files => ({ '/app/fill.ts': `import { handlers } from './App'\nimport { ${f} } from './api'\nhandlers.push(${f})\nexport const check = () => { handlers.forEach((h) => h()) }` })
    const source = using('useCalm(a.noop)').replace('component: Secret', 'component: Secret, loader: () => { check(); return 1 }').replace('import * as a', "import { check } from './fill'\nimport * as a")
    expect(() => compile(source, target, more('need'))).toThrow('it can end with `redirect()` (/app/api.ts:')
    expect(() => compile(source, target, more('noop'))).not.toThrow()
  })
})

describe('an import that cannot be read stops the compile with the reason', () => {
  const unread = (label: string, source: string, why: string): void =>
    void it.each(TARGETS)(`${label} (%s)`, (target) => {
      expect(() => compile(source, target)).toThrow(why)
    })
  unread('a file that is not there', loads('gone()', "import { gone } from './gone'"), "`gone` cannot be read: './gone' was not found")
  unread('a file that is not there, in a page', page('gone()', "import { gone } from './gone'"), "`gone` cannot be read: './gone' was not found")
  unread('an alias of the bundler', loads('gone()', "import { gone } from '@/user'"), "`gone` cannot be read: '@/user' was not found (a path alias has to be in the `paths` of tsconfig.json)")
  unread('a file that may add a guard', app("{ path: '/x', component: Home }", "import { gone } from './gone'", 'gone()'), "`gone` cannot be read: './gone' was not found (a path alias has to be in the `paths` of tsconfig.json) (/app/App.tsx:8:3). What it runs can decide who sees a page, so the app is not compiled to iOS/Android without it.")

  stops({ 'a default export under a name': 'b.requireUser()', 'a destructured export': 'b.check()' }, "import * as b from './barrel'")

  it.each(TARGETS)('a guard added behind a barrel (%s)', (target) => {
    expect(() => compile(app("{ path: '/x', component: Home }", "import { install } from './hooks'", 'install()'), target)).toThrow('`install` adds a guard to the router (/app/install.ts:')
  })
})

describe('`redirect` is found by what it is, not by how it is spelled', () => {
  stops(
    {
      'out of a namespace': 'v.leave()',
      'by a key': "v.leaveBy('redirect')",
      'of a dynamic import': "const { redirect } = await import('@pyreon/router'); redirect('/login')",
      'of a dynamic import, renamed': "const { redirect: go } = await import('@pyreon/router'); go('/login')",
      'given to `then`': "await import('@pyreon/router').then((r) => r.redirect('/login'))",
      'given to `then`, taken apart': "await import('@pyreon/router').then(({ redirect: go }) => go('/login'))",
    },
    "import * as v from './leave'",
  )
})

describe('a handler ends an exit only when it cannot end so itself', () => {
  stops(
    {
      '`catch` that throws again': 'try { a.need() } catch (e) { a.report(e); throw e }',
      '`catch` that throws again sometimes': "try { a.need() } catch (e) { if (a.user() === 'x') throw e }",
      '`catch` that calls one that throws': 'try { a.need() } catch (e) { a.again(e) }',
      '`catch` that leaves itself': 'try { a.total() } catch { a.need() }',
      'only `finally`': 'try { a.need() } finally { a.noop() }',
      'a promise nobody awaits in the `try`': 'try { return a.needLater() } catch { await a.items() }',
      '`.catch` that throws again': 'await a.needLater().catch(a.again)',
      'a step after `.catch`': 'await a.items().catch(() => []).then(() => a.need())',
      'a promise in a variable that the `try` hands on': 'const all = a.needLater(); try { return all } catch { await a.items() }',
      'one of the promises that the `try` hands on': 'try { return a.user() === "" ? a.items() : a.needLater() } catch { await a.items() }',
      'a function that gives a promise nobody awaits': 'const later = () => a.needLater(); try { return later() } catch { await a.items() }',
      '`.catch` on a function that runs one first': 'const start = () => { a.need(); return a.items() }; await start().catch(() => [])',
      '`.catch` on a function that gives it before its end': 'const start = () => { if (a.user() === "x") return a.items(); a.need(); return a.items() }; await start().catch(() => [])',
      '`.catch` on a variable with one that ran': 'const all = (a.need(), a.items()); await all.catch(() => [])',
      '`.catch` on a promise that is given one': 'const start = async (f: any) => f; await start(a.need()).catch(() => [])',
      'what runs before the promise': 'await (a.need(), a.items()).catch(() => [])',
    },
    "import * as a from './api'",
  )

  it.each(TARGETS)('and then it compiles (%s)', (target) => {
    const calm = {
      '`catch` with a result': 'try { a.need() } catch { return 0 }',
      '`catch` that reports': 'try { return await a.items() } catch (e) { a.report(e); return [] }',
      '`.catch` with a result': 'return a.items().catch(() => [])',
      '`.catch` with a result, on one that leaves': 'return a.needLater().catch(() => 0)',
      '`.catch` that reports': 'return a.items().catch(a.report)',
      'a `try` that hands on a list, which nobody waits for': 'try { return [a.needLater()] } catch { return [] }',
      'a `try` that hands on a value': 'const wrap = () => a.total(); try { return wrap() } catch { return 0 }',
      'a `try` that hands on what it waited for': 'try { return await a.needLater() } catch { return 0 }',
      '`.catch` after a step': 'return a.needLater().then((n) => n).finally(a.noop).catch(() => 0)',
      '`.catch` on a new promise': 'return new Promise((done) => { done(1) }).catch(() => 0)',
      '`.catch` on a function that gives one': 'const start = () => { a.noop(); return a.needLater() }; return start().catch(() => 0)',
      '`.catch` on a short function that gives one': 'const start = () => a.needLater(); return start().catch(() => 0)',
      'the second function of `then`': 'return a.needLater().then((n) => n + 1, () => 0)',
    }
    for (const [label, statement] of Object.entries(calm)) expect(() => compile(loads(statement, "import * as a from './api'"), target), label).not.toThrow()
  })
})

describe('a function of a package that cannot be read', () => {
  const PACKAGE = "import auth, { can, requireUser } from '@acme/auth'\nimport { user } from './api'"
  const why = "is called for what it does, and the compiler cannot read the package '@acme/auth'"
  const rows = {
    'called as a statement': 'requireUser()',
    'a member': 'auth.requireUser()',
    'after a condition': "user() === '' && requireUser()",
    'in an `if`': "if (user() === '') requireUser()",
    'under another name': 'const check = requireUser; check()',
    'one of a list': '[requireUser].forEach((check) => check())',
    'given to a function of the app': 'const run = (f: () => void) => { f() }; run(requireUser)',
  }
  for (const [label, statement] of Object.entries(rows)) {
    it.each(TARGETS)(`stops the compile: ${label} (%s)`, (target) => {
      expect(() => compile(loads(statement, PACKAGE), target)).toThrow(why)
      expect(() => compile(page(statement, PACKAGE), target)).toThrow(why)
    })
  }

  it.each(TARGETS)('stops the compile in a guard, and where it is given the router (%s)', (target) => {
    const guard = app("{ path: '/x', component: Home, beforeEnter: () => { requireUser(); return true } }", PACKAGE)
    expect(() => compile(guard, target)).toThrow("a route guard cannot be lowered to iOS/Android: it reads `requireUser` from '@acme/auth'")
    const given = app("{ path: '/x', component: Setup }", "import { installGuards } from '@acme/auth'\nimport { useRouter } from '@pyreon/router'\nfunction Setup() { const router = useRouter(); installGuards(router); return <Text>x</Text> }")
    expect(() => compile(given, target)).toThrow("the router is given to `installGuards` from '@acme/auth', which the compiler cannot read")
  })

  it.each(TARGETS)('compiles where its result is used, and where the user acts (%s)', (target) => {
    for (const statement of ["return can('read')", "const ok = can('read'); if (ok) return 2", 'const session = await auth.session(); return session.name']) {
      expect(() => compile(loads(statement, PACKAGE), target), statement).not.toThrow()
    }
    const press = page('', `${PACKAGE}\nimport { Button } from '@pyreon/primitives'`).replace('<Text>secret</Text>', '<Button onPress={() => { requireUser() }}>x</Button>')
    expect(() => compile(press, target)).not.toThrow()
  })
})

it.each(TARGETS)('code that only looks alike compiles (%s)', (target) => {
  const calm = {
    'a member beside one that leaves': 'return a.api.total()',
    'every function of an object without one': 'Object.values(a.plain).forEach((f) => f())',
    'methods of the platform': "return [3, 1].map((n) => n * 2).filter((n) => n > 2).join(',').split(',')",
    'a member beside one set later': 'return l.config.keep()',
    'a member beside a copied one': 'return l.settings.keep()',
  }
  for (const [label, statement] of Object.entries(calm)) expect(() => compile(loads(statement, "import * as a from './api'\nimport * as l from './later'"), target), label).not.toThrow()
})

it.each(TARGETS)('a handler set under a run-time key says nothing about other calls (%s)', (target) => {
  const more: Files = {
    '/app/Column.tsx': `import { Stack, Text } from '@pyreon/primitives'
export function Column(props: { id: string; cards: () => string[] }) {
  const cards = props.cards
  const window: any = globalThis
  window.moves[props.id] = () => { cards().reverse() }
  return <Stack><Text>{cards()[0]}</Text></Stack>
}
export function Board(props: { columns: Record<string, () => string[]>; id: string }) { return <Column id={props.id} cards={props.columns[props.id]!} /> }`,
  }
  expect(() => compile(loads('return a.items()', "import * as a from './api'"), target, more, '/app/Column.tsx')).not.toThrow()
})

it.each(TARGETS)('a guard that asks a set compiles, also in a file that the index does not have (%s)', (target) => {
  const source = app("{ path: '/x', component: Home, beforeEnter: (to) => !closed.has(to.path) || authed() }", "const closed = new Set(['/x'])")
  expect(transform(source, { target, filename: '/app/App.tsx', moduleIndex: createModuleIndex({ readModule: () => undefined }) }).warnings).toEqual([])
})

// An app can be larger than the stack: what a guard runs is a list of work, not a call for each step.
describe.each(TARGETS)('a chain of 1200 functions is followed to its end (%s)', (target) => {
  const chain = (last: string): string => [...Array.from({ length: 1200 }, (_, i) => `const f${i} = (): number => f${i + 1}()`), `const f1200 = (): number => { ${last}; return 1 }`].join('\n')

  it('one that ends calmly compiles', () => {
    expect(() => compile(loads('return f0()', chain("console.log('end')")), target)).not.toThrow()
  }, 60_000)

  it('one whose last function leaves is refused', () => {
    expect(() => compile(loads('return f0()', `import { redirect } from '@pyreon/router'\n${chain("redirect('/login')")}`), target)).toThrow(/route "\/admin" `loader` cannot be lowered/)
  }, 60_000)
})

// An object of the file that is compiled: the app's index holds a tree of its own for that file.
describe.each(TARGETS)('a member that the same file replaces is what the file gives it (%s)', (target) => {
  const pre = "import { redirect } from '@pyreon/router'\nconst calm: any = { go: () => 1 }\nconst theCalm = () => calm\nconst key = String(Date.now())\n"

  it.each([
    ['under a key only known at run time', "calm[key] = () => { redirect('/login') }"],
    ['through a function that gives the object', "theCalm()[key] = () => { redirect('/login') }"],
    ['by a function that is given the key', "const set = (name: string) => { calm[name] = () => { redirect('/login') } }\nset('go')"],
    ['under its name', "calm.go = () => { redirect('/login') }"],
  ])('%s', (_, write) => {
    expect(() => compile(loads('calm.go()', pre + write), target)).toThrow(/route "\/admin" `loader` cannot be lowered/)
  })

  it('an object that nothing writes to keeps its own', () => {
    expect(() => compile(loads('calm.go()', `${pre}const other: any = {}\nother[key] = () => { redirect('/login') }`), target)).not.toThrow()
  })

  it('of two objects with the same text, only the one that is written to', () => {
    const two = `${pre}const app: any = { first: { go: () => 1 }, second: { go: () => 1 } }\napp.second[key] = () => { redirect('/login') }`
    expect(() => compile(loads('app.second.go()', two), target)).toThrow(/route "\/admin" `loader` cannot be lowered/)
    expect(() => compile(loads('app.first.go()', two), target)).not.toThrow()
  })
})

// What a value stands for is remembered for each expression; past a certain depth, the innermost one is worked out first.
describe('a value that comes through a long chain', () => {
  const REFUSED = /route "\/admin" `loader` cannot be lowered/
  const chain = (length: number, link: (i: number) => string, end: string): string => ["import { redirect } from '@pyreon/router'", ...Array.from({ length }, (_, i) => link(i)), end].join('\n')
  const functions = (length: number, end: string): string => chain(length, (i) => `const g${i} = () => g${i + 1}()`, `const g${length} = () => ${end}`)

  it.each([3, 1200])('%i functions that give `redirect` back', (length) => {
    expect(() => compile(loads("g0()('/login')", functions(length, 'redirect')), 'swift')).toThrow(REFUSED)
  }, 60_000)

  it.each([3, 1200])('%i functions that give an object with it', (length) => {
    expect(() => compile(loads("g0().go('/login')", functions(length, '({ go: redirect })')), 'swift')).toThrow(REFUSED)
  }, 60_000)

  it.each([3, 1200])('%i names for it', (length) => {
    expect(() => compile(loads("r0('/login')", chain(length, (i) => `const r${i} = r${i + 1}`, `const r${length} = redirect`)), 'swift')).toThrow(REFUSED)
  }, 60_000)

  it.each([3, 1200])('%i functions in a circle, one of which can leave', (length) => {
    expect(() => compile(loads('g0()()', functions(length, "(Math.random() > 2 ? g0() : () => redirect('/login'))")), 'swift')).toThrow(REFUSED)
  }, 60_000)

  // The place that writes under a key only known at run time reaches the object through a chain of its own.
  const replaced = (length: number, by: string): string =>
    loads('g0()()', [functions(length, 'calm.go'), 'const calm: any = { go: () => 1 }', ...Array.from({ length: 20 }, (_, i) => `const d${i} = () => d${i + 1}()`), 'const d20 = () => calm', 'const key = String(Date.now())', `d0()[key] = ${by}`].join('\n'))

  it.each([1, ...Array.from({ length: 40 }, (_, i) => 65 + i)])('%i functions before a member that another place replaces', (length) => {
    expect(() => transform(replaced(length, "() => { redirect('/login') }"), { target: 'swift', filename: '/app/App.tsx' })).toThrow(REFUSED)
  })

  it('the same with a function that ends calmly', () => {
    expect(() => transform(replaced(85, '() => 2'), { target: 'swift', filename: '/app/App.tsx' })).not.toThrow()
  })
})

// What a list of unknown origin is given is asked for once; a list that is known before it says nothing about the next.
describe.each(TARGETS)('a list that a function fills through its parameter (%s)', (target) => {
  const pre = `import { redirect } from '@pyreon/router'
const others: any[] = [() => 1]
const rules: any[] = [() => 1]
function add(all: any) { all.push(() => { redirect('/login') }) }
add(rules)`

  it.each([
    ['alone', 'for (const rule of rules) rule()', ''],
    ['after a function that goes over another one under a name of its own', 'run(others); for (const rule of rules) rule()', 'function run(all: any) { const own = all; for (const f of own) f() }'],
    ['in a function that goes over both', 'run(others)', 'function run(all: any) { const own = all; for (const f of own) f(); for (const f of rules) f() }'],
  ])('%s', (_, statement, more) => {
    expect(() => compile(loads(statement, `${pre}\n${more}`), target)).toThrow(/route "\/admin" `loader` cannot be lowered/)
  })
})

// A getter runs when its member is read; nobody calls it.
describe.each(TARGETS)('a member that a getter gives (%s)', (target) => {
  const getters = (send: string): Record<string, readonly [string, string]> => ({
    'of an object': [`class Client { send() { ${send} } }\nconst shared = new Client()\nconst kit = { get client() { return shared } }`, 'kit.client.send()'],
    'of a class': [`class Client { static get instance() { return shared } send() { ${send} } }\nconst shared = new Client()`, 'Client.instance.send()'],
    'of an instance': [`class Kit { get client() { return { send: () => { ${send} } } } }\nconst kit = new Kit()`, 'kit.client.send()'],
    'that gives a function': [`const kit = { get send() { return () => { ${send} } } }`, 'kit.send()'],
    'of an object that a getter gives': [`const kit = { get inner() { return { get client() { return { send: () => { ${send} } } } } } }`, 'kit.inner.client.send()'],
  })

  it.each(Object.entries(getters("console.log('sent')")))('%s', (_, [pre, statement]) => {
    expect(() => compile(loads(statement, pre), target)).not.toThrow()
  })

  it.each(Object.entries(getters("redirect('/login')")))('%s, and what it does ends the page', (_, [pre, statement]) => {
    expect(() => compile(loads(statement, `import { redirect } from '@pyreon/router'\n${pre}`), target)).toThrow(/route "\/admin" `loader` cannot be lowered/)
  })
})

// TypeScript accepts these with a type, and they are in a file for as long as somebody types.
it.each([
  ['a constant', 'const own: any = own'],
  ['a part of itself', 'const { in: own }: any = own'],
  ['two of them', 'const own: any = other\nconst other: any = own'],
  ['what it holds', 'const own: any = own.get("a")'],
])('a value that is defined through itself has an end: %s', (_, pre) => {
  expect(() => compile(loads('own.x(1)', pre), 'swift')).not.toThrow(/call stack/)
})
