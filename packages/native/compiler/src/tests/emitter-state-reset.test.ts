// #5076 — the emitters' per-transform state lives in module-level bindings (`let _componentValueConstExprs`, …, about
// 85 per emitter), and whatever one transform left in them was read by the next transform in the same process: a
// component const `t` from one file was substituted into an unrelated helper of the next file with its own local `t`
// (`if (b ? "x" : "y") != nil { … }`). Every multi-file build, the dev server and the test runner compile many files
// in one process.
//
// The class is "emitter state not reset at entry", and this file locks it two ways:
//   1. STRUCTURE: every top-level `let` of each emitter, and every mutable top-level collection, is reset by the
//      emitter's `reset…EmitState()`, which runs first in `emitSwift` / `emitKotlin`. A new binding that is not
//      added there fails here, before it can leak.
//   2. BEHAVIOUR: unrelated sources (the whole fixture corpus plus shapes that collided before the fix) are
//      transformed in one process in both orders and each result is compared with a transform of the same source
//      by a FRESH copy of the compiler (every module re-evaluated), which has compiled nothing before it.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { vi } from 'vitest'
import { transform } from './first-party-plugins'

const SRC = join(__dirname, '..')

interface EmitterState {
  lets: string[]
  mutableCollections: string[]
  resetAssigns: Set<string>
  resetCleared: Set<string>
}

/** The top-level bindings of an emitter file, and what its reset function assigns or clears. */
/** A top-level `const` holding a mutable, strongly-keyed collection or a stateful instance: state too. */
function isMutableCollection(d: ts.VariableDeclaration, sf: ts.SourceFile): boolean {
  // Weak collections keyed on one transform's IR objects cannot be reached from another transform's IR, and a
  // `ReadonlySet` / `ReadonlyMap` annotation states that nothing writes it.
  const init = d.initializer
  const annotated = d.type?.getText(sf) ?? ''
  if (init === undefined || !ts.isNewExpression(init) || annotated.startsWith('Readonly')) return false
  const ctor = init.expression.getText(sf)
  if (ctor === 'WeakMap' || ctor === 'WeakSet') return false
  // A collection built from a literal table (`new Set(['map', 'filter'])`) is a constant lookup.
  const arg = init.arguments?.[0]

  return arg === undefined || !ts.isArrayLiteralExpression(arg)
}

/** What the reset function assigns (`_x = …`) and clears (`_x.clear()` / `_x.reset()`). */
function resetTargets(fn: ts.FunctionDeclaration, sf: ts.SourceFile): { assigns: Set<string>; cleared: Set<string> } {
  const assigns = new Set<string>()
  const cleared = new Set<string>()
  for (const s of fn.body?.statements ?? []) {
    if (!ts.isExpressionStatement(s)) continue
    const e = s.expression
    if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      assigns.add(e.left.getText(sf))
    } else if (ts.isCallExpression(e) && ts.isPropertyAccessExpression(e.expression) && ['clear', 'reset'].includes(e.expression.name.text)) {
      cleared.add(e.expression.expression.getText(sf))
    }
  }

  return { assigns, cleared }
}

function emitterState(file: string, resetFn: string): EmitterState {
  const text = readFileSync(join(SRC, file), 'utf8')
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  const lets: string[] = []
  const mutableCollections: string[] = []
  let reset = { assigns: new Set<string>(), cleared: new Set<string>() }
  for (const st of sf.statements) {
    if (ts.isVariableStatement(st)) {
      const isLet = (st.declarationList.flags & ts.NodeFlags.Let) !== 0
      for (const d of st.declarationList.declarations) {
        if (isLet) lets.push(d.name.getText(sf))
        else if (isMutableCollection(d, sf)) mutableCollections.push(d.name.getText(sf))
      }
    }
    if (ts.isFunctionDeclaration(st) && st.name?.text === resetFn) reset = resetTargets(st, sf)
  }

  return { lets, mutableCollections, resetAssigns: reset.assigns, resetCleared: reset.cleared }
}

describe('every piece of module-level emitter state is reset at entry', () => {
  for (const [file, resetFn, entry] of [
    ['emit-swift.ts', 'resetSwiftEmitState', 'emitSwift'],
    ['emit-kotlin.ts', 'resetKotlinEmitState', 'emitKotlin'],
  ] as const) {
    it(`${file}: ${resetFn}() resets every top-level let`, () => {
      const s = emitterState(file, resetFn)
      expect(s.lets.length).toBeGreaterThan(50)
      expect(s.lets.filter((n) => !s.resetAssigns.has(n))).toEqual([])
    })

    it(`${file}: ${resetFn}() clears every mutable top-level collection`, () => {
      const s = emitterState(file, resetFn)
      expect(s.mutableCollections.length).toBeGreaterThan(0)
      expect(s.mutableCollections.filter((n) => !s.resetCleared.has(n))).toEqual([])
    })

    it(`${file}: ${entry}() calls ${resetFn}() before anything else`, () => {
      const text = readFileSync(join(SRC, file), 'utf8')
      const at = text.indexOf(`export function ${entry}(`)
      const bodyStart = text.indexOf('): { code: string; warnings: string[] } {\n', at)
      const firstLine = text.slice(bodyStart).split('\n')[1]!.trim()
      expect(firstLine).toBe(`${resetFn}()`)
    })
  }
})

/** Shapes that collided across transforms before the fix: the same local name in unrelated files. */
const COLLIDING: Record<string, string> = {
  'component-const.tsx': `import { signal } from '@pyreon/reactivity'
export function A() {
  const b = signal(true)
  const t = b() ? 'x' : 'y'
  const o = { t: 1 }
  const n = 4
  return <Text>{t + String(o.t + n)}</Text>
}`,
  'helper-local.tsx': `export function f(b: boolean) {
  const t = b ? 3 : null
  const o = b ? 1 : 2
  const n = o + 1
  if (t != null) { return 'v' + String(t + n) }
  return 'none'
}`,
  'component-same-names.tsx': `export function B(props: { t: string }) {
  const n = props.t.length
  return <Text>{String(n)}</Text>
}`,
}

function corpus(): { filename: string; source: string }[] {
  const dir = join(SRC, 'fixtures')
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.tsx'))
    .sort()
    .map((filename) => ({ filename, source: readFileSync(join(dir, filename), 'utf8') }))

  return [...files, ...Object.entries(COLLIDING).map(([filename, source]) => ({ filename, source }))]
}

type Emitted = Record<'swift' | 'kotlin', { code: string; warnings: string[] }>

/**
 * The source transformed by a FRESH copy of the compiler: every module re-evaluated, so no module-level binding holds
 * anything from an earlier transform — what a new process sees, in this runtime (a child process would run another
 * runtime under the coverage job, which runs vitest under Node).
 */
async function freshCompiler(filename: string, source: string): Promise<Emitted> {
  vi.resetModules()
  const fresh = await import('./first-party-plugins')
  const out = {} as Emitted
  for (const target of ['swift', 'kotlin'] as const) {
    const r = fresh.transform(source, { target, filename })
    out[target] = { code: r.code ?? '', warnings: r.warnings }
  }

  return out
}

function inProcess(filename: string, source: string): Emitted {
  const out = {} as Emitted
  for (const target of ['swift', 'kotlin'] as const) {
    const r = transform(source, { target, filename })
    out[target] = { code: r.code ?? '', warnings: r.warnings }
  }

  return out
}

describe('a transform does not depend on what the process compiled before it', () => {
  const files = corpus()
  const fresh = new Map<string, Emitted>()

  beforeAll(async () => {
    for (const { filename, source } of files) fresh.set(filename, await freshCompiler(filename, source))
  }, 600_000)

  for (const [order, label] of [
    [(xs: typeof files) => xs, 'in corpus order'],
    [(xs: typeof files) => [...xs].reverse(), 'in reverse order'],
  ] as const) {
    it(`every source ${label} matches its transform by a fresh compiler`, () => {
      const differing: string[] = []
      for (const { filename, source } of order(files)) {
        const got = inProcess(filename, source)
        const want = fresh.get(filename)!
        for (const target of ['swift', 'kotlin'] as const) {
          if (got[target].code !== want[target].code) differing.push(`${filename} (${target}: code)`)
          if (JSON.stringify(got[target].warnings) !== JSON.stringify(want[target].warnings)) {
            differing.push(`${filename} (${target}: warnings)`)
          }
        }
      }
      expect(differing).toEqual([])
    })
  }

  it('the colliding pair: the helper after the component reads its own local', () => {
    inProcess('component-const.tsx', COLLIDING['component-const.tsx']!)
    const swift = inProcess('helper-local.tsx', COLLIDING['helper-local.tsx']!).swift.code
    expect(swift).not.toContain('"x"')
    expect(swift).toBe(fresh.get('helper-local.tsx')!.swift.code)
  })
})
