/**
 * Source maps of rewritten reads, both backends: in every container, the
 * mapped position of a rewritten `count()` is the original `count` (the
 * rewrite appends `()` in place). A destructured props default is the one
 * shape whose text is re-emitted, at each read site (`(props.v ?? (count()))`)
 * or in its binding (`const __default0 = …`): those occurrences map to that place.
 */
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { originalPositionFor, TraceMap } from '@jridgewell/trace-mapping'
import ts from 'typescript'
import { transformPlain } from '../plain'
import { CONTAINERS, PLAIN_NOT_WALKED } from './_containers'
import { PRELUDE } from './_scope-oracle'

type NativePlain = (code: string, filename: string, known: string[] | null) => { code: string; mapMappings: string } | null

let nativePlain: NativePlain | null = null

try {
  const here = dirname(fileURLToPath(import.meta.url))
  nativePlain =
    (createRequire(import.meta.url)(join(here, '..', '..', 'native', 'pyreon-compiler.node')) as { transformPlain?: NativePlain })
      .transformPlain ?? null
} catch {
  // JS-only run.
}

/** Start offsets of every `count()` call in `code`. */
function calledReads(code: string): number[] {
  const sf = ts.createSourceFile('/o.tsx', code, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TSX)
  const out: number[] = []
  const visit = (n: ts.Node): void => {
    if (ts.isIdentifier(n) && n.text === 'count' && ts.isCallExpression(n.parent) && n.parent.expression === n && n.parent.arguments.length === 0) {
      out.push(n.getStart(sf))
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)

  return out
}

const lineCol = (code: string, offset: number): { line: number; column: number } => {
  const before = code.slice(0, offset).split('\n')
  return { line: before.length, column: before[before.length - 1]!.length }
}

const offsetOf = (code: string, line: number, column: number): number =>
  code.split('\n').slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0) + column

/** Each rewritten read's mapped original text (the identifier there, or what is there). */
function mappedReads(src: string, out: string, mappings: string): string[] {
  const map = new TraceMap({ version: 3, sources: ['c.tsx'], names: [], mappings })
  return calledReads(out).map((at) => {
    const p = originalPositionFor(map, lineCol(out, at))
    if (p.line === null) return '<unmapped>'
    return /^[\w$]+/.exec(src.slice(offsetOf(src, p.line, p.column)))?.[0] ?? '<not an identifier>'
  })
}

describe('Plain Mode — a rewritten read maps to the original read', () => {
  it('every container, both backends', () => {
    const bad: string[] = []
    let checked = 0
    for (const c of CONTAINERS) {
      if (c.name in PLAIN_NOT_WALKED) continue
      const src = PRELUDE + c.src.replace('@J@', 'g(count)')
      const js = transformPlain(src, 'c.tsx')!
      const outputs: [string, string, string][] = [['JS', js.code, js.map!.mappings]]
      const rs = nativePlain?.(src, 'c.tsx', null)
      if (rs) outputs.push(['Rust', rs.code, rs.mapMappings])
      for (const [backend, out, mappings] of outputs) {
        const pasted = out.includes('?? (') || out.includes('?? __default')
        for (const name of mappedReads(src, out, mappings)) {
          checked++
          if (name !== 'count' && !pasted) bad.push(`${c.name} (${backend}): a rewritten read maps to ${name}`)
        }
      }
    }
    expect(bad).toEqual([])
    // Not vacuous: about one rewritten read per walked container, per backend loaded
    // (the unit-test cells run JS only; the job that builds the binary runs both).
    const walked = CONTAINERS.filter((c) => !(c.name in PLAIN_NOT_WALKED)).length
    expect(checked).toBeGreaterThanOrEqual(Math.floor(walked * (nativePlain ? 2 : 1) * 0.9))
  })

  it('a pasted props default maps to its read site, as on main', () => {
    const src = `${PRELUDE}export function C({ v = count + 1 }) { return <i>{v}</i> }`
    const js = transformPlain(src, 'c.tsx')!
    expect(mappedReads(src, js.code, js.map!.mappings)).toEqual(['v'])
    const rs = nativePlain?.(src, 'c.tsx', null)
    if (rs) expect(rs.mapMappings).toBe(js.map!.mappings)
  })
})
