/**
 * A module that imports a signal reads it like a local one: `v={count}` becomes
 * a read of `count()`. What these specs hold is WHICH imports count as
 * signals. Calling something that is no signal breaks the importing module,
 * so code that is commented out or only quoted must never decide it.
 *
 * Every case builds two modules, the exporting one first, and asks what the
 * importing one does with `<X v={…} />`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import pyreonPlugin from '../index'

const parses = vi.hoisted(() => ({ files: [] as string[] }))

vi.mock('../oxc-parse', async (original) => {
  const real = await original<typeof import('../oxc-parse')>()
  return {
    ...real,
    parseOxc: (...args: Parameters<typeof real.parseOxc>) => {
      parses.files.push(args[0])
      return real.parseOxc(...args)
    },
  }
})

beforeEach(() => {
  parses.files = []
})

type Transform = (
  this: { warn: () => void; resolve: (source: string) => Promise<{ id: string } | null> },
  code: string,
  id: string,
) => Promise<{ code: string } | undefined>

/**
 * A production build that transforms the modules one after the other.
 * `resolved` receives each source that the plugin has resolved.
 */
function build(resolved: string[] = []) {
  const plugin = pyreonPlugin()
  const config = plugin.config as (user: object, env: object) => unknown
  config({ root: '/app' }, { command: 'build' })
  const modules: string[] = []

  return async (id: string, code: string): Promise<string> => {
    modules.push(id)
    const out = await (plugin.transform as unknown as Transform).call(
      {
        warn() {},
        resolve: async (source) => {
          resolved.push(source)
          const found = modules.find(
            (m) => m.replace(/\.\w+$/, '') === source.replace('./', '/app/src/'),
          )

          return found ? { id: found } : null
        },
      },
      code,
      id,
    )

    return out?.code ?? code
  }
}

interface Pair {
  store: string
  /** What the importing module writes above its component. */
  imports?: string
  /** The local name it passes on. */
  local?: string
  storeFile?: string
}

/** Does the importing module read `local` as a signal? */
async function readsSignal({
  store,
  imports = "import { count } from './store'",
  local = 'count',
  storeFile = 'store.ts',
}: Pair): Promise<boolean> {
  const transform = build()
  await transform(`/app/src/${storeFile}`, store)
  const out = await transform(
    '/app/src/a.tsx',
    `${imports}\nexport const A = () => <X v={${local}} />\n`,
  )

  return out.includes(`${local}()`)
}

const FROM_CORE = "import { computed, signal } from '@pyreon/reactivity'\n"

describe('an exported signal is read as one by the module that imports it', () => {
  it.each<[string, Pair]>([
    ['export const', { store: 'export const count = signal(0)' }],
    ['a computed', { store: 'export const count = computed(() => 1)' }],
    ['a type argument', { store: 'export const count = signal<number | null>(null)' }],
    [
      'a type assertion around the call',
      { store: 'export const count = signal(null) as Signal<number | null>' },
    ],
    ['a comment before the call', { store: 'export const count = /* clicks */ signal(0)' }],
    [
      'a comment line before the call',
      { store: 'export const count =\n  // clicks (all of them)\n  signal(0)' },
    ],
    ['a comment before the bracket', { store: 'export const count = signal /* n */ (0)' }],
    ['a comment before the equals sign', { store: 'export const count /* n */ = signal(0)' }],
    ['a comment behind the export', { store: 'export /* n */ const count = signal(0)' }],
    ['parentheses around the call', { store: 'export const count = (signal(0))' }],
    ['a comment in the parentheses', { store: 'export const count = ( /* n */ (signal(0)))' }],
    ['a list of exports', { store: 'const count = signal(0)\nexport { count }' }],
    ['a list above the declaration', { store: 'export { count }\nconst count = signal(0)' }],
    ['a renamed export', { store: 'const n = signal(0)\nexport { n as count }' }],
    [
      'a comment inside the list',
      { store: 'const count = signal(0)\nexport { /* } the total */ count }' },
    ],
    [
      'a default export',
      { store: 'export default signal(0)', imports: "import count from './store'" },
    ],
    [
      'a renamed import',
      {
        store: 'export const count = signal(0)',
        imports: "import { count as n } from './store'",
        local: 'n',
      },
    ],
    [
      'an import with a comment before its braces',
      {
        store: 'export const count = signal(0)',
        imports: "import /* the total */ { count } from './store'",
      },
    ],
    [
      'an import with a comment before its source',
      {
        store: 'export const count = signal(0)',
        imports: "import { count } from /* the total */ './store'",
      },
    ],
    [
      'an import behind a comment with a quote',
      {
        store: 'export const count = signal(0)',
        imports: "/* taken from ' */ import { count } from './store'",
      },
    ],
    [
      'an import with a comment in its braces',
      {
        store: 'export const count = signal(0)',
        imports: "import { /* the {total} */ count } from './store'",
      },
    ],
    [
      'an import without spaces',
      { store: 'export const count = signal(0)', imports: "import{count}from'./store'" },
    ],
  ])('%s', async (_, pair) => {
    expect(await readsSignal({ ...pair, store: FROM_CORE + pair.store })).toBe(true)
  })

  it('Plain Mode state, also under an alias', async () => {
    const plain = "import { state as s, derived } from '@pyreon/core/plain'\n"
    expect(await readsSignal({ store: `${plain}export let count = s(0)` })).toBe(true)
    expect(await readsSignal({ store: `${plain}export let count = s.raw([])` })).toBe(true)
    expect(await readsSignal({ store: `${plain}export const count = derived(1 + 1)` })).toBe(true)
    expect(await readsSignal({ store: `${plain}let count = s(0)\nexport { count }` })).toBe(true)
  })
})

describe('what is no signal is passed as it is', () => {
  const plainFunction = 'export function count() { return 1 }\n'

  it.each<[string, Pair]>([
    [
      'the signal is commented out',
      { store: `// export const count = signal(0)\n${plainFunction}` },
    ],
    [
      'the signal stands in a block comment',
      { store: `/*\nexport const count = signal(0)\n*/\n${plainFunction}` },
    ],
    [
      'the signal stands in a template literal',
      { store: `const s = \`export const count = signal(0)\`\n${plainFunction}` },
    ],
    [
      'the signal stands in a string',
      { store: `const s = "export const count = signal(0)"\n${plainFunction}` },
    ],
    [
      'a commented-out export list',
      { store: 'const count = signal(0)\n// export { count }\nexport const n = 1' },
    ],
    [
      'a local signal of the same name in a function',
      {
        store:
          'export function use() { const count = signal(0); return count }\nconst count = () => 1\nexport { count }',
      },
    ],
    ['the value of a signal', { store: 'export const count = signal(0).peek()' }],
    ['a call that only starts like one', { store: 'export const count = signals(0)' }],
    ['a type-only export', { store: 'const count = signal(0)\nexport { type count }' }],
    [
      'a re-export with a signal of that name in the file',
      { store: "const count = signal(0)\nexport { count } from './other'" },
    ],
    [
      'a commented-out default export',
      {
        store: '// export default signal(0)\nexport default () => 1',
        imports: "import count from './store'",
      },
    ],
    [
      'a commented-out import, with the name declared here',
      {
        store: 'export const count = signal(0)',
        imports: "// import { count } from './store'\nconst count = () => 1",
      },
    ],
    [
      'an import inside a template literal',
      {
        store: 'export const count = signal(0)',
        imports: "const s = `import { count } from './store'`\nconst count = () => 1",
      },
    ],
    [
      'a type-only name in the import',
      {
        store: 'export const count = signal(0)',
        imports: "import { type count as T } from './store'\nconst count = () => 1",
      },
    ],
  ])('%s', async (_, pair) => {
    expect(await readsSignal({ ...pair, store: FROM_CORE + pair.store })).toBe(false)
  })

  it('a function of the app that is called state, outside Plain Mode', async () => {
    expect(
      await readsSignal({ store: "import { state } from './mine'\nexport const count = state(0)" }),
    ).toBe(false)
  })

  it('an export of a module that does not parse', async () => {
    expect(
      await readsSignal({ store: `${FROM_CORE}export const count = signal(0)\nconst = ` }),
    ).toBe(false)
  })

  it('an export that was a signal before the edit', async () => {
    const transform = build()
    const app = "import { count } from './store'\nexport const A = () => <X v={count} />\n"
    await transform('/app/src/store.ts', `${FROM_CORE}export const count = signal(0)`)
    expect(await transform('/app/src/a.tsx', app)).toContain('count()')
    await transform(
      '/app/src/store.ts',
      `${FROM_CORE}// export const count = signal(0)\nexport const count = () => 1`,
    )
    expect(await transform('/app/src/a.tsx', app)).not.toContain('count()')
  })
})

describe('a module is parsed for its signals only when it may have some', () => {
  // A check that reads on from each word, or that can read a comment in two
  // ways, does its work again and again.
  it.each([
    ['block comments', '/* a **/ '.repeat(5000)],
    ['line comments', '// a // b\n'.repeat(5000)],
    ['slashes in a line', `//${' //'.repeat(5000)}\n`],
    ['open parentheses', '('.repeat(5000)],
    ['a comment without an end', `/*${' *'.repeat(5000)}`],
    ['imports without a source', 'import a '.repeat(5000)],
    ['exports in a comment', `//${' export /* const a /* ='.repeat(5000)}\n`],
    ['comments about an import', '// we import many things here\n'.repeat(30_000)],
  ])('and finds that out quickly behind %s', async (_, text) => {
    const transform = build()
    await transform('/app/src/store.ts', `${FROM_CORE}export const count = signal(0)`)
    const start = performance.now()
    await transform('/app/src/b.ts', `export const n = ${text}`)
    await transform('/app/src/c.ts', `export default ${text}`)
    await transform('/app/src/d.tsx', `const n = ${text}`)
    expect(performance.now() - start).toBeLessThan(1000)
  })

  it('not when it exports none', async () => {
    const transform = build()
    await transform(
      '/app/src/util.ts',
      'export const add = (a, b) => a + b\nexport { add as plus }',
    )
    await transform('/app/src/use.ts', `${FROM_CORE}export function use() { return signal(0) }`)
    expect(parses.files).toEqual([])
  })

  it('not for its imports while no module of the app exports a signal', async () => {
    const transform = build()
    await transform('/app/src/util.ts', 'export const add = 1')
    await transform(
      '/app/src/a.tsx',
      "import { add } from './util'\nexport const A = () => <X v={add} />",
    )
    expect(parses.files).toEqual([])
  })
})

// Vite's dev server bundles a package as soon as somebody resolves it. One that
// gives only types may be written for Node and does not belong in the browser.
it('only the source of an import that binds a value by name is resolved', async () => {
  const resolved: string[] = []
  const transform = build(resolved)
  await transform('/app/src/store.ts', `${FROM_CORE}export const count = signal(0)`)
  resolved.length = 0
  await transform(
    '/app/src/a.tsx',
    [
      "import { count } from './store'",
      "import first from 'a-default'",
      "import second, { third } from 'a-default-and-a-name'",
      "import { type Row, rows } from 'a-type-and-a-value'",
      "import type { Plugin } from 'only-types'",
      "import { type Options } from 'only-types-inline'",
      "import * as all from 'a-namespace'",
      "import 'an-effect'",
      "export type { Other } from 'types-passed-on'",
      "export { other } from 'values-passed-on'",
      "// import { old } from 'in-a-comment'",
      "const text = `import { x } from 'in-a-template'`",
      'export const A = () => <X v={count} />',
    ].join('\n'),
  )
  expect(resolved).toEqual([
    './store',
    'a-default',
    'a-default-and-a-name',
    'a-type-and-a-value',
  ])
})
