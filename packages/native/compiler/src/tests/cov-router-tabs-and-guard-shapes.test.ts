// Coverage: parse.ts — router config shapes the router suites do not write.
//
//   - `routerTabs([...])` entries: a template-literal name / root without holes is a literal; an entry that is not
//     `{ name, root }` literals, and a second tab of the same name, are each named and dropped, and the rest stay;
//   - inline guards: a destructured parameter refuses with the parameter rule; a guard with a third parameter refuses
//     with "more than (to, from)"; a block-body guard whose own locals and nested callbacks bind names (object, array,
//     rest and default patterns) reads nothing from outside, so it LOWERS — the free-name walk subtracts what the
//     guard binds itself.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'

const TABS = readFileSync(join(import.meta.dirname, '../fixtures/router-tabs.tsx'), 'utf8')

const withTabs = (entries: string): string => {
  const out = TABS.replace(/\n(\s+)tabs: routerTabs\(\[[\s\S]*?\]\),/, (_m, pad: string) => `\n${pad}tabs: routerTabs([${entries}]),`)
  expect(out).not.toBe(TABS)
  return out
}

describe('routerTabs entries', () => {
  it('a hole-free template literal is a literal name / root', () => {
    const out = transform(withTabs("{ name: `feed`, root: `/feed` }, { name: 'me', root: '/me' }"), { target: 'swift' })
    expect(out.code).toContain('PyreonRouter(tabs: [PyreonRouterTab(name: "feed", root: "/feed"), PyreonRouterTab(name: "me", root: "/me")])')
    expect(out.warnings).toEqual([])
  })

  it('a non-literal entry and a duplicate name are each named and dropped; the rest stay', () => {
    const out = transform(
      withTabs("{ name: 'feed', root: '/feed' }, { name: `x${1}`, root: '/x' }, 'me', { name: 'feed', root: '/me' }, { name: 'me', root: '/me' }"),
      { target: 'kotlin' },
    )
    expect(out.code).toContain('PyreonRouter(tabs = listOf(PyreonRouterTab("feed", "/feed"), PyreonRouterTab("me", "/me")))')
    const w = out.warnings.join('\n')
    expect(out.warnings.filter((x) => x.includes('each entry must be `{ name:'))).toHaveLength(2)
    expect(w).toContain('a second tab named "feed" is DROPPED — tab names must be distinct.')
  })
})

const app = (opts: string): string => `import { createRouter, RouterProvider, RouterView } from '@pyreon/router'
import { Text } from '@pyreon/primitives'
const BLOCKED = ['/admin', '/root']
function HomePage() { return <Text>home</Text> }
export function App() {
  const router = createRouter({ routes: [{ path: '/', component: HomePage }, { path: '/admin', component: HomePage }], ${opts} })
  return <RouterProvider router={router}><RouterView /></RouterProvider>
}`

describe('inline guard shapes', () => {
  it('a destructured parameter is refused with the parameter rule', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      expect(() => transform(app("beforeEach: [({ path }) => path !== '/admin']"), { target }), target).toThrow(
        'router `beforeEach` cannot be lowered to iOS/Android: the parameters of an inline guard must be plain names',
      )
    }
  })

  it('a third parameter is refused', () => {
    expect(() => transform(app("beforeEach: [(to, from, extra) => to.path !== '/admin']"), { target: 'swift' })).toThrow(
      'an inline guard takes more than (to, from).',
    )
  })

  it('a block body that binds its own names through every pattern reads nothing from outside, and lowers', () => {
    const guard = `(to) => {
      const { length } = to.path
      const [first, second] = BLOCKED
      const hit = BLOCKED.some((b) => b === to.path)
      return !hit && first !== second && length > 0
    }`
    for (const target of ['swift', 'kotlin'] as const) {
      const r = transform(app(`beforeEach: [${guard}]`), { target })
      expect(r.warnings.filter((w) => w.includes('inline guard')), target).toEqual([])
      expect(r.code, target).toMatch(target === 'swift' ? /PyreonRouter\(.*beforeEach: \[\w/ : /PyreonRouter\(.*beforeEach = listOf<\(String\) -> Boolean>\(::/)
    }
  })

  it('a parameter the compiler cannot lower in a guard is a compile error about the parameter, not about a captured name', () => {
    const guard = `(to) => {
      const [first, ...rest] = BLOCKED
      const hit = BLOCKED.some((b = first) => b === to.path)
      const tail = rest.find(({ length: n }) => n === to.path.length)
      return !hit && tail === undefined
    }`
    for (const target of ['swift', 'kotlin'] as const) {
      expect(() => transform(app(`beforeEach: [${guard}]`), { target }), target).toThrow(
        /part of it has no native lowering\. .*a parameter with a default \(`b`\) has no form/,
      )
    }
  })
})
