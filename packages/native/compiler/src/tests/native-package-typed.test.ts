import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { transform, transformOrRefusal, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const TARGETS = ['swift', 'kotlin'] as const
type Target = (typeof TARGETS)[number]

const COLUMNS = `import type { TableColumn } from '@pyreon/table'
export type Row = { id: number; name: string; age: number }
export const COLUMNS: TableColumn<Row>[] = [{ id: 'name', accessor: (r) => r.name.toUpperCase() }, { id: 'age' }]
export const columnsFor = (isAdmin: boolean): TableColumn<Row>[] => (isAdmin ? [{ id: 'name' }, { id: 'age' }] : [{ id: 'name' }])
export const SIZE = 5
`

const page = (imports: string, options: string, use = ''): string => `import { signal } from '@pyreon/reactivity'
import { createTableState } from '@pyreon/table'
import { For, Stack, Text, Web } from '@pyreon/primitives'
import { ${imports}, type Row } from './Columns'
export function Page(props: { isAdmin: boolean }) {
  const rows = signal<Row[]>([])
  const t = createTableState({ data: () => rows(), ${options} })
  return <Stack>${use}<For each={t.rows()} by={(r) => r.id}>{(r) => <Text>{r.name}</Text>}</For></Stack>
}`

/** Both files of the app, compiled as the build compiles them. */
function compiled(source: string, target: Target): { readonly columns: ReturnType<typeof transform>; readonly page: ReturnType<typeof transformOrRefusal> } {
  const dir = mkdtempSync(join(tmpdir(), 'pyreon-package-typed-'))
  try {
    const compiledModules = ['Columns.tsx', 'Page.tsx'].map((name) => join(dir, name))
    writeFileSync(compiledModules[0]!, COLUMNS)
    writeFileSync(compiledModules[1]!, source)

    return {
      columns: transform(COLUMNS, { target, filename: compiledModules[0]!, compiledModules }),
      page: transformOrRefusal(source, { target, filename: compiledModules[1]!, compiledModules }),
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const PAGES = {
  'a constant': page('COLUMNS, SIZE', 'columns: COLUMNS, pageSize: SIZE'),
  'a function': page('columnsFor', 'columns: columnsFor(props.isAdmin)'),
}

describe.each(TARGETS)('columns that another file declares with the type of the package (%s)', (target) => {
  it.each(Object.entries(PAGES))('%s: the table has them, and their file leaves them out', (_label, source) => {
    const { columns, page } = compiled(source, target)

    expect([...columns.warnings, ...page.warnings]).toEqual([])
    expect(columns.code).not.toMatch(/TableColumn|COLUMNS|columnsFor/)
    expect(columns.code).toContain('SIZE')
    expect(page.code).toMatch(/PyreonTableColumn\((?:id: )?"name"/)
  })

  const heads = '<For each={COLUMNS} by={(c) => c.id}>{(c) => <Text>{c.id}</Text>}</For>'

  it('a read anywhere else stops the build, one in `<Web>` does not', () => {
    const read = compiled(page('COLUMNS', 'columns: COLUMNS', heads), target)
    const web = compiled(page('COLUMNS', 'columns: COLUMNS', `<Web>${heads}</Web>`), target)

    expect(read.page.refused).toMatch(/`COLUMNS` is read here, and its type `TableColumn` is one of a package that has no native form/)
    expect(web.page.refused).toBeUndefined()
  })

  it.runIf(target === 'swift' ? isSwiftcAvailable() : isKotlincAvailable())('both files build', { timeout: 300_000 }, () => {
    for (const source of Object.values(PAGES)) {
      const { columns, page } = compiled(source, target)
      const code = `${columns.code}\n${page.code!.replace(/^import .*\n/gm, '').replace(/^private val <T> List<T>\.length.*\n/m, '')}`
      const verdict = target === 'swift' ? validateSwiftWithStubs(code) : validateKotlin(code)
      expect(verdict.ok, verdict.error ?? '').toBe(true)
    }
  })
})
