/**
 * Whole-class guard: NO `nativeCompat(X)` that runs when its file loads and that
 * a bundler has to keep: no bare statement, and no call without
 * `/* @__PURE__ *\/`.
 *
 * A bare statement is an unremovable side effect once a built lib
 * concatenates modules into a shared chunk (`sideEffects: false` only drops
 * whole files) — it RETAINS the component body in every consumer bundle that
 * never imports it. Measured on the krausest bench bundle: ~1.2KB gz of dead
 * transition machinery from three such statements in runtime-dom alone.
 * `const X = nativeCompat(…)` is kept in the same way: a bundler cannot know
 * that the call has no effect (`For`, `Index`, `Show` and `Switch` of the Solid
 * layer were in every Solid app, ~1.4KB gz). So is a call around a marked one,
 * `createImage(/* @__PURE__ *\/ nativeCompat(…))`.
 *
 * The allowed form is the PURE assignment (marker semantics identical —
 * `nativeCompat` returns the SAME fn):
 *
 *   const _X = /* @__PURE__ *\/ nativeCompat(X)
 *   export { _X as X }
 *
 * (or `export default /* @__PURE__ *\/ nativeCompat(X)` / marking at an
 * existing export-site expression). A call inside a function is fine (e.g. the
 * compat layers marking per-instance Providers inside `createContext`): nothing
 * runs at load there.
 *
 * Bisect-verified: taking the comment from one of the four in
 * `solid-compat/src/control-flow.ts` fails this spec naming the file and the
 * line; put back → passes.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const REPO_ROOT = resolve(import.meta.dirname, '../../../../..')

/** Whether the comment stands directly before the call. */
function isMarkedPure(call: ts.Node, file: ts.SourceFile): boolean {
  return /\/\*\s*[@#]__PURE__\s*\*\/\s*$/.test(file.text.slice(call.getFullStart(), call.getStart(file)))
}

/** The `nativeCompat` calls that run when the file loads: how many there are, and the lines of those that a bundler has to keep. */
function callsAtLoad(name: string, text: string): { count: number; kept: string[] } {
  const file = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true)
  const lines = text.split('\n')
  const kept: string[] = []
  const calledOnTheSpot = new Set<ts.Node>()
  let count = 0

  const visit = (node: ts.Node, around: ts.Node[]): void => {
    // The body of a function runs later, and so does the first value of a field that is not static.
    if (ts.isFunctionLike(node) && !calledOnTheSpot.has(node)) return
    if (ts.isPropertyDeclaration(node) && !ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.StaticKeyword)) return

    let calls = around
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      calls = [node, ...around]
      let callee: ts.Expression = node.expression
      while (ts.isParenthesizedExpression(callee)) callee = callee.expression
      if (ts.isFunctionLike(callee)) calledOnTheSpot.add(callee)

      if (ts.isIdentifier(callee) && callee.text === 'nativeCompat') {
        count++
        if (ts.isExpressionStatement(node.parent) || !calls.every((call) => isMarkedPure(call, file))) {
          const { line } = file.getLineAndCharacterOfPosition(node.getStart(file))
          kept.push(`${name}:${line + 1}: ${lines[line]!.trim()}`)
        }
      }
    }
    ts.forEachChild(node, (child) => visit(child, calls))
  }
  visit(file, [])

  return { count, kept }
}

/** The framework's own source, without tests. */
function sourceFiles(): string[] {
  return execFileSync('git', ['ls-files', '-z', '--', 'packages/*.ts', 'packages/*.tsx'], { cwd: REPO_ROOT, encoding: 'utf8' })
    .split('\0')
    .filter((name) => name && !/\/(tests|__tests__)\/|\.(test|spec|d)\.tsx?$/.test(name) && existsSync(join(REPO_ROOT, name)))
}

describe('nativeCompat calls that run when a file loads', () => {
  it('framework source has none that a bundler has to keep', () => {
    let count = 0
    const kept: string[] = []
    for (const name of sourceFiles()) {
      const text = readFileSync(join(REPO_ROOT, name), 'utf8')
      if (!text.includes('nativeCompat')) continue
      const found = callsAtLoad(name, text)
      count += found.count
      kept.push(...found.kept)
    }

    // The search still finds the marked ones, so an empty list below is no accident.
    expect(count).toBeGreaterThan(50)
    expect(
      kept,
      `a bundler keeps these components in every app that uses anything else of the same built file. Write const X = /* @__PURE__ */ nativeCompat(…), with the comment before a call around it too (see this spec's header):\n${kept.join('\n')}`,
    ).toEqual([])
  })

  it.each([
    ['a bare statement', 'nativeCompat(X)'],
    ['a bare statement with the comment, which loses the mark', '/* @__PURE__ */ nativeCompat(X)'],
    ['an assignment', 'export const Y = nativeCompat(X)'],
    ['a call on the line after the =', 'const Y =\n  nativeCompat(X)'],
    ['a call with a type argument', 'const Y = nativeCompat<Props>(X)'],
    ['a call inside an object over several lines', 'const all = {\n  Y: nativeCompat(X),\n}'],
    ['the second call on a line', 'const Y = /* @__PURE__ */ nativeCompat(X), Z = nativeCompat(X)'],
    ['a call around a marked one', 'const Y = create(/* @__PURE__ */ nativeCompat(X))'],
    ['a marked call around one without', 'const Y = /* @__PURE__ */ create(nativeCompat(X))'],
    ['a default export', 'export default nativeCompat(X)'],
    ['a static field', 'class A { static Y = nativeCompat(X) }'],
    ['a function that is called on the spot', 'const Y = (() => nativeCompat(X))()'],
    ['another comment in between', 'const Y = /* @__PURE__ */ /* note */ nativeCompat(X)'],
  ])('refuses %s', (_what, text) => {
    const { count, kept } = callsAtLoad('a.tsx', text)
    expect(kept).toHaveLength(1)
    expect(count).toBe(text.split('nativeCompat').length - 1)
  })

  it.each([
    ['an assignment with the comment', 'export const Y = /* @__PURE__ */ nativeCompat(X)', 1],
    ['the comment on the line after the =', 'const Y =\n  /* @__PURE__ */ nativeCompat<Props>(X)', 1],
    ['a marked call around a marked one', 'const Y = /* @__PURE__ */ create(/* @__PURE__ */ nativeCompat(X))', 1],
    ['a default export with the comment', 'export default /* @__PURE__ */ nativeCompat(X)', 1],
    ['a helper that is an arrow function', 'const mark = (C) => nativeCompat(C)', 0],
    ['a helper that is a function', 'export function mark(C) { return nativeCompat(C) }', 0],
    ['a helper in parentheses', 'const mark = ((C) => nativeCompat(C))', 0],
    ['a field of an instance', 'class A { Y = nativeCompat(X) }', 0],
    ['an example in a text or a comment', 'const example = `nativeCompat(X)` // nativeCompat(X)', 0],
  ])('allows %s', (_what, text, count) => {
    expect(callsAtLoad('a.tsx', text)).toEqual({ count, kept: [] })
  })
})
