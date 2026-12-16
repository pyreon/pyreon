/**
 * Structural locks on the Plain Mode pre-pass walk (both backends), checked
 * from source so a new path cannot slip past them:
 *
 * - every loop that walks a STATEMENT LIST runs after the one enter-a-body
 *   step (`enterBody` / `enter_body`), which binds the body's hoisted names —
 *   a list walked any other way read a hoisted name as the outer state (the
 *   Rust `try` arm did);
 * - the statement kinds the JS walk handles come from an explicit list that
 *   is compared with oxc-parser's node list: every statement kind is either
 *   handled by an arm or listed here with what the default arm does with it.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { visitorKeys } from 'oxc-parser'

const here = dirname(fileURLToPath(import.meta.url))
const JS = readFileSync(join(here, '..', 'plain.ts'), 'utf8')
const RS = readFileSync(join(here, '..', '..', 'native', 'src', 'plain.rs'), 'utf8')

/** Each statement-list loop: is the enter-a-body step called before it, in the same function? */
function listLoops(src: string, loop: RegExp, fnStart: RegExp, enter: string): { at: number; entered: boolean }[] {
  const out: { at: number; entered: boolean }[] = []
  for (const m of src.matchAll(loop)) {
    const at = m.index!
    let start = 0
    for (const f of src.slice(0, at).matchAll(fnStart)) start = f.index!
    out.push({ at, entered: src.slice(start, at).includes(enter) })
  }

  return out
}

describe('Plain Mode walk — every statement list goes through the enter-a-body step', () => {
  it('JS: function body, block-like body, switch body, module', () => {
    const loops = listLoops(JS, /for \(const (\w+) of [^)]*\) walkStmt\(\1\)/g, /\n\s*function \w+\(|\nexport function \w+\(/g, 'enterBody(')
    expect(loops).toHaveLength(4)
    expect(loops.filter((l) => !l.entered)).toEqual([])
  })

  it('Rust: function body, block-like body, switch body, module', () => {
    const loops = listLoops(RS, /for (\w+) in [^{\n]+\{\s*\n\s*(?:self|p)\.walk_stmt\(\1\);/g, /\n\s*(?:pub )?fn \w+/g, 'enter_body(')
    expect(loops).toHaveLength(4)
    expect(loops.filter((l) => !l.entered)).toEqual([])
  })
})

/** Statement kinds the JS walk's default arm handles, and how (as on main). */
const DEFAULT_ARM: Record<string, string> = {
  ExportAllDeclaration: 'names and a module specifier only',
  WithStatement: 'walks its body only, as on main (a syntax error in a module)',
  TSModuleDeclaration: 'not walked: Plain Mode does not rewrite inside namespace / module bodies (documented)',
  TSEnumDeclaration: 'not walked: Plain Mode does not rewrite enum initializers (documented)',
  TSTypeAliasDeclaration: 'a type',
  TSInterfaceDeclaration: 'a type',
  TSImportEqualsDeclaration: 'an entity name, not a value read',
  TSNamespaceExportDeclaration: 'a name only',
  // Named like declarations, never in statement position: type-level members.
  TSCallSignatureDeclaration: 'a type member, never a statement',
  TSConstructSignatureDeclaration: 'a type member, never a statement',
  TSTypeParameterDeclaration: 'a type-parameter list, never a statement',
}

describe('Plain Mode walk — statement kinds are an explicit list', () => {
  it('every oxc-parser statement kind is handled by an arm or listed with what the default arm does', () => {
    const fn = JS.slice(JS.indexOf('  function walkStmt('), JS.indexOf('  function walkVariableDeclaration('))
    const handled = new Set([...fn.matchAll(/case '(\w+)':/g)].map((m) => m[1]!))
    const parser = Object.keys(visitorKeys).filter(
      (k) => /(Statement|Declaration)$/.test(k) || k === 'TSDeclareFunction' || k === 'TSExportAssignment',
    )
    const unclassified = parser.filter((k) => !handled.has(k) && !(k in DEFAULT_ARM))
    expect(unclassified, 'add an arm to walkStmt, or a DEFAULT_ARM entry saying what happens').toEqual([])
    // No stale entries: every listed kind still exists and is not also handled.
    expect(Object.keys(DEFAULT_ARM).filter((k) => !parser.includes(k) || handled.has(k))).toEqual([])
    expect([...handled].filter((k) => !parser.includes(k))).toEqual([])
  })
})
