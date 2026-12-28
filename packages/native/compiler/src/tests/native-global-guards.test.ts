// Round-2 follow-up — global `beforeEach` / `afterEach` guards on
// `createRouter({ ... })`.
//
// Both go into the router's CONSTRUCTOR, so they cover the initial path (the link that opened the app) as well as every
// push / replace. beforeEach decides whether a path is committed (any false → not), afterEach runs once it is.
//
//   Swift  → `@State private var router = PyreonRouter(beforeEach: [authGuard], afterEach: [logHook])`
//   Kotlin → `val router = remember { PyreonRouter(beforeEach = listOf<(String) -> Boolean>(::authGuard),
//              afterEach = listOf<(String) -> Unit>(::logHook)) }`
//
// Inline guards (`beforeEach: [(to) => …]`) lower to a file-level helper
// (native-router-guard-shapes.test.ts). A guard that cannot be lowered is a
// compile error; it is never left out.

import { describe, expect, it } from 'vitest'
import { transform } from '../index'

function src(routerCall: string): string {
  return `
function authGuard(p) { return true }
function logHook(p) {}
function HomePage() { return <Text>home</Text> }
function App() {
  const router = ${routerCall}
  return <RouterProvider router={router}><HomePage/></RouterProvider>
}
`
}

describe('Round-2 follow-up — global beforeEach / afterEach guards on createRouter', () => {
  describe('Swift', () => {
    it('passes the beforeEach guards to the constructor', () => {
      const out = transform(
        src(`createRouter({ routes: [{ path: '/', component: HomePage }], beforeEach: [authGuard] })`),
        { target: 'swift' },
      ).code
      expect(out).toContain('@State private var router = PyreonRouter(beforeEach: [authGuard])')
      expect(out).not.toContain('.beforeEach')
    })

    it('passes the afterEach hooks to the constructor', () => {
      const out = transform(
        src(`createRouter({ routes: [{ path: '/', component: HomePage }], afterEach: [logHook] })`),
        { target: 'swift' },
      ).code
      expect(out).toContain('= PyreonRouter(afterEach: [logHook])')
    })

    it('handles BOTH beforeEach AND afterEach in one config', () => {
      const out = transform(
        src(`createRouter({ routes: [{ path: '/', component: HomePage }], beforeEach: [authGuard], afterEach: [logHook] })`),
        { target: 'swift' },
      ).code
      expect(out).toContain('= PyreonRouter(beforeEach: [authGuard], afterEach: [logHook])')
    })

    it('multiple guards in the same array keep their order', () => {
      const out = transform(
        `
        function g1(p) { return true }
        function g2(p) { return true }
        function HomePage() { return <Text>x</Text> }
        function App() {
          const router = createRouter({ routes: [{ path: '/', component: HomePage }], beforeEach: [g1, g2] })
          return <RouterProvider router={router}><HomePage/></RouterProvider>
        }
        `,
        { target: 'swift' },
      ).code
      expect(out).toContain('= PyreonRouter(beforeEach: [g1, g2])')
    })

    it('falls back to bare init when NO guards configured (back-compat)', () => {
      const out = transform(
        src(`createRouter({ routes: [{ path: '/', component: HomePage }] })`),
        { target: 'swift' },
      ).code
      expect(out).toContain('@State private var router = PyreonRouter()')
    })
  })

  describe('Kotlin', () => {
    it('passes the beforeEach guards to the constructor as :: references', () => {
      const out = transform(
        src(`createRouter({ routes: [{ path: '/', component: HomePage }], beforeEach: [authGuard] })`),
        { target: 'kotlin' },
      ).code
      expect(out).toContain('val router = remember { PyreonRouter(beforeEach = listOf<(String) -> Boolean>(::authGuard)) }')
    })

    it('passes the afterEach hooks to the constructor', () => {
      const out = transform(
        src(`createRouter({ routes: [{ path: '/', component: HomePage }], afterEach: [logHook] })`),
        { target: 'kotlin' },
      ).code
      expect(out).toContain('PyreonRouter(afterEach = listOf<(String) -> Unit>(::logHook))')
    })

    it('falls back to bare remember{} when NO guards configured', () => {
      const out = transform(
        src(`createRouter({ routes: [{ path: '/', component: HomePage }] })`),
        { target: 'kotlin' },
      ).code
      expect(out).toContain('val router = remember { PyreonRouter() }')
    })
  })

  describe('parser — conservative shape', () => {
    it('inline arrow guards in beforeEach LOWER to a synthesized helper (no longer dropped)', () => {
      const res = transform(
        `
        function HomePage() { return <Text>x</Text> }
        function App() {
          const router = createRouter({ routes: [{ path: '/', component: HomePage }], beforeEach: [(p) => true] })
          return <RouterProvider router={router}><HomePage/></RouterProvider>
        }
        `,
        { target: 'swift' },
      )
      // A dropped inline guard left the route ungated on native — a security foot-gun. It is now a file-level helper
      // wired like a named guard (the shapes that still cannot lower warn: native-router-guard-shapes.test.ts).
      expect(res.code).toMatch(/PyreonRouter\(beforeEach: \[__pyreonGuard\d+\]\)/)
      expect(res.warnings.filter((w) => w.includes('router `beforeEach`'))).toEqual([])
    })

    it('a NAMED-function beforeEach guard lowers with no warning (control)', () => {
      const res = transform(
        `
        function authGuard(p) { return true }
        function HomePage() { return <Text>x</Text> }
        function App() {
          const router = createRouter({ routes: [{ path: '/', component: HomePage }], beforeEach: [authGuard] })
          return <RouterProvider router={router}><HomePage/></RouterProvider>
        }
        `,
        { target: 'swift' },
      )
      expect(res.code).toContain('PyreonRouter(beforeEach: [authGuard])')
      expect(res.warnings.some((w) => w.includes('router `beforeEach`'))).toBe(false)
    })

    it('a beforeEach that is not an array literal is a compile error naming the form that works', () => {
      const compile = (): unknown => transform(
        `
        function authGuard(p) { return true }
        function HomePage() { return <Text>x</Text> }
        function App() {
          const router = createRouter({ routes: [{ path: '/', component: HomePage }], beforeEach: authGuard })
          return <RouterProvider router={router}><HomePage/></RouterProvider>
        }
        `,
        { target: 'swift' },
      )
      expect(compile).toThrow('router `beforeEach` cannot be lowered to iOS/Android: `authGuard` is not an array literal')
      expect(compile).toThrow('Write `beforeEach: [guard]`')
    })
  })
})
