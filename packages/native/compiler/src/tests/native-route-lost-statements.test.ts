// A statement of a component's body that has no native form is left out. Where it returns, or opens another page, the
// native page would show what the web page does not, so it stops the build instead. What the compiler can lower there,
// an early return of nothing and an inline function of `effect` or `onMount`, compiles.

import { describe, expect, it } from 'vitest'
import { isKotlincAvailable, isSwiftcAvailable, validateKotlin, validateSwiftWithStubs } from '../validate'
import { transform } from './first-party-plugins'
import { compileApp, TARGETS, withPage, type Files } from './route-app'

const TOP = `import { onMount } from '@pyreon/core'
import { effect, watch } from '@pyreon/reactivity'
import { useNavigate, useRouter } from '@pyreon/router'`

const ROUTER = 'const r = useRouter()\n  '
const SHOWN = "this statement of a component's body returns"
const STAYS = "this statement of a component's body navigates"

/** Every statement stops the build of the page with `why`. */
const stops = (rows: Record<string, readonly [statement: string, top?: string, more?: Files]>, why: string): void => {
  for (const [label, [statement, top = '', more]] of Object.entries(rows)) {
    it.each(TARGETS)(`${label} (%s)`, (target) => {
      expect(() => compileApp(withPage(statement, `${TOP}\n${top}`), target, more)).toThrow(why)
    })
  }
}

describe('a statement that returns and has no native form stops the build', () => {
  stops(
    {
      'a block with more than a return': ["if (!authed()) { console.log('no'); return null }"],
      'a `switch`': ['switch (authed()) { case false: return null }'],
      'a `try`': ['try { if (!authed()) return null } catch (e) { console.log(e) }'],
      'a value that is no element': ['if (!authed()) return 0'],
      'a loop': ['for (const ok of [authed()]) { if (!ok) return null }'],
    },
    SHOWN,
  )

  it.each(TARGETS)('one that returns in a function of its own does not (%s)', (target) => {
    expect(() => compileApp(withPage("[1, 2].forEach((n) => { if (n > 1) return; console.log(n) })", TOP), target)).not.toThrow()
  })
})

describe('what a branch of the page runs is searched', () => {
  const NEED = "import { need } from './api'"
  stops({ 'an `if`': ['if (authed()) return <Text>{need()}</Text>', NEED], 'an `else`': ['if (authed()) return <Text>a</Text>\n  else return <Text>{need()}</Text>', NEED] }, "`redirect()` in a component's body")
})

describe('an early return of nothing shows nothing', () => {
  const page = (nothing: string): string => `import { Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'
const authed = signal(false)
export function Page() {
  if (!authed()) ${nothing}
  return <Text>secret</Text>
}`
  const EMPTY = { swift: /if !\S*authed \{\s+EmptyView\(\)\s+\} else \{\s+Text\("secret"\)/, kotlin: /if \(!\S*authed\) null else Text\(text = "secret"\)/ }
  for (const nothing of ['return', 'return null', 'return undefined', "return ''", 'return false', '{ return null }']) {
    it.each(TARGETS)(`\`${nothing}\` (%s)`, (target) => {
      const { code, warnings } = transform(page(nothing), { target })
      expect(warnings).toEqual([])
      expect(code).toMatch(EMPTY[target])
    })
  }

  it.each(TARGETS)('in a function that returns an element, whatever its name (%s)', (target) => {
    const row = page('return null').replace('function Page', 'function row')
    expect(transform(row, { target }).code).toMatch(EMPTY[target])
  })

  it.skipIf(!isSwiftcAvailable())('builds with swiftc', () => {
    const { ok, error } = validateSwiftWithStubs(transform(page('return null'), { target: 'swift' }).code)
    expect(ok, error).toBe(true)
  })

  it.skipIf(!isKotlincAvailable())('builds with kotlinc', () => {
    const { ok, error } = validateKotlin(transform(page('return null'), { target: 'kotlin' }).code)
    expect(ok, error).toBe(true)
  })
})

describe('a statement that opens another page and has no native form stops the build', () => {
  const LEAVE = "function leave(r: any) { r.replace('/login') }"
  stops(
    {
      'a call of the router': [`${ROUTER}if (!authed()) r.replace('/login')`],
      'a call of `useNavigate()`': ["const go = useNavigate()\n  if (!authed()) go('/login')"],
      'a call of the router with options': [`${ROUTER}if (!authed()) r.push('/login', { replace: true })`],
      'the location of the browser': ["if (!authed()) window.location.assign('/login')"],
      'a value given to the location': ["if (!authed()) location.href = '/login'"],
      'a function that gets the router': [`${ROUTER}leave(r)`, LEAVE],
      'a function of another file': [`${ROUTER}leave(r)`, "import { leave } from './leave'", { '/app/leave.ts': `export ${LEAVE}` }],
      'a function that `effect` gets by name': [`${ROUTER}const check = () => { if (!authed()) r.replace('/login') }\n  effect(check)`],
      'a function that `onMount` gets by name': [`${ROUTER}const check = () => { if (!authed()) r.replace('/login') }\n  onMount(check)`],
      'a promise': [`${ROUTER}fetch('/me').then((x) => { if (!x.ok) r.replace('/login') })`],
      'an `async` function': [`${ROUTER}void (async () => { if (!authed()) r.replace('/login') })()`],
    },
    STAYS,
  )

  it.each(TARGETS)('one that lowers, or that waits for the user, does not (%s)', (target) => {
    const calm = {
      'an inline function of `effect`': `${ROUTER}effect(() => { if (!authed()) r.replace('/login') })`,
      'an inline function of `onMount`': `${ROUTER}onMount(() => { if (!authed()) r.replace('/login') })`,
      'a timer': `${ROUTER}setTimeout(() => r.replace('/login'), 0)`,
      'a key that is pressed': `${ROUTER}window.addEventListener('keydown', (e) => { if (e.key === 'h') r.push('/') })`,
      'a list that grows': "const xs: string[] = []\n  xs.push('/a')",
      'a text that is replaced': "console.log(dashed('a/b'))",
      'a text of the location': "console.log(location.pathname.replace('/', '-'), window.location.href.replace('/', ''))",
      'a text that the source does not say': 'readTitle((title: any) => console.log(title.replace(first, last)))',
      'a list that a function gets': 'fill([])',
      'a location that is read': 'console.log(location.href)',
    }
    const top = `${TOP}\nfunction dashed(t: any) { return t.replace('/', '-') }\nfunction fill(xs: string[]) { xs.push('/a') }\nconst first = '/', last = '-'\nconst readTitle = (use: (title: any) => void) => use(document.title)`
    for (const [label, statement] of Object.entries(calm)) expect(() => compileApp(withPage(statement, top), target), label).not.toThrow()
  })
})
