// Branch-coverage matrices for the Swift router dispatch — `<RouterProvider>`,
// the flat and nested `.navigationDestination` builders, the guard wrap, and
// the wildcard fallback.
//
// Every one of these arms decides what a launch or a deep link RENDERS, so
// each spec pairs the shape that produces a branch with the shape that must
// produce the OTHER one: a wildcard present vs absent (a real component vs the
// "no route for" placeholder), a guard present vs absent, a redirect that
// resolves vs one that is skipped.

import { describe, expect, it } from 'vitest'
import { transform } from '../index'

const sw = (src: string) => transform(src, { target: 'swift' })

describe('<RouterProvider> — the router-attr arms', () => {
  it('NO router attr falls through to the generic emit', () => {
    const { code } = sw(`
      export function App() {
        return <RouterProvider><RouterView /></RouterProvider>
      }
    `)
    expect(code).not.toContain('.navigationDestination(')
  })

  it('a NON-IDENTIFIER router expression skips the routes lookup', () => {
    // `routerAttr.value.kind === 'identifier'` is false, so `_routerRoutes`
    // is never consulted and no dispatch is built.
    const { code } = sw(`
      export function Home() { return <Text>H</Text> }
      export function App() {
        const cfg = { r: createRouter({ routes: [{ path: '/', component: Home }] }) }
        return <RouterProvider router={cfg.r}><RouterView /></RouterProvider>
      }
    `)
    expect(code).not.toContain('.navigationDestination(')
  })

  it('an identifier naming a router WITH routes builds the dispatch', () => {
    const { code } = sw(`
      export function Home() { return <Text>H</Text> }
      export function App() {
        const router = createRouter({ routes: [{ path: '/', component: Home }] })
        return <RouterProvider router={router}><RouterView /></RouterProvider>
      }
    `)
    expect(code).toContain('.navigationDestination(for: String.self)')
  })
})

describe('flat dispatch — literal, pattern, redirect and wildcard branches', () => {
  const TABLE = (routes: string, extra = '') => `
    export function Home() { return <Text>H</Text> }
    export function About() { return <Text>A</Text> }
    export function NotFound() { return <Text>404</Text> }
    ${extra}
    export function App() {
      const router = createRouter({ routes: [${routes}] })
      return <RouterProvider router={router}><RouterView /></RouterProvider>
    }
  `

  it('the FIRST emitted branch is `if`, later ones `else if`', () => {
    const { code } = sw(
      TABLE(`{ path: '/', component: Home }, { path: '/about', component: About }`),
    )
    expect(code).toContain('if PyreonRouter.matchPath(__pyreonPath, "/") != nil {')
    expect(code).toContain('else if PyreonRouter.matchPath(__pyreonPath, "/about") != nil {')
  })

  it('NO wildcard → the "no route for" placeholder; a wildcard → its component', () => {
    const none = sw(TABLE(`{ path: '/', component: Home }`)).code
    expect(none).toContain('Pyreon Router: no route for')

    const wild = sw(
      TABLE(`{ path: '/', component: Home }, { path: '*', component: NotFound }`),
    ).code
    expect(wild).toContain('NotFound()')
    expect(wild).not.toContain('Pyreon Router: no route for')
  })

  it('a LITERAL→LITERAL redirect renders the target component directly', () => {
    const { code } = sw(
      TABLE(`{ path: '/old', redirect: '/about' }, { path: '/about', component: About }`),
    )
    expect(code).toContain('PyreonRouter.matchPath(__pyreonPath, "/old") != nil {')
    expect(code).toContain('About()')
  })

  it('a redirect whose SOURCE carries a param renders its target, after the fixed paths', () => {
    const { code } = sw(
      TABLE(`{ path: '/u/:id', redirect: '/about' }, { path: '/about', component: About }`),
    )
    expect(code).toMatch(/matchPath\(__pyreonPath, "\/about"\)[\s\S]*matchPath\(__pyreonPath, "\/u\/:id"\) != nil \{\s*About\(\)/)
  })

  it('a DANGLING redirect (no such target) is skipped', () => {
    const { code } = sw(
      TABLE(`{ path: '/old', redirect: '/nowhere' }, { path: '/', component: Home }`),
    )
    expect(code).not.toContain('matchPath(__pyreonPath, "/old")')
  })

  it('a wildcard-ONLY table emits the fallback with no `if` branch', () => {
    const { code } = sw(TABLE(`{ path: '*', component: NotFound }`))
    expect(code).toContain('NotFound()')
    expect(code).not.toContain('matchPath(__pyreonPath, "*")')
  })
})

describe('param-bearing routes — the three invocation shapes', () => {
  it('a component with a TYPED params prop constructs the synthesized struct', () => {
    const { code } = sw(`
      export function Member(props: { params: { id: string } }) { return <Text>{props.params.id}</Text> }
      export function App() {
        const router = createRouter({ routes: [{ path: '/u/:id', component: Member }] })
        return <RouterProvider router={router}><RouterView /></RouterProvider>
      }
    `)
    expect(code).toContain('if let __pyreonParams = PyreonRouter.matchPath(__pyreonPath, "/u/:id") {')
    expect(code).toMatch(/Member\(params: \w+\(id: __pyreonParams\["id"\] \?\? ""\)\)/)
  })

  it('a NUMBER param field coerces through Int(...) ?? 0; a BOOLEAN compares == "true"', () => {
    const { code } = sw(`
      export function P(props: { params: { n: number; b: boolean } }) { return <Text>x</Text> }
      export function App() {
        const router = createRouter({ routes: [{ path: '/p/:n/:b', component: P }] })
        return <RouterProvider router={router}><RouterView /></RouterProvider>
      }
    `)
    expect(code).toContain('Int(__pyreonParams["n"] ?? "") ?? 0')
    expect(code).toContain('(__pyreonParams["b"] ?? "") == "true"')
  })

  it('a component with NO params prop is invoked bare, and the branch skips the dict binding', () => {
    const { code } = sw(`
      export function Member() { return <Text>u</Text> }
      export function App() {
        const router = createRouter({ routes: [{ path: '/u/:id', component: Member }] })
        return <RouterProvider router={router}><RouterView /></RouterProvider>
      }
    `)
    expect(code).toContain('PyreonRouter.matchPath(__pyreonPath, "/u/:id") != nil {')
    expect(code).toContain('Member()')
    expect(code).not.toContain('Member(params:')
  })
})

describe('nested dispatch — layout chains, guards, wildcard deny-fallback', () => {
  const NESTED = (guard: string, wildcard: string) => `
    export function Layout() { return <Stack><RouterView /></Stack> }
    export function Dash() { return <Text>D</Text> }
    export function Deny() { return <Text>no</Text> }
    export function App() {
      const ok = signal<boolean>(true)
      const router = createRouter({ routes: [
        { path: '/app', component: Layout, children: [
          { path: 'dash', component: Dash${guard} },
        ] },
        ${wildcard}
      ] })
      return <RouterProvider router={router}><RouterView /></RouterProvider>
    }
  `

  it('NO guard emits the render line bare; a guard wraps it in if/else', () => {
    const bare = sw(NESTED('', '')).code
    expect(bare).toContain('Layout { Dash() }')
    expect(bare).not.toMatch(/if ok \{/)

    const guarded = sw(NESTED(', beforeEnter: () => ok()', '')).code
    expect(guarded).toContain('Layout { Dash() }')
    expect(guarded).toMatch(/if ok \{/)
  })

  it('the guard DENY fallback is the wildcard component when one exists, else the text placeholder', () => {
    const noWild = sw(NESTED(', beforeEnter: () => ok()', '')).code
    expect(noWild).toContain('Pyreon Router: access denied to')

    const wild = sw(NESTED(', beforeEnter: () => ok()', `{ path: '*', component: Deny },`)).code
    expect(wild).toContain('Deny()')
    expect(wild).not.toContain('Pyreon Router: access denied to')
  })

  it('a param-bearing NESTED leaf renders inside its layout, with its params', () => {
    const { code } = sw(`
      export function Layout() { return <Stack><RouterView /></Stack> }
      export function Item(props: { params: { id: string } }) { return <Text>x</Text> }
      export function App() {
        const router = createRouter({ routes: [
          { path: '/app', component: Layout, children: [{ path: 'item/:id', component: Item }] },
        ] })
        return <RouterProvider router={router}><RouterView /></RouterProvider>
      }
    `)
    expect(code).toMatch(/if let __pyreonParams = PyreonRouter\.matchPath\(__pyreonPath, "\/app\/item\/:id"\) \{\s*Layout \{ Item\(params: \w+\(id: __pyreonParams\["id"\] \?\? ""\)\) \}/)
    expect(code).toContain('PyreonRouter.matchPath(__pyreonPath, "/app") != nil {')
  })
})
