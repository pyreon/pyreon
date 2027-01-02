// The answers of route guards: guard × state × path → the page that opens, the same on web, iOS and Android.
//
// Each row's answers are written out, and every target is held to them: the web router evaluates the source as it is,
// and the emitted Swift and Kotlin run on the shipped native routers (`route-answers-harness.ts`). A guard that would
// answer differently is refused at compile time, so such a row also carries the form its error advises (`instead`),
// which then has to give the answers the web gives for the original.

import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'
import { type AnswerCase, type Answers, type Target, canAnswerInKotlin, canAnswerInSwift, kotlinAnswers, swiftAnswers, webAnswers } from './route-answers-harness'

const HEAD = `import { Text } from '@pyreon/primitives'
import { computed, signal } from '@pyreon/reactivity'
import { createRouter, notFound, redirect, RouterProvider, RouterView } from '@pyreon/router'
type User = { name: string; banned: boolean | null }
const authed = signal(false)
const token = signal<string | null>(null)
const flag = signal<boolean | null>(null)
const user = signal<User | null>(null)
const count = signal(0)
function Home() { return <Text>Home</Text> }
function Admin() { return <Text>Admin</Text> }
function Lost() { return <Text>Lost</Text> }
function Doc(props: { params: { slug: string } }) { return <Text>{\`Doc:\${props.params.slug}\`}</Text> }
function Shell() { return <RouterView /> }
`

interface Around {
  /** Module-level code. */
  readonly pre?: string
  /** Component code before and after the router is created. */
  readonly local?: string
  readonly after?: string
  /** More router options. */
  readonly options?: string
}

const app = (routes: string, { pre = '', local = '', after = '', options = '' }: Around = {}): string => `${HEAD}${pre}
export function App() {
  ${local}
  const router = createRouter({ routes: [{ path: '/', component: Home }, ${routes}]${options} })
  ${after}
  return <RouterProvider router={router}><RouterView /></RouterProvider>
}`

/** The `/admin` page with one more field. */
const admin = (field: string, around?: Around): string => app(`{ path: '/admin', component: Admin, ${field} }`, around)
const guard = (fn: string, around?: Around): string => admin(`beforeEnter: ${fn}`, around)

const AUTHED = ['authed.set(false)', 'authed.set(true)']
const TOKEN = ['token.set(null)', "token.set('')", "token.set('t')"]
const FLAG = ['flag.set(null)', 'flag.set(false)', 'flag.set(true)']
const ROLE = "type Role = '' | 'admin'\nconst role = signal<Role | null>(null)"
const COUNT = ['count.set(0)', 'count.set(1)', 'count.set(2)', 'count.set(3)']

interface Row {
  readonly app: string
  readonly states?: readonly string[]
  readonly paths?: readonly string[]
  /** For each state, the page of each path (`-` refused, `none` no such route). */
  readonly answers: Answers
  /** The error the native targets give, and the app its advice leads to. */
  readonly refused?: RegExp
  readonly instead?: string
  /** The targets that refuse the app, when the other one answers as the web does. */
  readonly refusedOn?: readonly Target[]
}

const ROWS: Record<string, Row> = {
  // ── What counts as true ──
  '`!!` of a text that may be missing': {
    app: guard('() => !!token()'),
    states: TOKEN,
    answers: ['-', '-', 'Admin'],
  },
  '`!` of a text that may be missing': {
    app: guard('() => !token()'),
    states: TOKEN,
    answers: ['Admin', 'Admin', '-'],
  },
  '`!` of a boolean that may be missing': {
    app: guard('() => !flag()'),
    states: FLAG,
    answers: ['Admin', 'Admin', '-'],
  },
  '`Boolean()` of a boolean that may be missing': {
    app: guard('() => Boolean(flag())'),
    states: FLAG,
    answers: ['-', '-', 'Admin'],
  },
  '`!` of a field behind `?.`': {
    app: guard('() => !user()?.banned'),
    states: ['user.set(null)', "user.set({ name: 'a', banned: null })", "user.set({ name: 'a', banned: false })", "user.set({ name: 'a', banned: true })"],
    answers: ['Admin', 'Admin', 'Admin', '-'],
  },
  // A native string union is an enum: its empty member is falsy, as on the web.
  '`!!` of a string union with an empty member': {
    app: guard('() => !!role()', { pre: ROLE }),
    states: ['role.set(null)', "role.set('')", "role.set('admin')"],
    answers: ['-', '-', 'Admin'],
  },
  'a string union with an empty member, compared': {
    app: guard("() => role() !== null && role() !== ''", { pre: ROLE }),
    states: ['role.set(null)', "role.set('')", "role.set('admin')"],
    answers: ['-', '-', 'Admin'],
  },
  'an object that may be missing': {
    app: guard('() => !!user()'),
    states: ['user.set(null)', "user.set({ name: '', banned: null })"],
    answers: ['-', 'Admin'],
  },
  'a condition on a text that may be missing': { app: guard('() => (token() ? true : false)'), states: TOKEN, answers: ['-', '-', 'Admin'] },
  'an `if` on a text that may be missing': { app: guard("(to) => { if (token()) return true; return to.path === '/x' }"), states: TOKEN, answers: ['-', '-', 'Admin'] },
  '`!` of a number': { app: guard('() => !count()'), states: COUNT, answers: ['Admin', '-', '-', '-'] },

  // ── Object literals ──
  'a field of an object': { app: guard('(to) => { const o = { ok: authed(), path: to.path }; return o.ok }'), states: AUTHED, answers: ['-', 'Admin'] },
  'a field of an object that tests for truth': {
    app: guard('(to) => { const o = { ok: !!token(), path: to.path }; return o.ok }'),
    states: TOKEN,
    answers: ['-', '-', 'Admin'],
  },
  'an object given to a function': {
    app: guard("(to) => may({ path: to.path, level: count() })", { pre: "type Ask = { path: string; level: number }\nfunction may(ask: Ask): boolean { return ask.path !== '/admin' || ask.level > 1 }" }),
    states: COUNT,
    answers: ['-', '-', 'Admin', 'Admin'],
  },
  'an object that holds a call and a short field': {
    app: guard('(to) => { const ok = authed(); const o = { ok, idle: idle(), path: to.path }; return o.ok && o.idle }', { pre: 'function idle(): boolean { return count() === 0 }' }),
    states: ['authed.set(false); count.set(0)', 'authed.set(true); count.set(0)', 'authed.set(true); count.set(1)'],
    answers: ['-', 'Admin', '-'],
  },
  'a list of objects': {
    app: guard("(to): boolean => [{ path: '/admin', least: 2 }, { path: '/x', least: 0 }].some((rule) => rule.path === to.path && count() >= rule.least)"),
    states: COUNT,
    answers: ['-', '-', 'Admin', 'Admin'],
  },

  // ── Exits from the other route functions ──
  'a loader that throws a redirect': {
    app: admin("loader: () => { if (!authed()) throw redirect('/'); return 1 }"),
    states: AUTHED,
    answers: ['-', 'Admin'],
    refused: /route "\/admin" `loader` cannot be lowered to iOS\/Android: it can end with `throw`.*beforeEnter: \(\) => isAllowed\(\)/,
    instead: guard('() => authed()'),
  },
  'a loader whose function calls `redirect()`': {
    app: admin('loader: () => load()', { pre: "function load(): number { if (!authed()) redirect('/'); return 1 }" }),
    states: AUTHED,
    answers: ['-', 'Admin'],
    refused: /route "\/admin" `loader` cannot be lowered to iOS\/Android: it can end with `redirect\(\)`/,
    instead: guard('() => authed()'),
  },

  // ── Global guards ──
  'a guard added through another name for the router': {
    app: admin('', { after: 'const r = router; r.beforeEach(() => authed())' }),
    states: AUTHED,
    answers: ['-', 'Admin'],
    refused: /router `beforeEach` cannot be lowered to iOS\/Android: it adds a guard to a router that exists/,
    instead: app("{ path: '/admin', component: Admin }", { options: ", beforeEach: [(to) => to.path !== '/admin' || authed()]" }),
  },
  'a guard added through a destructured `beforeEach`': {
    app: admin('', { after: "const { beforeEach } = router; beforeEach((to) => to.path !== '/admin' || authed())" }),
    states: AUTHED,
    answers: ['-', 'Admin'],
    refused: /router `beforeEach` cannot be lowered to iOS\/Android: it adds a guard to a router that exists/,
  },
  'a guard added by a function that is given the router': {
    app: admin('', { pre: "function install(r: Router) { r.beforeEach((to) => to.path !== '/admin' || authed()) }", after: 'install(router)' }),
    states: AUTHED,
    answers: ['-', 'Admin'],
    refused: /router `beforeEach` cannot be lowered to iOS\/Android: .*adds a guard to/,
  },

  // ── `switch` ──
  'a case that runs on into the next': {
    app: guard("(to) => { let ok = false; switch (count()) { case 1: ok = to.path === '/admin'; case 2: ok = ok && authed(); break; default: ok = false } return ok }"),
    states: ['count.set(1); authed.set(false)', 'count.set(1); authed.set(true)', 'count.set(2)', 'count.set(3)'],
    answers: ['-', 'Admin', '-', '-'],
    refused: /`case 1` can run on into the next case/,
    instead: guard("(to) => { let ok = false; switch (count()) { case 1: ok = to.path === '/admin'; ok = ok && authed(); break; case 2: ok = ok && authed(); break; default: ok = false } return ok }"),
  },
  'cases that end, and labels that share one': {
    app: guard("(to) => { switch (count()) { case 1: case 2: return authed(); case 3: { if (to.path === '/x') return false; return true } default: return false } }"),
    states: ['authed.set(true); count.set(0)', 'count.set(1)', 'count.set(2)', 'authed.set(false); count.set(2)', 'count.set(3)'],
    answers: ['-', 'Admin', 'Admin', '-', 'Admin'],
  },
  'a `break` inside an `if`, in a loop': {
    app: guard("(to) => { let ok = to.path === '/x'; for (const n of [1, 2]) { switch (n) { case 1: if (authed()) break; return false; default: ok = true } } return ok }"),
    states: AUTHED,
    answers: ['-', 'Admin'],
    refused: /A `break` inside an `if` in a `case` ends the `switch` on the web/,
    refusedOn: ['kotlin'],
    instead: guard("(to) => { let ok = to.path === '/x'; for (const n of [1, 2]) { switch (n) { case 1: if (!authed()) return false; break; default: ok = true } } return ok }"),
  },
  'code after a `break`': {
    app: guard("(to) => { let ok = to.path === '/x'; switch (count()) { case 1: ok = true; break; ok = false; case 2: ok = false; break; default: ok = true } return ok }"),
    states: COUNT,
    answers: ['Admin', 'Admin', '-', 'Admin'],
  },

  // ── Which route a path means ──
  'a fixed path declared after a pattern that covers it': {
    app: app("{ path: '/docs/:slug', component: Doc }, { path: '/docs/internal', component: Admin, beforeEnter: () => authed() }"),
    states: AUTHED,
    paths: ['/docs/internal', '/docs/a'],
    answers: ['- Doc:a', 'Admin Doc:a'],
  },
  'a layout\'s index page, and a pattern beside it': {
    app: app("{ path: '/docs', component: Shell, children: [{ path: ':slug', component: Doc }, { path: '', component: Admin, beforeEnter: () => authed() }] }"),
    states: AUTHED,
    paths: ['/docs', '/docs/a'],
    answers: ['- Doc:a', 'Admin Doc:a'],
  },
  'a pattern with a fixed start before one without': {
    app: app("{ path: '/:slug/edit', component: Doc }, { path: '/docs/:slug', component: Admin, beforeEnter: () => authed() }"),
    states: AUTHED,
    paths: ['/docs/edit', '/a/edit'],
    answers: ['- Doc:a', 'Admin Doc:a'],
  },
  'two routes for one path': {
    app: app("{ path: '/admin', component: Admin, beforeEnter: () => authed() }, { path: '/admin/', component: Home }"),
    states: AUTHED,
    answers: ['-', 'Admin'],
  },
  'a redirect from a pattern': {
    app: app("{ path: '/old/:slug', redirect: '/admin' }, { path: '/old/open', component: Home }, { path: '/admin', component: Admin, beforeEnter: () => authed() }"),
    states: AUTHED,
    paths: ['/old/a', '/old/open'],
    answers: ['- Home', 'Admin Home'],
  },
  'a wildcard inside a guarded parent': {
    app: app("{ path: '/admin', component: Shell, beforeEnter: () => authed(), children: [{ path: 'users', component: Admin }, { path: '*', component: Lost }] }"),
    states: AUTHED,
    paths: ['/admin/users', '/admin/nope'],
    answers: ['- -', 'Admin Lost'],
  },

  // ── What a page and its layouts are given ──
  'a layout and its page both read the parameters': {
    app: app("{ path: '/t/:team', component: Team, children: [{ path: '', component: Home }, { path: 'n/:id', component: Leaf, beforeEnter: () => authed() }] }", {
      pre: `function Team(props: { params: { team: string } }) { return <><Text>{\`\${props.params.team}>\`}</Text><RouterView /></> }
function Leaf(props: { params: { team: string; id: string } }) { return <Text>{\`\${props.params.team}:\${props.params.id}\`}</Text> }`,
    }),
    states: AUTHED,
    paths: ['/t/red', '/t/red/n/7'],
    answers: ['red>Home -', 'red>Home red>red:7'],
  },
  'a layout inside a layout, and a layout that is its own page': {
    app: app("{ path: '/o/:org', component: Org, children: [{ path: 't/:team', component: Team, children: [{ path: 'all', component: Admin }] }] }", {
      pre: `function Org(props: { params: { org: string } }) { return <><Text>{\`\${props.params.org}>\`}</Text><RouterView /></> }
function Team(props: { params: { org: string; team: string } }) { return <><Text>{\`\${props.params.org}/\${props.params.team}>\`}</Text><RouterView /></> }`,
    }),
    paths: ['/o/a', '/o/a/t/b', '/o/a/t/b/all'],
    answers: ['a> a>a/b> a>a/b>Admin'],
  },

  // ── Which value a name means ──
  'component state named like the variables of the emitted dispatch': {
    app: app("{ path: '/admin', component: Admin, beforeEnter: () => path() === 'a' }, { path: '/docs/:slug', component: Doc, beforeEnter: () => params() === 'a' }, { path: '/x', component: Lost, beforeEnter: () => currentPath() === 'a' }", {
      local: "const path = signal('a'); const params = signal('a'); const currentPath = signal('a')",
    }),
    paths: ['/admin', '/docs/b', '/x'],
    answers: ['Admin Doc:b Lost'],
  },
  'a guard that reads the path, and component state named like the file\'s': {
    app: guard("(to) => authed() && to.path === '/admin'", { local: 'const authed = signal(true)' }),
    states: AUTHED,
    answers: ['Admin', 'Admin'],
    refused: /an inline guard reads `authed`, which the component declares, and a native guard runs outside the component/,
    instead: guard("(to) => enabled() && to.path === '/admin'", { pre: 'const enabled = signal(true)' }),
  },
  'a function of the file, and component state named like what it reads': {
    app: guard('() => enter()', { pre: 'function enter(): boolean { return authed() }', local: 'const authed = signal(true)' }),
    states: AUTHED,
    answers: ['-', 'Admin'],
  },

  // ── Several guards ──
  'a parent, its child and a global guard': {
    app: app("{ path: '/admin', beforeEnter: () => authed(), children: [{ path: 'users', component: Admin, beforeEnter: [(to) => to.path !== '/x', () => count() < 2] }] }", { options: ", beforeEach: [() => token() !== 'no']" }),
    states: ["authed.set(false); count.set(0); token.set(null)", 'authed.set(true)', 'count.set(2)', "count.set(0); token.set('no')"],
    paths: ['/admin/users', '/'],
    answers: ['- Home', 'Admin Home', '- Home', '- -'],
  },
  'groups in each other: a child stands in their place, and their own address is no page': {
    app: app("{ path: '/admin', beforeEnter: () => authed(), children: [{ path: 'team', children: [{ path: 'users', component: Admin }] }] }"),
    states: AUTHED,
    paths: ['/admin/team/users', '/admin/team', '/admin'],
    answers: ['- none none', 'Admin none none'],
  },
  'a guard that throws': {
    app: guard('strict', { pre: "function strict(to: { path: string }): boolean { if (!authed()) throw new Error('no'); return to.path === '/admin' }" }),
    states: AUTHED,
    answers: ['-', 'Admin'],
  },
  'an inline guard that throws, and one that catches': {
    app: app(`{ path: '/admin', component: Admin, beforeEnter: (to) => { if (!authed()) throw new Error('no'); return to.path === '/admin' } },
      { path: '/x', component: Lost, beforeEnter: (to) => { try { return strict(to.path) } catch (e) { return count() > 0 } } }`, {
      pre: "function strict(path: string): boolean { if (!authed()) throw new Error('no'); return path === '/x' }",
    }),
    states: ['authed.set(false); count.set(0)', 'count.set(1)', 'authed.set(true); count.set(0)'],
    paths: ['/admin', '/x'],
    answers: ['- -', '- Lost', 'Admin Lost'],
  },
}

const TARGETS = ['swift', 'kotlin'] as const
const asked = (row: Row, source: string): AnswerCase => ({ source, states: row.states ?? [''], paths: row.paths ?? ['/admin'] })
/** What a row runs natively: the app, or the app its error leads to. */
const native = (row: Row): string | undefined => (row.refused === undefined ? row.app : row.instead)

/** Every row's native answers from one program, compiled when the first row asks. */
const once = (answersOf: (apps: AnswerCase[]) => Answers[]): ((label: string) => Answers | undefined) => {
  const rows = Object.entries(ROWS).filter(([, row]) => native(row) !== undefined)
  // A program that does not compile fails every row with the same error, so the outcome is kept either way.
  let outcome: (() => Answers[]) | undefined
  const compile = (): (() => Answers[]) => {
    try {
      const all = answersOf(rows.map(([, row]) => asked(row, native(row)!)))

      return () => all
    } catch (error) {
      return () => {
        throw error
      }
    }
  }

  return (label) => (outcome ??= compile())()[rows.findIndex(([name]) => name === label)]
}

const swift = once(swiftAnswers)
const kotlin = once(kotlinAnswers)

describe.each(Object.entries(ROWS))('%s', (label, row) => {
  it('web', async () => {
    expect(await webAnswers(asked(row, row.app))).toEqual(row.answers)
    if (row.instead !== undefined) expect(await webAnswers(asked(row, row.instead)), 'the advised form').toEqual(row.answers)
  })

  if (row.refused !== undefined) {
    it.each(row.refusedOn ?? TARGETS)('refused by name (%s)', (target) => {
      expect(() => transform(row.app, { target, filename: 'App.tsx' })).toThrow(row.refused!)
    })
  }
  if (native(row) === undefined) return
  it.runIf(canAnswerInSwift())('Swift', () => expect(swift(label)).toEqual(row.answers))
  it.runIf(canAnswerInKotlin())('Kotlin', () => expect(kotlin(label)).toEqual(row.answers))
})
