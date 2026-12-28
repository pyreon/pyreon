/** 0.62: the global guards run before the steps of the routes, and `beforeLeave` asks the records that are left. */
import { describe, expect, it } from 'vitest'
import { routerGuardOrder } from '../codemods/router-guard-order'

/** The places it lists, as `file:line guard|leave`. It never changes a file. */
function listed(files: Record<string, string>): string[] {
  const found = routerGuardOrder.transformProject('/app', Object.entries(files).map(([path, source]) => ({ path, source })), 'pyreon upgrade')
  expect(found.files).toEqual([])

  return found.byHand.map(({ path, line, message }) => `${path}:${line} ${message.startsWith('This global guard') ? 'guard' : 'leave'}`)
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
