// What the search for a lost guard must leave alone: an app that restores its session when it mounts, a `throw` that
// lowers or that never reaches the page, and an import that holds no code or that has nothing to do with the route.

import { describe, expect, it } from 'vitest'
import { HOLDS_DATA } from '../route-source'
import { compileApp, TARGETS, withGuard, withLoader, withPage, type Files } from './route-app'

const MOUNT = "import { mount } from '@pyreon/runtime-dom'\nimport { h } from '@pyreon/core'\nimport { App } from './App'\n"

describe('an app that restores its session when it mounts', () => {
  const source = withGuard('() => authed()', "import { onMount } from '@pyreon/core'").replace('  const router =', '  onMount(() => { authed.set(true) })\n  const router =')
  const ENTRIES = {
    '`mount(App)`': `${MOUNT}mount(App, document.body)`,
    '`mount(h(App))`': `${MOUNT}mount(h(App, null), document.body)`,
    '`hydrateRoot`': "import { hydrateRoot } from '@pyreon/runtime-dom'\nimport { h } from '@pyreon/core'\nimport { App } from './App'\nhydrateRoot(document.body, h(App, null))",
    '`startClient`': "import { startClient } from '@pyreon/zero/client'\nimport { App } from './App'\nstartClient({ App })",
  }
  for (const [label, entry] of Object.entries(ENTRIES)) {
    it.each(TARGETS)(`compiles with ${label} (%s)`, (target) => {
      expect(() => compileApp(source, target, { '/app/main.ts': entry }, ['/app/main.ts'])).not.toThrow()
    })
  }
})

describe('a `throw` that does not lose anything', () => {
  const COUNT = 'const count = signal(1)\nfunction positive(n: number): number { if (n < 0) throw new Error(\'negative\'); return n }\n'
  const LABEL = "type Status = 'open' | 'done'\nconst status = signal<Status>('open')\nfunction label(s: Status): string { switch (s) { case 'open': return 'Open'; case 'done': return 'Done'; default: throw new Error('unknown') } }\n"
  const QUERY = "import { useInfiniteQuery, useQuery } from '@pyreon/query'\nasync function getItem(): Promise<number> { const r = await fetch('/item'); if (!r.ok) throw new Error('bad'); return r.json() }\n"
  const ROWS: Record<string, readonly [statement: string, top: string, shown: string]> = {
    'in a function that gives a label': ['', LABEL, '<Text>{label(status())}</Text>'],
    'in a `computed`': ["const n = computed(() => { if (count() < 0) throw new Error('negative'); return count() })", `import { computed } from '@pyreon/reactivity'\n${COUNT}`, '<Text>{n()}</Text>'],
    'in what a `const` calls': ['const n = positive(count())', COUNT, '<Text>{n}</Text>'],
    'in a `queryFn`': ["const q = useQuery<number>(() => ({ queryKey: ['i'], queryFn: getItem }))", QUERY, '<Text>x</Text>'],
  }
  const THROWS = "if (!authed()) throw new Error('no')"
  ROWS['in a `queryFn` of a hook that has no native form'] = [`const q = useInfiniteQuery(() => ({ queryKey: ['i'], queryFn: () => { ${THROWS}; return 1 } }))`, QUERY, '<Text>x</Text>']
  ROWS['in a promise that the body starts'] = [`fetch('/x').then(() => { ${THROWS} })`, '', '<Text>x</Text>']
  for (const [label, [statement, top, shown]] of Object.entries(ROWS)) {
    it.each(TARGETS)(`${label} (%s)`, (target) => {
      expect(() => compileApp(withPage(statement, top, shown), target)).not.toThrow()
    })
  }
})

it.each(TARGETS)('a function that gives a query its options runs with the page (%s)', (target) => {
  for (const hook of ['useQuery', 'useInfiniteQuery']) {
    const statement = `const q = ${hook}(() => { if (!authed()) throw new Error('no'); return { queryKey: ['i'], queryFn: () => 1 } })`
    expect(() => compileApp(withPage(statement, `import { ${hook} } from '@pyreon/query'`), target), hook).toThrow("`throw` in a component's body")
  }
})

describe('an import that the compiler cannot follow', () => {
  const loads = withLoader('async () => { return await items() }', "import { items } from './api'")

  it('holds data by the end of its name, before a `#`, or with a `?`', () => {
    for (const name of ['x.css', 'x.css#a', 'x.CSS', './a/b.avif#c.js', 'x.ts?raw', 'x?a#b', 'x.json#']) expect(HOLDS_DATA.test(name), name).toBe(true)
    for (const name of ['x.cssx', './a.avif/b', 'x.ts', 'x.ts#a.css.js', './css', 'x#css']) expect(HOLDS_DATA.test(name), name).toBe(false)
  })

  it.each(TARGETS)('holds no code, or belongs to the bundler (%s)', (target) => {
    for (const from of ['./about.md', './about.mdx', './text.txt?raw', './job.ts?worker', '~icons/mdi/home']) {
      const files: Files = { '/app/other.ts': `import about from '${from}'\nexport const text = about` }
      expect(() => compileApp(loads, target, files, ['/app/other.ts']), from).not.toThrow()
    }
  })

  it.each(TARGETS)('is no missing file for a loader that reads its text (%s)', (target) => {
    for (const from of ['./about.md', './text.ts?raw']) {
      for (const read of ['about.trim()', 'about()']) {
        expect(compileApp(withLoader(`async () => { return ${read} }`, `import about from '${from}'`), target), `${read} ${from}`).not.toContain('cannot read')
      }
    }
    expect(() => compileApp(withLoader('async () => { return about() }', "import about from './about'"), target)).toThrow("'./about' was not found")
  })

  it.each(TARGETS)('names a `.ts` file by the `.js` it becomes (%s)', (target) => {
    const leaves = withLoader('() => need()', "import { need } from './api.js'")
    expect(() => compileApp(leaves, target)).toThrow('`loader` cannot be lowered to iOS/Android')
    expect(() => compileApp(withLoader('async () => { return await items() }', "import { items } from './api.js'"), target)).not.toThrow()
  })
})
