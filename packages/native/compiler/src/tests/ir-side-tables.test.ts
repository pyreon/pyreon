// Facts the parse settles about IR nodes are kept in weak side tables keyed by the node (so the IR, and the module tag
// hashed from it, is unchanged). A plugin with an IR pass runs on a `structuredClone` of the module, and every real
// build loads one (the charts plugin's `prepareIR`), so a table the clone does not carry loses its facts before the
// emitters read them: a typed nil local emitted `var u = nil` again, with every test that went through the
// first-party plugins failing. `irSideTable` registers a table; `carryIrSideTables` maps it onto the clone.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { carryIrSideTables, irSideTable } from '../source-location'

const SRC = join(__dirname, '..')

describe('IR side tables survive a plugin pass clone', () => {
  it('carries a set entry, a map entry, and maps a value that holds nodes to their copies', () => {
    const marked = irSideTable(new WeakSet<object>())
    const writes = irSideTable(new WeakMap<object, unknown>())
    const value = { kind: 'literal', value: 'x' }
    const stmt = { kind: 'let', name: 'u', expr: { kind: 'literal', value: null } }
    const assign = { kind: 'assign', value }
    const module = { body: [stmt, assign], other: new Map([['k', stmt]]) }
    marked.add(stmt)
    writes.set(stmt, [value])
    const copy = structuredClone(module)
    carryIrSideTables(module, copy)
    const [copiedStmt, copiedAssign] = copy.body as [typeof stmt, typeof assign]
    expect(marked.has(copiedStmt)).toBe(true)
    expect(marked.has(copy.other.get('k')!)).toBe(true)
    expect(writes.get(copiedStmt)).toEqual([copiedAssign.value])
    expect((writes.get(copiedStmt) as object[])[0]).toBe(copiedAssign.value)
    expect(marked.has(copiedAssign)).toBe(false)
  })

  it('every exported weak table of the compiler is registered', () => {
    const unregistered = readdirSync(SRC)
      .filter((f) => f.endsWith('.ts'))
      .flatMap((f) =>
        [...readFileSync(join(SRC, f), 'utf8').matchAll(/^export const (\w+)\s*(?::[^=]+)?=\s*new Weak(?:Map|Set)\b/gm)].map(
          (m) => `${f}: ${m[1]}`,
        ),
      )
    expect(unregistered).toEqual([])
  })
})
