/**
 * A string-union type declared in ANOTHER file (cross-file type resolution, module-index.ts) used at an enum-typed
 * position (the String → enum funnel, `emitSwiftAgainst` / `emitKotlinAgainst`, #4989).
 *
 * The union is declared once, by the file that owns it, as an enum; every other file reads it through the import. Its
 * enum-typed positions in the importing files (a helper parameter, an imported component's prop, a struct field, a
 * signal seed and `.set`, a return) must spell a case for a literal and look a String up by its raw value, exactly as
 * they do for a union declared in the same file, and the whole project must compile as one module on both targets.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { createModuleIndex } from '../module-index'
import { transform, validateKotlinFiles, validateSwiftFilesWithStubs } from './first-party-plugins'

const root = mkdtempSync(join(tmpdir(), 'pyreon-cross-file-enum-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

type Target = 'swift' | 'kotlin'

let seq = 0

const FILES: Record<string, string> = {
  'Types.tsx': `export type Mode = 'grid' | 'list-view'

export const DEFAULT_MODE: Mode = 'list-view'
`,
  'Badge.tsx': `import { Text } from '@pyreon/primitives'
import type { Mode } from './Types'

export function Badge(props: { mode: Mode }) {
  return <Text>{props.mode === 'grid' ? 'G' : 'L'}</Text>
}
`,
  'Screen.tsx': `import { signal } from '@pyreon/reactivity'
import { Button, Stack, Text } from '@pyreon/primitives'
import { DEFAULT_MODE, type Mode } from './Types'
import { Badge } from './Badge'

interface Prefs {
  mode: Mode
}

function label(m: Mode): string {
  return m === 'grid' ? 'G' : 'L'
}

function pick(flag: boolean): Mode {
  return flag ? 'grid' : 'list-view'
}

export function Screen() {
  const raw = signal('grid')
  const mode = signal<Mode>('list-view')
  const prefs: Prefs = { mode: 'grid' }

  return (
    <Stack>
      <Text>{label('list-view')}</Text>
      <Text>{label(raw() as Mode)}</Text>
      <Text>{label(DEFAULT_MODE)}</Text>
      <Text>{label(prefs.mode)}</Text>
      <Text>{label(pick(true))}</Text>
      <Badge mode="grid" />
      <Badge mode={raw() as Mode} />
      <Button onPress={() => mode.set('grid')}>set</Button>
      <Text>{label(mode())}</Text>
    </Stack>
  )
}
`,
}

function build(files: Record<string, string>): { code: Record<string, Record<Target, string>>; warnings: Record<string, Record<Target, string[]>> } {
  const dir = join(root, `app${seq++}`)
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), text)
  }
  const compiled = Object.keys(files).map((n) => join(dir, n))
  const code: Record<string, Record<Target, string>> = {}
  const warnings: Record<string, Record<Target, string[]>> = {}
  for (const target of ['swift', 'kotlin'] as const) {
    const moduleIndex = createModuleIndex({ compiledModules: compiled })
    for (const name of Object.keys(files)) {
      const r = transform(files[name]!, { target, filename: join(dir, name), moduleIndex, compiledModules: compiled })
      code[name] ??= { swift: '', kotlin: '' }
      warnings[name] ??= { swift: [], kotlin: [] }
      code[name]![target] = r.code
      warnings[name]![target] = r.warnings
    }
  }

  return { code, warnings }
}

describe('a union imported from another file, at enum-typed positions', () => {
  const built = build(FILES)
  const all = (target: Target): string => Object.values(built.code).map((c) => c[target]).join('\n')

  it('is declared once, by the file that owns it', () => {
    expect(all('swift').match(/\benum Mode\b/g)?.length).toBe(1)
    expect(built.code['Types.tsx']!.swift).toMatch(/\benum Mode\b/)
    expect(all('kotlin').match(/\benum class Mode\b/g)?.length).toBe(1)
    expect(built.code['Types.tsx']!.kotlin).toMatch(/\benum class Mode\b/)
  })

  it('a literal is the case and a runtime String is looked up by its raw value, on both targets', () => {
    const swift = built.code['Screen.tsx']!.swift
    expect(swift).toContain('label(.listView)')
    expect(swift).toContain('Mode(rawValue:')
    expect(swift).toContain('Badge(mode: .grid)')
    expect(swift).toContain('Badge(mode: (Mode(rawValue: raw) ?? Mode.grid))')
    const kotlin = built.code['Screen.tsx']!.kotlin
    expect(kotlin).toContain('label(Mode.listView)')
    expect(kotlin).toContain('Mode.entries.firstOrNull')
    expect(kotlin).toContain('Badge(mode = Mode.grid)')
    expect(kotlin).toContain('val prefs = Prefs(mode = Mode.grid)')
    expect(swift).toContain('let prefs = Prefs(mode: .grid)')
  })

  it('names nothing', () => {
    for (const [name, w] of Object.entries(built.warnings)) {
      expect(w.swift, `${name} swift`).toEqual([])
      expect(w.kotlin, `${name} kotlin`).toEqual([])
    }
  })

  it('compiles as one module with swiftc and kotlinc', () => {
    const swift = validateSwiftFilesWithStubs(Object.values(built.code).map((c) => c.swift))
    expect(swift.ok, swift.error).toBe(true)
    const kotlin = validateKotlinFiles(Object.values(built.code).map((c) => c.kotlin))
    expect(kotlin.ok, kotlin.error).toBe(true)
  }, 240_000)
})

// A map-valued and a nullable object field whose types another file declares (#4938's map reads, typed `V | undefined`).
const MAP_FILES: Record<string, string> = {
  'Models.tsx': `export interface Owner {
  name: string
}

export interface Item {
  title: string
  scores: Record<string, number>
  owner: Owner | null
}
`,
  'List.tsx': `import { Stack, Text } from '@pyreon/primitives'
import type { Item } from './Models'

const item: Item = { title: 'a', scores: { x: 1 }, owner: { name: 'Ann' } }

function score(it: Item, key: string): number {
  return it.scores[key] ?? 0
}

export function List() {
  return (
    <Stack>
      <Text>{item.title + ': ' + String(score(item, 'x'))}</Text>
      <Text>{item.owner?.name ?? 'nobody'}</Text>
    </Stack>
  )
}
`,
}

describe('map-valued and nullable fields of a type imported from another file', () => {
  const built = build(MAP_FILES)

  it('the type is declared once, by its owner, and the importer reads the map as optional', () => {
    const swift = Object.values(built.code).map((c) => c.swift).join('\n')
    const kotlin = Object.values(built.code).map((c) => c.kotlin).join('\n')
    expect(swift.match(/\bstruct Item\b/g)?.length).toBe(1)
    expect(kotlin.match(/\bclass Item\b/g)?.length).toBe(1)
    expect(built.code['List.tsx']!.swift).toContain('?? 0')
    for (const [name, w] of Object.entries(built.warnings)) expect([...w.swift, ...w.kotlin], name).toEqual([])
  })

  it('compiles as one module with swiftc and kotlinc', () => {
    const swift = validateSwiftFilesWithStubs(Object.values(built.code).map((c) => c.swift))
    expect(swift.ok, swift.error).toBe(true)
    const kotlin = validateKotlinFiles(Object.values(built.code).map((c) => c.kotlin))
    expect(kotlin.ok, kotlin.error).toBe(true)
  }, 240_000)
})
