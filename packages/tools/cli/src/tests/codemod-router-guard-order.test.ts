/** 0.62: the global guards run before the steps of the routes, and `beforeLeave` asks the records that are left. */
import { describe, expect, it } from 'vitest'
import { routerGuardOrder } from '../codemods/router-guard-order'

/** The places it lists, as `file:line guard|leave`. It never changes a file. */
function listed(files: Record<string, string>): string[] {
  const found = routerGuardOrder.transformProject('/app', Object.entries(files).map(([path, source]) => ({ path, source })), 'pyreon upgrade')
  expect(found.files).toEqual([])

  return found.byHand.map(({ path, line, message }) => `${path}:${line} ${message.startsWith('This global guard') ? 'guard' : message.startsWith('Two') ? 'view' : 'leave'}`)
}

const ROUTES = `export const routes = [{ path: '/app', component: App, middleware: loadSession, children: [] }]\n`

describe('global guards', () => {
  it('lists each one that reads state: the option, a list by name, a call', () => {
    expect(
      listed({
        'src/routes.ts': ROUTES,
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

  it('not one that asks only about its routes and constants', () => {
    expect(
      listed({
        'src/routes.ts': ROUTES,
        'src/router.ts': `import { createRouter } from '@pyreon/router'
const OPEN = ['/login', '/about']
const LEGACY: RegExp = /^\\/old/
function known(to: ResolvedRoute): boolean {
  const { path } = to
  return !LEGACY.test(path)
}
export const router = createRouter({ routes, beforeEach: [(to) => OPEN.includes(to.path) || to.meta.isPublic === true, known] })
`,
      }),
    ).toEqual([])
  })

  it('none in a project whose routes have no step', () => {
    expect(listed({ 'src/router.ts': `import { createRouter } from '@pyreon/router'\ncreateRouter({ routes: [{ path: '/', component: Home }], beforeEach: [signedIn] })\n` })).toEqual([])
  })

  it('the `guard` of a route file of zero is a step', () => {
    const client = `import { useRouter } from '@pyreon/router'\nuseRouter().beforeEach(() => banned() === false)\n`
    expect(listed({ 'src/a.ts': client, 'src/routes/admin.tsx': 'export const guard = () => signedIn()\n' })).toEqual(['src/a.ts:2 guard'])
    expect(listed({ 'src/a.ts': client, 'src/admin.tsx': 'export const guard = () => signedIn()\n' })).toEqual([])
  })

  it('not the hook of a test runner', () => {
    expect(listed({ 'src/routes.ts': ROUTES, 'e2e/router.ts': `import { test } from '@playwright/test'\ntest.beforeEach(async ({ page }) => page.goto('/'))\nbeforeEach(() => reset())\n` })).toEqual([])
    expect(routerGuardOrder.matches('src/router.test.ts')).toBe(false)
  })
})

describe('beforeLeave', () => {
  it('lists the one of a route with children', () => {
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
const hooks = { beforeLeave: ask, children: [] }
`,
      }),
    ).toEqual(['src/routes.ts:6 leave'])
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
