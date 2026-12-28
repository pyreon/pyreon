/**
 * `async-one-component`: the content of `<Async>` reads an accessor,
 * `<QuerySuspense>` is `<Async>`, and the `useSuspense…` hooks have their plain
 * names. Sites it cannot be sure about stay as they are and are listed.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { CODEMODS, selectCodemods } from '../codemods'
import { asyncOneComponent } from '../codemods/async-one-component'
import { upgrade } from '../upgrade'

const CORE = `import { Async, For } from '@pyreon/core'\n`
const QUERY = `import { QuerySuspense } from '@pyreon/query'\n`
const ASYNC = `import { Async } from '@pyreon/core'\n`

function run(src: string, path = 'a.tsx'): string | null {
  const out = asyncOneComponent.transform(src, path)
  // Migrated source is left alone, whatever the case.
  if (out !== null) expect(asyncOneComponent.transform(out, path)).toBeNull()

  return out
}

const byHand = (src: string, path = 'a.tsx') => asyncOneComponent.byHand!(src, path).map(({ line, message }) => `${path}:${line}: ${message}`)

describe('async-one-component — the content of <Async>', () => {
  it('reads the accessor, also in shorthand properties and nested functions', () => {
    const src = `${CORE}const a = <Async of={q}>{(rows) => <List n={rows.length} meta={{ rows }} pick={() => rows[0]} />}</Async>\n`
    expect(run(src)).toBe(
      `${CORE}const a = <Async of={q}>{(rows) => <List n={rows().length} meta={{ rows: rows() }} pick={() => rows()[0]} />}</Async>\n`,
    )
    expect(byHand(src)).toEqual([])
  })

  it('leaves `<For each={rows}>`: it takes the accessor', () => {
    const src = `${CORE}const a = <Async of={q}>{(rows) => <><p>{rows.length}</p><For each={rows} by={id}>{(rows) => <li>{rows.id}</li>}</For></>}</Async>\n`
    expect(run(src)).toBe(src.replace('{rows.length}', '{rows().length}'))
  })

  it('a destructured parameter becomes one accessor with a free name', () => {
    expect(run(`${CORE}const a = <Async of={q}>{({ items, total: n }) => <p>{items.length}/{n}</p>}</Async>\n`)).toBe(
      `${CORE}const a = <Async of={q}>{(data) => <p>{data().items.length}/{data().total}</p>}</Async>\n`,
    )
    expect(run(`${CORE}const a = <Async of={q}>{({ data, load }) => <p onClick={() => load()}>{data}</p>}</Async>\n`)).toBe(
      `${CORE}const a = <Async of={q}>{(loaded) => <p onClick={() => loaded().load()}>{loaded().data}</p>}</Async>\n`,
    )
  })

  it('a type annotation follows', () => {
    expect(run(`${CORE}const a = <Async of={q}>{(user: User) => <p>{user.name}</p>}</Async>\n`)).toBe(
      `${CORE}const a = <Async of={q}>{(user: () => User) => <p>{user().name}</p>}</Async>\n`,
    )
  })

  it.each([
    ['a content function from elsewhere', '{renderRows}', 'not written in place'],
    ['a parameter that is written to', '{(n) => { n += 1; return n }}', 'needs its value'],
    ['a parameter used as a type', '{(n) => { const m: typeof n = 1; return m }}', 'needs its value'],
    ['a default in the pattern', '{({ items = [] }) => items.length}', 'cannot be destructured'],
    ['a default value', '{(rows = []) => rows.length}', 'accessor now'],
    ['content that calls its value', '{(rows) => <p>{rows().length} of {rows.length}</p>}', 'calls `rows()` already'],
  ])('lists %s and leaves it', (_name, content, message) => {
    const src = `${CORE}\nconst a = <Async of={q}>${content}</Async>\n`
    expect(run(src)).toBeNull()
    expect(byHand(src)).toEqual([expect.stringContaining(message)])
    expect(byHand(src)[0]).toMatch(/^a\.tsx:3: /)
  })

  it('lists h(Async, …) and the type argument of the tag', () => {
    expect(byHand(`${CORE}const a = h(Async, { of: q, children: render })\n`)).toHaveLength(1)
    expect(byHand(`${CORE}const a = <Async<User> of={q}>{() => 'x'}</Async>\n`)).toEqual([expect.stringContaining('type argument')])
  })

  it('leaves an Async of another module, and content that needs no data', () => {
    const other = `import { Async } from './async'\nconst a = <Async of={q}>{(rows) => rows.length}</Async>\n// '@pyreon/core'\n`
    expect(run(other)).toBeNull()
    expect(byHand(other)).toEqual([])
    expect(run(`${CORE}const a = <Async of={q}>{() => <p>loaded</p>}</Async>\n`)).toBeNull()
  })
})

describe('async-one-component — <QuerySuspense>', () => {
  it('renames the tag and its props, and reads the data through the accessor', () => {
    const src = `${QUERY}const user = load()
const a = (
  <QuerySuspense query={user} fallback={<Spinner />} error={show}>
    {() => <Card name={user.data().name} busy={user.isFetching()} />}
  </QuerySuspense>
)\n`
    expect(run(src)).toBe(`${ASYNC}const user = load()
const a = (
  <Async of={user} pending={<Spinner />} error={show}>
    {(data) => <Card name={data().name} busy={user.isFetching()} />}
  </Async>
)\n`)
    expect(byHand(src)).toEqual([])
  })

  it('several queries: one accessor per source, named after it', () => {
    expect(
      run(`${QUERY}const [user, posts] = load()\nconst a = <QuerySuspense query={[user, posts]} error={e}>{() => <For each={posts.data} by={id}>{() => user.data().name}</For>}</QuerySuspense>\n`),
    ).toBe(
      `${ASYNC}const [user, posts] = load()\nconst a = <Async of={[user, posts]} error={e}>{(userData, postsData) => <For each={postsData} by={id}>{() => userData().name}</For>}</Async>\n`,
    )
  })

  it('elements as content become a function', () => {
    expect(run(`${QUERY}const a = <QuerySuspense query={q} error={e}><List /></QuerySuspense>\n`)).toBe(
      `${ASYNC}const a = <Async of={q} error={e}>{() => (<List />)}</Async>\n`,
    )
    expect(run(`${QUERY}const q = load()\nconst a = <QuerySuspense query={q} error={e}><h1>{q.data()}</h1><List /></QuerySuspense>\n`)).toBe(
      `${ASYNC}const q = load()\nconst a = <Async of={q} error={e}>{(data) => (<><h1>{data()}</h1><List /></>)}</Async>\n`,
    )
  })

  it('joins an import of @pyreon/core, and keeps an import that has other names', () => {
    expect(
      run(
        `import { Show } from "@pyreon/core";\nimport { QuerySuspense, useQuery } from "@pyreon/query";\nconst a = <QuerySuspense query={q} error={e}>{() => 'x'}</QuerySuspense>;\n`,
      ),
    ).toBe(
      `import { Show, Async } from "@pyreon/core";\nimport { useQuery } from "@pyreon/query";\nconst a = <Async of={q} error={e}>{() => 'x'}</Async>;\n`,
    )
  })

  it('uses another local name when `Async` is taken', () => {
    expect(run(`${QUERY}const Async = 1\nconst a = <QuerySuspense query={q} error={e}>{() => Async}</QuerySuspense>\n`)).toBe(
      `import { Async as PyreonAsync } from '@pyreon/core'\nconst Async = 1\nconst a = <PyreonAsync of={q} error={e}>{() => Async}</PyreonAsync>\n`,
    )
  })

  it('without `error` it is migrated, and the difference is listed', () => {
    const src = `${QUERY}const a = <QuerySuspense query={q}>{() => 'x'}</QuerySuspense>\n`
    expect(run(src)).toBe(`${ASYNC}const a = <Async of={q}>{() => 'x'}</Async>\n`)
    expect(byHand(src)).toEqual([expect.stringMatching(/^a\.tsx:2: .*Pass `error`/)])
  })

  it.each([
    ['a spread', '<QuerySuspense {...gate}>{() => 1}</QuerySuspense>'],
    ['content from elsewhere', '<QuerySuspense query={q}>{render}</QuerySuspense>'],
    ['h()', 'h(QuerySuspense, { query: q }, render)'],
  ])('lists %s and keeps its import', (_name, use) => {
    const src = `${QUERY}const a = ${use}\n`
    expect(run(src)).toBeNull()
    expect(byHand(src)).toHaveLength(1)
  })
})

describe('async-one-component — the hooks', () => {
  it('renames hooks and types, and drops a name that is imported already', () => {
    expect(
      run(
        `import { useQuery, useSuspenseInfiniteQuery, useSuspenseQuery, type UseSuspenseQueryResult } from '@pyreon/query'\nconst a = [useQuery(o), useSuspenseQuery(o), useSuspenseInfiniteQuery(o)]\ntype R = UseSuspenseQueryResult<User>\n`,
        'a.ts',
      ),
    ).toBe(
      `import { useQuery, useInfiniteQuery, type UseQueryResult } from '@pyreon/query'\nconst a = [useQuery(o), useQuery(o), useInfiniteQuery(o)]\ntype R = UseQueryResult<User>\n`,
    )
  })

  it('useSuspenseQueries: `results()` is the signal itself, the types come from the queries', () => {
    expect(
      run(
        `import { useSuspenseQueries } from '@pyreon/query'\nconst all = useSuspenseQueries<User>(() => list())\nconst n = () => all.isPending() ? 0 : all.results().length + all.data().length\n`,
        'a.ts',
      ),
    ).toBe(
      `import { useQueries } from '@pyreon/query'\nconst all = useQueries(() => list())\nconst n = () => all.pending() ? 0 : all().length + all.data().length\n`,
    )
  })

  it('keeps a public or a taken name as an alias', () => {
    const src = `import { useSuspenseQuery } from '@pyreon/query'\nexport { useSuspenseQuery }\n`
    expect(run(src, 'a.ts')).toBe(`import { useQuery as useSuspenseQuery } from '@pyreon/query'\nexport { useSuspenseQuery }\n`)
    expect(byHand(src, 'a.ts')).toEqual([expect.stringContaining('still exports')])
    expect(run(`import { useSuspenseQuery } from '@pyreon/query'\nconst useQuery = () => useSuspenseQuery(o)\n`, 'a.ts')).toBe(
      `import { useQuery as useSuspenseQuery } from '@pyreon/query'\nconst useQuery = () => useSuspenseQuery(o)\n`,
    )
  })

  it('lists re-exports, namespace uses, removed types and destructured results', () => {
    expect(byHand(`export { QuerySuspense, useQuery } from '@pyreon/query'\n`, 'a.ts')).toHaveLength(1)
    expect(byHand(`import * as Q from '@pyreon/query'\nconst a = [Q.useSuspenseQuery(o), Q.useQuery(o)]\n`, 'a.ts')).toHaveLength(1)
    expect(byHand(`import type { QuerySuspenseProps } from '@pyreon/query'\n`, 'a.ts')).toHaveLength(1)
    expect(byHand(`import { useSuspenseQueries } from '@pyreon/query'\nconst { results } = useSuspenseQueries(o)\n`, 'a.ts')).toHaveLength(1)
    expect(byHand(`import { useSuspenseQueries } from '@pyreon/query'\nconst all = useSuspenseQueries(o)\nif (all.isError()) stop()\n`, 'a.ts')).toHaveLength(1)
  })
})

describe('async-one-component — in `pyreon upgrade`', () => {
  it('is selected for an upgrade across 0.60.0', () => {
    expect(selectCodemods('0.59.1', '0.60.0', CODEMODS).map((c) => c.id)).toContain('async-one-component')
    expect(selectCodemods('0.60.0', '0.61.0', CODEMODS).map((c) => c.id)).not.toContain('async-one-component')
  })

  it('prints what is left by hand, also for a file it does not change', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pyreon-async-codemod-'))
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      mkdirSync(join(dir, 'src'))
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ dependencies: { '@pyreon/core': '^0.59.0' } }))
      const page = `${CORE}export const a = <Async of={q}>{render}</Async>\n`
      writeFileSync(join(dir, 'src/page.tsx'), page)
      expect(upgrade({ cwd: dir, to: '0.60.0', write: true })).toBe(2)
      const printed = log.mock.calls.flat().join('\n')
      expect(printed).toContain('by hand')
      expect(printed).toContain('src/page.tsx:2: ')
      expect(readFileSync(join(dir, 'src/page.tsx'), 'utf-8')).toBe(page)
    } finally {
      log.mockRestore()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
