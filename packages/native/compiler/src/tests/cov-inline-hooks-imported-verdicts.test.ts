// Coverage: inline-hooks.ts — `remainingImportedHookCalls`, the warning for a hook imported from another app file that
// inlining left in place (called in a closure or at module scope, where only a whole `const x = useX()` statement in a
// component body inlines). It is named exactly when no compiled file's output declares the function; each case below
// is one reason the module index gives (or the declaration that makes it build), read through an in-memory project so
// every path is reached without touching the disk.
//
// The direct `inlineCustomHooks` call has no parser for the home module (`resolution` is absent), so "declares it as a
// function" is read off the home's AST (`exportsFunctionAst`): a non-async, non-generator function declaration or a
// const arrow / function expression, exported or not.
import { describe, expect, it } from 'vitest'
import { inlineCustomHooks } from '../inline-hooks'

/** The warnings of compiling `caller` (at /app/src/App.tsx) in a project of `files`, compiled set = every `.tsx`. */
function warningsFor(files: Record<string, string>, caller: string, opts: { onDisk?: boolean; compiled?: string[] } = {}): string[] {
  const all: Record<string, string> = { ...files }
  if (opts.onDisk !== false) all['/app/src/App.tsx'] = caller
  const readModule = (p: string): string | undefined => all[p]
  const compiledModules = opts.compiled ?? Object.keys(all).filter((p) => p.endsWith('.tsx'))

  return inlineCustomHooks(caller, '/app/src/App.tsx', { readModule, compiledModules })?.warnings ?? []
}

/** A caller that calls `useToken` inside a handler closure (never inlined). */
const CALLER = (from: string, imported = 'useToken', local = 'useToken') => `
import { ${imported === local ? imported : `${imported} as ${local}`} } from '${from}'
import { Button } from '@pyreon/primitives'
export function App() {
  return <Button onPress={() => ${local}()}>go</Button>
}`

describe('a hook called where it is not inlined: named unless a compiled file declares the function', () => {
  it('declared: an exported function declaration in a compiled sibling', () => {
    expect(warningsFor({ '/app/src/auth.tsx': 'export function useToken() { return "t" }' }, CALLER('./auth'))).toEqual([])
  })

  it('declared: a non-exported const arrow re-exported by name (`export { useToken }`)', () => {
    expect(warningsFor({ '/app/src/auth.tsx': 'const useToken = () => "t"\nexport { useToken }' }, CALLER('./auth'))).toEqual([])
  })

  it('declared: a const function expression', () => {
    expect(warningsFor({ '/app/src/auth.tsx': 'export const useToken = function () { return "t" }' }, CALLER('./auth'))).toEqual([])
  })

  it('imported under another name: module-index.ts names that, so nothing is added here', () => {
    expect(warningsFor({ '/app/src/auth.tsx': 'export function useToken() { return "t" }' }, CALLER('./auth', 'useToken', 'useTok'))).toEqual([])
  })

  it.each([
    ['an async function', 'export async function useToken() { return "t" }'],
    ['a generator', 'export function* useToken() { yield "t" }'],
    ['a const that is not a function', 'export const useToken = 3'],
    ['a const arrow under another name beside it', 'export const useOther = () => 1\nexport const useToken = useOther'],
  ])('not declared as a function: %s', (_what, home) => {
    const w = warningsFor({ '/app/src/auth.tsx': home }, CALLER('./auth'))
    expect(w).toHaveLength(1)
    expect(w[0]).toContain("useToken() is imported from './auth' and called where native code cannot lower it")
    expect(w[0]).toContain("('/app/src/auth.tsx' does not declare it as a function)")
  })

  it('a home that does not parse declares nothing', () => {
    const w = warningsFor({ '/app/src/auth.tsx': 'export function useToken( {' }, CALLER('./auth'))
    expect(w.join('\n')).toContain("'./auth' does not parse")
  })

  it('a home the build does not compile (a .ts module)', () => {
    const w = warningsFor({ '/app/src/auth.ts': 'export function useToken() { return "t" }' }, CALLER('./auth'))
    expect(w).toHaveLength(1)
    expect(w[0]).toContain("its home '/app/src/auth.ts' is not compiled by this build")
  })

  it('a relative import that names no file', () => {
    const w = warningsFor({}, CALLER('./missing'))
    expect(w.join('\n')).toContain("('./missing' was not found)")
  })

  it('a module that exports nothing by that name', () => {
    const w = warningsFor({ '/app/src/auth.tsx': 'export function useOther() { return 1 }' }, CALLER('./auth'))
    expect(w.join('\n')).toContain("('./auth' exports nothing named `useToken`)")
  })

  it('an app alias (`@/…`) no tsconfig resolves: named as an unresolved alias, with how to declare it', () => {
    const w = warningsFor({}, CALLER('@/hooks/auth'))
    expect(w).toHaveLength(1)
    expect(w[0]).toMatch(/^useToken\(\) is imported from '@\/hooks\/auth', a path alias PMTC could not resolve to a file/)
    expect(w[0]).toContain('Declare the alias in tsconfig.json `paths`, or import it relatively.')
  })

  it('a caller that is not on disk cannot read its imports', () => {
    const w = warningsFor({ '/app/src/auth.tsx': 'export function useToken() { return "t" }' }, CALLER('./auth'), { onDisk: false })
    expect(w.join('\n')).toContain('(this file is not on disk, so its imports cannot be read)')
  })

  it('a namespace import or a non-hook import is not this warning`s business', () => {
    const src = `
import * as Auth from './auth'
import { helper } from './auth'
import { Button } from '@pyreon/primitives'
export function App() {
  return <Button onPress={() => { Auth.useToken(); helper() }}>go</Button>
}`
    expect(warningsFor({ '/app/src/auth.tsx': 'export const helper = () => 1' }, src)).toEqual([])
  })
})
