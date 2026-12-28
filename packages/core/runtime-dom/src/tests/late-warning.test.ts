/**
 * The compiler warns about a variable that the page reads too late (`variable-read-late`).
 * Here each page is shown, and the warning must be there exactly when the page is wrong: when
 * every row has the last number.
 */
import { createRequire } from 'node:module'
import { transformJSX_JS } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import { describe, expect, it, vi } from 'vitest'
import * as dom from '../index'
import { evalApp } from './_compiled-app'

type Compile = (source: string) => { code: string; warnings: { code: string }[] }

const backends: [string, Compile][] = [['JavaScript', (source) => transformJSX_JS(source, 'a.tsx', { templatizeComponentChildren: true })]]

try {
  const native = createRequire(import.meta.url)('../../../compiler/native/pyreon-compiler.node') as {
    transformJsx: (source: string, filename: string, ...options: unknown[]) => ReturnType<Compile>
  }
  backends.push(['Rust', (source) => native.transformJsx(source, 'a.tsx', false, null, null, null, false, true)])
} catch {
  // The JavaScript backend runs without the optional addon; Rust runs when built.
}

/** `M` makes the rows and counts them in `n`. */
const PAGES = [
  'const all = M; return <ul>{all}</ul>',
  'return <ul>{M}</ul>',
  'return <ul><Kid/>{M}</ul>',
  'return <ul key="a">{M}</ul>',
  'return <>{M}</>',
  'return <Pass>{M}</Pass>',
  'return <Pass><ul>{M}</ul></Pass>',
  'const el = <ul>{M}</ul>; return <Pass>{el}</Pass>',
]

/** `E` is the element that calls something with the number. */
const ROWS = [
  'E',
  '[E]',
  '<>E</>',
  '<>{E}</>',
  '<>{n > 0 && E}</>',
  '<Pass>E</Pass>',
  '<Pass>{E}</Pass>',
  '<Pass>{n > 0 ? E : null}</Pass>',
  '<Pass children={E} />',
  '<Pass children={n > 0 ? E : null} />',
  '<div>{E}</div>',
  '<div>{n > 0 ? E : null}</div>',
  '<div>{[1].map(() => E)}</div>',
  '<div><Kid/>{n > 0 ? E : null}</div>',
  '<div key={i}>{n > 0 && E}</div>',
]

const ELEMENTS = [
  '<li>{fmt(n)}</li>',
  '<li key={i}>{fmt(n)}</li>',
  '<li><Pass><b>{fmt(n)}</b></Pass></li>',
  '<li><Pass children={<b>{fmt(n)}</b>} /></li>',
  '<li>{n > 0 && <b>{fmt(n)}</b>}</li>',
]

const scope = {
  fmt: (x: unknown) => `[${x}]`,
  Kid: () => null,
  Pass: (p: { children: unknown }) => p.children,
}

describe.each(backends)('%s: a counter that is read too late', (_name, compile) => {
  it.each(PAGES)('is warned about exactly when the page shows the last number: %s', (page) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const seen = { late: 0, right: 0 }
    for (const row of ROWS) {
      for (const element of ELEMENTS) {
        const rows = `[1, 2, 3].map((i) => { n++; return ${row.replace('E', element)} })`
        const { code, warnings } = compile(`const App = () => { let n = 0; ${page.replace('M', () => rows)} }`)
        const host = document.createElement('div')
        const close = dom.mount(core.h(evalApp(code, scope) as never, {}), host)
        const isLate = host.textContent !== '[1][2][3]'
        expect(host.textContent).toBe(isLate ? '[3][3][3]' : '[1][2][3]')
        expect(warnings.some((w) => w.code === 'variable-read-late'), `${rows}\n${code}`).toBe(isLate)
        seen[isLate ? 'late' : 'right']++
        close()
      }
    }
    expect(seen.late).toBeGreaterThan(0)
    // Here the list is in braces that are a function, and every row waits for its mount.
    const isAllLate = /<Kid\/>\{M\}|<>\{M\}|<Pass>\{M\}/.test(page)
    expect(seen.right > 0).toBe(!isAllLate)
  })
})
