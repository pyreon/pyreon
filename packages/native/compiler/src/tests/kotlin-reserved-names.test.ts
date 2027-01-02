// The capitalised names that an app cannot have in Kotlin for its own things (`type-names.ts`): the committed list is what
// the runtimes and the stubs say, and holds what the compiled code spells.
import { globSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { renderKotlinReservedNames, scanKotlinNames } from '../../scripts/gen-kotlin-reserved-names'
import { KOTLIN_NAMES } from '../canonical-primitives'
import { KOTLIN_RESERVED_NAMES } from '../kotlin-reserved-names'
import { codeOnly } from '../verbatim-call-warning'
import { transform } from './first-party-plugins'

const REPO = resolve(import.meta.dirname, '../../../../..')
/** An app can choose a native number type by its name (`type Int = number`), and the runtimes' own names have a rule. */
const isKnown = (name: string): boolean => KOTLIN_RESERVED_NAMES.has(name) || /^(?:Pyreon|Double|Float|Int|Long|String$)/.test(name)

describe('the capitalised names of Kotlin code', () => {
  it('are current: regenerate with `bun packages/native/compiler/scripts/gen-kotlin-reserved-names.ts`', () => {
    expect(readFileSync(join(import.meta.dirname, '../kotlin-reserved-names.ts'), 'utf8')).toBe(renderKotlinReservedNames(scanKotlinNames()))
  })

  it.each(['Text', 'Color', 'Button', 'State', 'Dp', 'Error', 'List', 'Unit', 'A11yInput', 'GaugeOptions'])('hold %s', (name) => {
    expect(KOTLIN_RESERVED_NAMES.has(name)).toBe(true)
  })

  it('hold each one that a build imports by its name, and each element of Compose', () => {
    const build = readFileSync(join(REPO, 'packages/native/cli/src/build.ts'), 'utf8')
    const imported = [...build.matchAll(/import [\w.]+\.([A-Z]\w*)'/g)].map((m) => m[1]!)
    expect(imported.length).toBeGreaterThan(20)
    expect([...imported, ...Object.values(KOTLIN_NAMES)].filter((name) => !isKnown(name))).toEqual([])
  })

  it('hold each one that the code of an app spells and does not declare', () => {
    const missing = new Map<string, string>()
    for (const file of globSync('packages/native/compiler/src/fixtures/*.tsx', { cwd: REPO })) {
      const source = readFileSync(join(REPO, file), 'utf8')
      const code = codeOnly(transform(source, { target: 'kotlin' }).code)
      const own = new Set([...code.matchAll(/\b(?:class|object|fun|val|var|typealias)\s+(?:<[^>]*>\s*)?`?([A-Z]\w*)|[<,]\s*([A-Z]\w*)\s*[,>:]/g)].map((m) => m[1] ?? m[2]!))
      for (const [, names] of source.matchAll(/import (?:type )?\{([^}]*)\} from '\.\//g)) for (const [name] of names!.matchAll(/[A-Z]\w+/g)) own.add(name)
      for (const [name] of code.matchAll(/(?<![\w.$`@])[A-Z]\w+/g)) if (!own.has(name) && !isKnown(name)) missing.set(name, file)
    }
    expect([...missing]).toEqual([])
  })
})
