/**
 * `pyreon/no-window-in-ssr` — a name that the file declares itself is no browser global, however it is declared.
 */
import { describe, expect, it } from 'vitest'
import { allRules } from '../rules/index'
import { lintFile } from '../runner'

const findings = (source: string): string[] =>
  lintFile('src/own-names.ts', source, allRules, { rules: { 'pyreon/no-window-in-ssr': 'error' } }).diagnostics.map(
    (d) => `${d.loc.line}: ${/`(\w+)`/.exec(d.message)?.[1]}`,
  )

describe('no-window-in-ssr — a name of the file itself', () => {
  it.each<[string, string]>([
    ['an object pattern', 'export function f(c: { window?: string }) {\n  const { window } = c\n  return window\n}'],
    ['a renamed field', 'export function f(c: { range?: string }) {\n  const { range: window } = c\n  return window\n}'],
    ['a field with a default', "export function f(c: { window?: string }) {\n  const { window = '7d' } = c\n  return window\n}"],
    ['a renamed field with a default', "export function f(c: { range?: string }) {\n  const { range: window = '7d' } = c\n  return window\n}"],
    ['a nested pattern', 'export function f(c: { a: { window: string }[] }) {\n  const { a: [{ window }] } = c\n  return window\n}'],
    ['an array pattern', 'export function f(c: string[]) {\n  const [, window] = c\n  return window\n}'],
    ['the rest of an object', 'export function f(c: { a: 1; b: 2 }) {\n  const { a, ...window } = c\n  return [a, window]\n}'],
    ['the rest of an array', 'export function f(c: string[]) {\n  const [a, ...window] = c\n  return [a, window]\n}'],
    ['let, at the top of the file', 'let { history } = createStore()\nexport const past = () => history.length'],
    ['a pattern of a for-of loop', 'export function f(xs: { location: string }[]) {\n  for (const { location } of xs) use(location)\n}'],
    ['a name of a for-of loop', 'export function f(xs: string[]) {\n  for (const location of xs) use(location)\n}'],
    ['the name in a catch', 'export function f() {\n  try { run() } catch (location) { use(location) }\n}'],
    ['a pattern in a catch', 'export function f() {\n  try { run() } catch ({ location }) { use(location) }\n}'],
    ['a function, also above its declaration', 'export const a = () => matchMedia(1)\nfunction matchMedia(x: number) { return x }'],
    ['a function inside a function', 'export function f() {\n  return matchMedia(1)\n  function matchMedia(x: number) { return x }\n}'],
    ['the own name of a function expression', 'export const f = function history(n: number): unknown { return n ? history(n - 1) : 0 }'],
    ['a constant, also in a function above it', 'export const past = () => history.length\nconst history = createHistory()'],
    ['a class expression', 'export const D = class document {\n  copy() { return new document() }\n}'],
    ['a class', 'class document {}\nexport const d = new document()'],
    ['an enum', 'enum location { A }\nexport const l = location.A'],
  ])('%s', (_what, source) => {
    expect(findings(source)).toEqual([])
  })

  it.each<[string, string, string[]]>([
    ['a default that reads a global', 'export function f(c: { w?: number }) {\n  const { w = window.innerWidth } = c\n  return w\n}', ['2: window']],
    ['a pattern that takes a global apart', 'export function f() {\n  const { location } = window\n  return location\n}', ['2: window']],
    ['a field that only has the name', 'export function f(c: { window: string }) {\n  const { window: range } = c\n  return range + window.name\n}', ['3: window']],
    ['a computed key', 'export function f(c: Record<string, string>) {\n  const { [document.title]: a } = c\n  return a\n}', ['2: document']],
    ['another function', 'export function f(c: { window: string }) {\n  const { window } = c\n  return window\n}\nexport function g() {\n  return window.name\n}', ['6: window']],
    ['a name of another function', 'export function f() {\n  function matchMedia() {}\n  return matchMedia()\n}\nexport function g() {\n  return matchMedia(1)\n}', ['6: matchMedia']],
    ['a function that returns a function', 'export const f = () => () => window.name', ['1: window']],
    ['a function that returns a class', 'export const f = () => class { name = window.name }', ['1: window']],
    ['no own name', 'export function f() {\n  return window.innerWidth\n}', ['2: window']],
  ])('still reports %s', (_what, source, expected) => {
    expect(findings(source)).toEqual(expected)
  })
})
