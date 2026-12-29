/** 0.62: the global guards run before the steps of the routes, a parent's before its child's, and `beforeLeave` asks the records that are left. */
import { describe, expect, it } from 'vitest'
import { routerGuardOrder } from '../codemods/router-guard-order'

const KINDS = { 'This global guard': 'guard', 'This `beforeEnter`': 'parent', 'The `beforeLeave`': 'leave', 'An `onBeforeRouteLeave`': 'leave hook', 'Two `<RouterView>`': 'view' }

/** The places it lists, as `file:line kind`. It never changes a file. */
function listed(files: Record<string, string>): string[] {
  const found = routerGuardOrder.transformProject('/app', Object.entries(files).map(([path, source]) => ({ path, source })), 'pyreon upgrade')
  expect(found.files).toEqual([])

  return found.byHand.map(({ path, line, message }) => `${path}:${line} ${Object.entries(KINDS).find(([start]) => message.startsWith(start))?.[1] ?? message.split(':')[0]}`)
}

const FROM_ROUTER = `import { createRouter, useRouter } from '@pyreon/router'\n`

describe('global guards', () => {
  it('lists each one: the option, a list by name, a call', () => {
    expect(
      listed({
        'src/router.ts': `import { createRouter } from '@pyreon/router'
import { routes } from './routes'
import { session } from './session'
const signedIn = () => session() !== null
export const router = createRouter({
  routes,
  beforeEach: [
    signedIn,
    (to) => to.path === '/login' || signedIn(),
    async () => (await fetch('/me')).ok,
  ],
})
router.beforeEach((to) => (session()?.suspended ? '/suspended' : true))
`,
        'src/more.ts': `import { createRouter, useRouter } from '@pyreon/router'
import { check } from './check'
const guards = [check]
createRouter({ routes: [], beforeEach: guards })
const app = useRouter()
app.beforeEach(check)
`,
      }),
    ).toEqual(['src/router.ts:8 guard', 'src/router.ts:9 guard', 'src/router.ts:10 guard', 'src/router.ts:13 guard', 'src/more.ts:3 guard', 'src/more.ts:6 guard'])
  })

  it.each([
    ['a method', 'createRouter({ routes: [], beforeEach(to) { return check(to) } })'],
    ['by text', "useRouter()['beforeEach'](check)"],
    ['of a parameter', 'export const install = (r: Router) => r.beforeEach(check)'],
    ['of a parameter without a type', 'export const install = (app) => app.beforeEach(check)'],
    ['destructured', 'const { beforeEach } = useRouter(); beforeEach(check)'],
    ['destructured under another name', 'const { beforeEach: guard } = useRouter(); guard(check)'],
    ['destructured in a parameter', 'export const install = ({ beforeEach }: Router) => beforeEach(check)'],
    ['handed on', 'install(useRouter().beforeEach)'],
    ['set later', 'options.beforeEach = check'],
    ['optional', 'getActiveRouter()?.beforeEach(check)'],
  ])('and one that is registered in another way: %s', (_name, code) => {
    expect(listed({ 'src/a.ts': `${FROM_ROUTER}${code}\n` })).toEqual(['src/a.ts:2 guard'])
  })

  it('not the hook of a test runner', () => {
    expect(
      listed({
        'e2e/setup.ts': `import { test } from '@playwright/test'\ntest.beforeEach(async ({ page }) => page.goto('/'))\nbeforeEach(() => reset())\n`,
        'e2e/pages.ts': `import { test as base } from '@playwright/test'\nbase.beforeEach(open)\nconst { beforeEach } = base\nbeforeEach(open)\n`,
        'src/setup.ts': `import { beforeEach } from 'vitest'\nbeforeEach(() => reset())\n`,
      }),
    ).toEqual([])
    expect(routerGuardOrder.matches('src/router.test.ts')).toBe(false)
  })
})

describe('the options of a router in another file', () => {
  const options = `export const base = { scroll: true, beforeEach: [check] }\nexport default { base }\n`

  it.each([
    ['a spread', `import { base } from './options'\ncreateRouter({ ...base, routes: [] })`],
    ['the options themselves', `import { base } from './options'\ncreateRouter(base)`],
    ['through an index file and a new name', `import { shared as mine } from '~/config'\ncreateRouter({ ...mine })`],
    ['a member of the default export', `import all from './options.js'\ncreateRouter(all.base)`],
    ['a member of the module', `import * as all from './options'\ncreateRouter({ ...all.base })`],
    ['only when something is true', `import { base } from './options'\ncreateRouter({ ...(isDev && base), ...(isTest ? base : {}) })`],
  ])('is read where it stands: %s', (_name, code) => {
    expect(listed({ 'src/options.ts': options, 'src/config/index.ts': `export { base as shared } from '../options'\n`, 'src/router.ts': `${FROM_ROUTER}${code}\n` })).toEqual(['src/options.ts:1 guard'])
  })

  it('lists the guards of a list where they are written', () => {
    expect(
      listed({
        'src/router.ts': `${FROM_ROUTER}import { guards } from '@/guards'\ncreateRouter({ routes: [], beforeEach: guards })\n`,
        'src/guards.ts': `export * from './more-guards'\n`,
        'src/more-guards.ts': `export const guards = [\n  signedIn,\n  isOpen,\n]\n`,
      }),
    ).toEqual(['src/more-guards.ts:2 guard', 'src/more-guards.ts:3 guard'])
  })

  it('says it when it cannot follow them', () => {
    const one = { 'src/a.ts': `import { createRouter as make } from '@pyreon/router'\nimport { base } from '@acme/config'\nexport const router = make({ ...base, routes: [] })\n` }
    expect(listed(one)).toEqual(['src/a.ts:3 This router gets its options from elsewhere, read its global guards yourself'])
    expect(listed({ ...one, 'src/b.ts': `import * as R from '@pyreon/router'\nexport const start = (options) => R.createRouter(options)\n` })).toEqual([
      'src/a.ts:3 2 routers (src/a.ts',
    ])
  })

  it.each([
    ['written out', 'createRouter({ routes: [], scroll: true })'],
    ['a list of routes', 'const routes = [{ path: "/", component: Home }]\ncreateRouter(routes)'],
    ['a function of the project with that name', "import { createRouter as own } from './own'\nown(process.argv)"],
  ])('says nothing when there is none: %s', (_name, code) => {
    expect(listed({ 'src/a.ts': `${FROM_ROUTER}${code}\n`, 'src/own.ts': 'export function createRouter(args) {}\n' })).toEqual([])
  })
})

describe('a `beforeEnter` above a `middleware`', () => {
  it.each([
    ['in the child', `{ path: '/t', beforeEnter: isOpen, children: [{ path: ':id', middleware: loadTeam }] }`],
    ['deeper', `{ path: '/t', beforeEnter: isOpen, children: [{ path: ':id', children: [{ path: 'edit', middleware: loadTeam }] }] }`],
    ['in a list of another file', `{ path: '/t', beforeEnter: isOpen, children: [...teamRoutes] }`],
    ['a guard from a spread', `{ path: '/t', ...{ beforeEnter: isOpen }, children: teamRoutes }`],
    ['routes that a function makes', `{ path: '/t', beforeEnter: isOpen, children: pagesOf('team') }`],
  ])('is listed: %s', (_name, route) => {
    expect(listed({ 'src/routes.ts': `import { teamRoutes } from './team'\nexport const routes = [${route}]\n`, 'src/team.ts': `export const teamRoutes = [{ path: ':id', middleware: loadTeam }]\n` })).toEqual([
      'src/routes.ts:2 parent',
    ])
  })

  it.each([
    ['no child', `{ path: '/t', beforeEnter: isOpen, middleware: loadTeam }`],
    ['only guards below', `{ path: '/t', beforeEnter: isOpen, children: [{ path: ':id', beforeEnter: isMine }] }`],
    ['no guard above', `{ path: '/t', middleware: loadTeam, children: [{ path: ':id', middleware: loadTeam }] }`],
  ])('is not: %s', (_name, route) => {
    expect(listed({ 'src/routes.ts': `export const routes = [${route}] // beforeEnter\n` })).toEqual([])
  })
})

describe('a layout that is left', () => {
  it('lists the `beforeLeave` of a route with children', () => {
    expect(
      listed({
        'src/routes.ts': `export const routes = [
  { path: '/', component: Home, beforeLeave: ask },
  {
    path: '/edit',
    component: Edit,
    beforeLeave: ask,
    children: [{ path: 'text', component: Text, beforeLeave: ask }],
  },
]
`,
      }),
    ).toEqual(['src/routes.ts:6 leave'])
  })

  const IN_ROUTER = "import { onBeforeRouteLeave } from '@pyreon/router'\n"

  it.each([
    ['in a layout', `${IN_ROUTER}export const Edit = () => {\n  onBeforeRouteLeave(ask)\n  return <main><RouterView /></main>\n}\n`, 3],
    ['in a hook of the app', `${IN_ROUTER}export const useDirty = () => onBeforeRouteLeave(() => !dirty())\n`, 2],
    ['under another name', "import { onBeforeRouteLeave as onLeave } from '@pyreon/router'\nexport function Form() {\n  onLeave(ask)\n}\n", 3],
    ['of the whole module', "import * as router from '@pyreon/router'\nrouter.onBeforeRouteLeave(ask)\n", 2],
    ['handed on', `${IN_ROUTER}\nuse(onBeforeRouteLeave)\n`, 3],
  ])('lists each `onBeforeRouteLeave`: %s', (_name, source, line) => {
    expect(listed({ 'src/a.tsx': source })).toEqual([`src/a.tsx:${line} leave hook`])
  })

  it('not a function of the app with that name', () => {
    expect(listed({ 'src/a.tsx': 'function onBeforeRouteLeave() {}\nonBeforeRouteLeave()\n' })).toEqual([])
  })
})

describe('two views in one component', () => {
  const file = (body: string): Record<string, string> => ({ 'src/app.tsx': `import { RouterView } from '@pyreon/router'\n${body}\n` })

  it.each([
    ['beside each other', 'const App = () => <div><RouterView /><RouterView /></div>'],
    ['in parts of the page', 'function App() {\n  return <div><aside><RouterView /></aside><main><RouterView>{null}</RouterView></main></div> }'],
    ['one that comes and goes', 'const App = () => <div><RouterView /><Show when={() => open()}>{() => <RouterView />}</Show></div>'],
    ['with h()', "const App = () => h('div', null, h(RouterView, null), h(RouterView, null))"],
    ['in a wrapped component', 'export const App = nativeCompat(() => <div><RouterView /><RouterView /></div>)'],
  ])('lists the second one: %s', (_name, body) => {
    expect(listed(file(body))).toEqual([expect.stringMatching(/^src\/app\.tsx:[23] view$/)])
  })

  it.each([
    ['one', 'const App = () => <div><RouterView /></div>'],
    ['two components', 'const Layout = () => <main><RouterView /></main>\nconst App = () => <div><RouterView /></div>'],
    ['two components in one function', 'function start() {\n  const Layout = () => <main><RouterView /></main>\n  const App = () => <div><RouterView /></div>\n}'],
    ['two routes', 'const routes = [{ component: () => <a><RouterView /></a> }, { component: () => <b><RouterView /></b> }]'],
    ['one or the other', 'const App = () => <div>{() => (wide() ? <main><RouterView /></main> : <RouterView />)}</div>'],
    ['two returns', 'function App() {\n  if (wide) return <main><RouterView /></main>\n  return <RouterView />\n}'],
    ['a Match each', '<Switch><Match when={a}><RouterView /></Match><Match when={b}><RouterView /></Match></Switch>'],
    ['a fallback and its content', 'const App = () => <Show when={() => ok()} fallback={<RouterView />}><RouterView /></Show>'],
    ['a tab each', 'const App = () => <Tabs router={router}><Tab><RouterView /></Tab><Tab><RouterView /></Tab></Tabs>'],
    ['a tab each, with h()', "const App = () => h(Tabs, { router }, h(Tab, null, h(RouterView, null)), h(Tab, null, h(RouterView, null)))"],
    ['a tab each, with the function of the router', "const App = () => h('div', null, router.withTab('a', () => h(RouterView, null)), router.withTab('b', () => h(RouterView, null)))"],
    ['the one of another router', 'const App = () => <div><RouterView /><RouterView router={wizard} /></div>'],
    ['the one in a provider of its own', 'const App = () => <div><RouterView /><RouterProvider router={wizard}><RouterView /></RouterProvider></div>'],
    ['the one of another router with h()', "const App = () => h('div', null, h(RouterView, null), h(RouterView, { router: wizard }))"],
  ])('not: %s', (_name, body) => {
    expect(listed(file(body))).toEqual([])
  })

  it('not the views of another library', () => {
    expect(listed({ 'src/app.tsx': `import { RouterView } from 'vue-router'\nconst App = () => <div><RouterView /><RouterView /></div>\n` })).toEqual([])
  })
})
